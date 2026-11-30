//! # OneCopy CLI
//!
//! I/O wrapper around the `onecopy` core library.  Provides two subcommands:
//!
//! - **`store`**  — Read a file (or all files in a folder), chunk it via
//!   FastCDC + BLAKE3, persist unique chunks, and save a JSON manifest.
//! - **`restore`** — Reconstruct a file from its manifest + chunk store,
//!   then verify integrity via BLAKE3.
//!
//! ## Storage layout
//! ```text
//! ./chunks/                        ← content-addressable chunk store
//!   {blake3_hash}.chunk            ← raw chunk bytes, named by hash
//! ./manifests/
//!   {filename}.json                ← JSON manifest for each processed file
//! ./restored/
//!   {filename}                     ← reconstructed output files
//! ```
//!
//! This binary target will **not** be compiled for WASM — only `lib.rs` crosses
//! that boundary.

use clap::{Parser, Subcommand};
use onecopy::FileManifest;
use std::fs;
use std::path::{Path, PathBuf};
use std::process;
use std::time::Instant;

// ─── Storage directory names ─────────────────────────────────────────────────

/// Directory where unique chunk blobs are stored, keyed by BLAKE3 hash.
const CHUNKS_DIR: &str = "chunks";

/// Directory where file manifests (JSON) are stored.
const MANIFESTS_DIR: &str = "manifests";

/// Directory where restored/reconstructed files are written.
const RESTORED_DIR: &str = "restored";

// ─── CLI definition ──────────────────────────────────────────────────────────

/// OneCopy — Sub-file deduplication engine.
#[derive(Parser, Debug)]
#[command(name = "onecopy", version, about)]
struct Cli {
    #[command(subcommand)]
    command: Commands,
}

#[derive(Subcommand, Debug)]
enum Commands {
    /// Chunk, hash, and store a file (or all files in a folder).
    Store {
        /// Path to a file or folder to process.
        #[arg(value_name = "PATH")]
        path: PathBuf,
    },

    /// Reconstruct a file from its manifest and the chunk store.
    Restore {
        /// Path to the manifest JSON file (in ./manifests/).
        #[arg(value_name = "MANIFEST")]
        manifest: PathBuf,
    },
}

// ─── Main ────────────────────────────────────────────────────────────────────

fn main() {
    let cli = Cli::parse();

    match cli.command {
        Commands::Store { path } => cmd_store(&path),
        Commands::Restore { manifest } => cmd_restore(&manifest),
    }
}

// ═══════════════════════════════════════════════════════════════════════════════
// STORE command
// ═══════════════════════════════════════════════════════════════════════════════

fn cmd_store(path: &Path) {
    if !path.exists() {
        eprintln!("error: path not found: {}", path.display());
        process::exit(1);
    }

    // Ensure storage directories exist.
    ensure_dir(CHUNKS_DIR);
    ensure_dir(MANIFESTS_DIR);

    if path.is_dir() {
        // Process every file in the directory (non-recursive for now).
        store_folder(path);
    } else if path.is_file() {
        store_single_file(path);
    } else {
        eprintln!("error: not a regular file or directory: {}", path.display());
        process::exit(1);
    }
}

fn collect_files(dir: &Path, entries: &mut Vec<PathBuf>) {
    if let Ok(rd) = fs::read_dir(dir) {
        for entry in rd.filter_map(|e| e.ok()) {
            let path = entry.path();
            if path.is_dir() {
                collect_files(&path, entries);
            } else if path.is_file() {
                entries.push(path);
            }
        }
    }
}

/// Process all files in a directory and print an aggregate summary.
fn store_folder(dir: &Path) {
    let mut entries = Vec::new();
    collect_files(dir, &mut entries);

    if entries.is_empty() {
        eprintln!("warning: no files found in {}", dir.display());
        return;
    }

    eprintln!(
        "\n  Processing {} files from: {}\n",
        entries.len(),
        dir.display()
    );

    let mut total_files = 0usize;
    let mut total_bytes_input = 0u64;
    let mut total_chunks_written = 0usize;
    let mut total_chunks_deduped = 0usize;
    let mut total_bytes_written = 0u64;
    let mut total_bytes_deduped = 0u64;

    let folder_start = Instant::now();

    for file_path in &entries {
        let stats = store_file_inner(file_path);
        total_files += 1;
        total_bytes_input += stats.file_size as u64;
        total_chunks_written += stats.chunks_written;
        total_chunks_deduped += stats.chunks_deduplicated;
        total_bytes_written += stats.bytes_written as u64;
        total_bytes_deduped += stats.bytes_deduplicated as u64;
    }

    let folder_elapsed = folder_start.elapsed();
    let total_chunks = total_chunks_written + total_chunks_deduped;
    let dedup_ratio = if total_bytes_input > 0 {
        (total_bytes_deduped as f64 / total_bytes_input as f64) * 100.0
    } else {
        0.0
    };

    eprintln!();
    eprintln!("══════════════════════════════════════════════════════════");
    eprintln!("  OneCopy FOLDER Summary");
    eprintln!("══════════════════════════════════════════════════════════");
    eprintln!("  Folder:            {}", dir.display());
    eprintln!("  Files processed:   {total_files}");
    eprintln!(
        "  Total input size:  {} bytes ({:.2} MB)",
        total_bytes_input,
        total_bytes_input as f64 / (1024.0 * 1024.0)
    );
    eprintln!("──────────────────────────────────────────────────────────");
    eprintln!("  Total chunks:      {total_chunks}");
    eprintln!(
        "  New chunks:        {total_chunks_written} ({} bytes on disk)",
        total_bytes_written
    );
    eprintln!(
        "  Deduplicated:      {total_chunks_deduped} ({} bytes saved)",
        total_bytes_deduped
    );
    eprintln!("  Dedup ratio:       {dedup_ratio:.1}%");
    eprintln!(
        "  Storage used:      {} bytes ({:.2} MB)",
        total_bytes_written,
        total_bytes_written as f64 / (1024.0 * 1024.0)
    );
    eprintln!("  Total time:        {folder_elapsed:.2?}");
    eprintln!("══════════════════════════════════════════════════════════");
}

/// Process a single file and print its individual report.
fn store_single_file(file_path: &Path) {
    let stats = store_file_inner(file_path);
    // Individual report is already printed inside store_file_inner.
    let _ = stats; // Stats consumed by the per-file report.
}

/// Internal statistics returned from processing one file.
struct StoreStats {
    file_size: usize,
    chunks_written: usize,
    chunks_deduplicated: usize,
    bytes_written: usize,
    bytes_deduplicated: usize,
}

/// Core store logic for a single file.  Prints a per-file report and
/// returns stats for optional aggregation by the folder command.
fn store_file_inner(file_path: &Path) -> StoreStats {
    let file_name = file_path
        .file_name()
        .map(|n| n.to_string_lossy().into_owned())
        .unwrap_or_else(|| "unknown".to_string());

    let data = match fs::read(file_path) {
        Ok(bytes) => bytes,
        Err(e) => {
            eprintln!("error: failed to read file '{}': {e}", file_path.display());
            process::exit(1);
        }
    };

    // ── Run the CDC + BLAKE3 pipeline ────────────────────────────────────
    let start = Instant::now();
    let manifest = onecopy::process_bytes(&file_name, &data);
    let elapsed_processing = start.elapsed();

    // ── Persist unique chunks ────────────────────────────────────────────
    let start_io = Instant::now();
    let mut chunks_written = 0usize;
    let mut chunks_deduplicated = 0usize;
    let mut bytes_written = 0usize;
    let mut bytes_deduplicated = 0usize;

    for chunk_info in &manifest.chunks {
        let chunk_path =
            Path::new(CHUNKS_DIR).join(format!("{}.chunk", chunk_info.blake3_hash));

        if chunk_path.exists() {
            chunks_deduplicated += 1;
            bytes_deduplicated += chunk_info.chunk_size;
        } else {
            let chunk_bytes =
                &data[chunk_info.offset..chunk_info.offset + chunk_info.chunk_size];

            if let Err(e) = fs::write(&chunk_path, chunk_bytes) {
                eprintln!("error: failed to write chunk {}: {e}", chunk_info.blake3_hash);
                process::exit(1);
            }
            chunks_written += 1;
            bytes_written += chunk_info.chunk_size;
        }
    }

    // ── Persist the manifest ─────────────────────────────────────────────
    let manifest_json = match serde_json::to_string_pretty(&manifest) {
        Ok(json) => json,
        Err(e) => {
            eprintln!("error: failed to serialize manifest: {e}");
            process::exit(1);
        }
    };

    let manifest_path = Path::new(MANIFESTS_DIR).join(format!("{}.json", file_name));

    if let Err(e) = fs::write(&manifest_path, &manifest_json) {
        eprintln!("error: failed to write manifest: {e}");
        process::exit(1);
    }

    let elapsed_io = start_io.elapsed();
    let elapsed_total = start.elapsed();

    // ── Per-file report (stderr) ─────────────────────────────────────────
    let chunk_count = manifest.chunks.len();
    let avg_chunk = if chunk_count > 0 {
        manifest.total_size / chunk_count
    } else {
        0
    };
    let dedup_ratio = if manifest.total_size > 0 {
        (bytes_deduplicated as f64 / manifest.total_size as f64) * 100.0
    } else {
        0.0
    };

    eprintln!("──────────────────────────────────────────────────");
    eprintln!("  File:              {}", manifest.file_name);
    eprintln!(
        "  Size:              {} bytes ({:.2} MB)",
        manifest.total_size,
        manifest.total_size as f64 / (1024.0 * 1024.0)
    );
    eprintln!("  BLAKE3:            {}", &manifest.full_file_hash[..16]);
    eprintln!(
        "  Chunks:            {chunk_count}  (avg {:.2} KB)",
        avg_chunk as f64 / 1024.0
    );
    eprintln!(
        "  New/Dedup:         {chunks_written} new / {chunks_deduplicated} dedup  ({dedup_ratio:.1}%)"
    );
    eprintln!(
        "  Time:              {elapsed_processing:.2?} proc + {elapsed_io:.2?} I/O = {elapsed_total:.2?}"
    );
    eprintln!("  Manifest:          {}", manifest_path.display());

    StoreStats {
        file_size: manifest.total_size,
        chunks_written,
        chunks_deduplicated,
        bytes_written,
        bytes_deduplicated,
    }
}

// ═══════════════════════════════════════════════════════════════════════════════
// RESTORE command
// ═══════════════════════════════════════════════════════════════════════════════

fn cmd_restore(manifest_path: &Path) {
    if !manifest_path.exists() {
        eprintln!("error: manifest not found: {}", manifest_path.display());
        process::exit(1);
    }

    // ── Read and parse the manifest ──────────────────────────────────────
    let manifest_json = match fs::read_to_string(manifest_path) {
        Ok(s) => s,
        Err(e) => {
            eprintln!("error: failed to read manifest: {e}");
            process::exit(1);
        }
    };

    let manifest: FileManifest = match serde_json::from_str(&manifest_json) {
        Ok(m) => m,
        Err(e) => {
            eprintln!("error: invalid manifest JSON: {e}");
            process::exit(1);
        }
    };

    eprintln!();
    eprintln!("══════════════════════════════════════════════════");
    eprintln!("  OneCopy RESTORE");
    eprintln!("══════════════════════════════════════════════════");
    eprintln!("  File:         {}", manifest.file_name);
    eprintln!(
        "  Expected size: {} bytes ({:.2} MB)",
        manifest.total_size,
        manifest.total_size as f64 / (1024.0 * 1024.0)
    );
    eprintln!("  Chunks:        {}", manifest.chunks.len());
    eprintln!("  Expected hash: {}", &manifest.full_file_hash[..16]);

    // ── Ensure restore output directory exists ───────────────────────────
    ensure_dir(RESTORED_DIR);

    // ── Reassemble the file from chunks, in manifest order ───────────────
    let start = Instant::now();

    // Pre-allocate the output buffer to the exact file size.
    let mut restored_data: Vec<u8> = Vec::with_capacity(manifest.total_size);

    for (i, chunk_info) in manifest.chunks.iter().enumerate() {
        let chunk_path =
            Path::new(CHUNKS_DIR).join(format!("{}.chunk", chunk_info.blake3_hash));

        let chunk_bytes = match fs::read(&chunk_path) {
            Ok(bytes) => bytes,
            Err(e) => {
                eprintln!(
                    "error: missing chunk {} (sequence {i}): {e}",
                    chunk_info.blake3_hash
                );
                eprintln!("  The chunk store may be incomplete or corrupted.");
                process::exit(1);
            }
        };

        // Verify the chunk's size matches what the manifest expects.
        if chunk_bytes.len() != chunk_info.chunk_size {
            eprintln!(
                "error: chunk {} size mismatch: expected {} bytes, got {}",
                chunk_info.blake3_hash, chunk_info.chunk_size, chunk_bytes.len()
            );
            process::exit(1);
        }

        // Verify the chunk's BLAKE3 hash (catches corruption).
        let actual_hash = blake3::hash(&chunk_bytes).to_hex().to_string();
        if actual_hash != chunk_info.blake3_hash {
            eprintln!(
                "error: chunk hash mismatch at sequence {i}!"
            );
            eprintln!("  Expected: {}", chunk_info.blake3_hash);
            eprintln!("  Got:      {actual_hash}");
            process::exit(1);
        }

        restored_data.extend_from_slice(&chunk_bytes);
    }

    let elapsed_reassembly = start.elapsed();

    // ── Verify full-file integrity ───────────────────────────────────────
    let restored_hash = blake3::hash(&restored_data).to_hex().to_string();
    let integrity_ok = restored_hash == manifest.full_file_hash;

    // ── Write the restored file ──────────────────────────────────────────
    let output_path = Path::new(RESTORED_DIR).join(&manifest.file_name);

    if let Err(e) = fs::write(&output_path, &restored_data) {
        eprintln!("error: failed to write restored file: {e}");
        process::exit(1);
    }

    let elapsed_total = start.elapsed();

    // ── Report ───────────────────────────────────────────────────────────
    eprintln!("──────────────────────────────────────────────────");
    eprintln!(
        "  Restored size:  {} bytes ({:.2} MB)",
        restored_data.len(),
        restored_data.len() as f64 / (1024.0 * 1024.0)
    );
    eprintln!("  Restored hash:  {}", &restored_hash[..16]);

    if integrity_ok {
        eprintln!("  Integrity:      ✅ VERIFIED — hashes match!");
    } else {
        eprintln!("  Integrity:      ❌ FAILED — hash mismatch!");
        eprintln!("    Expected: {}", manifest.full_file_hash);
        eprintln!("    Got:      {restored_hash}");
    }

    eprintln!("  Output:         {}", output_path.display());
    eprintln!("  Reassembly:     {elapsed_reassembly:.2?}");
    eprintln!("  Total time:     {elapsed_total:.2?}");
    eprintln!("══════════════════════════════════════════════════");

    if !integrity_ok {
        process::exit(1);
    }
}

// ─── Helpers ─────────────────────────────────────────────────────────────────

/// Create a directory if it doesn't already exist, exiting on failure.
fn ensure_dir(dir: &str) {
    if let Err(e) = fs::create_dir_all(dir) {
        eprintln!("error: failed to create directory '{dir}': {e}");
        process::exit(1);
    }
}
