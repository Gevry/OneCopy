# OneCopy: Sub-File Deduplication in Rust and WebAssembly

[![Language: Rust](https://img.shields.io/badge/Language-Rust-E05D44?style=flat-square&logo=rust)](https://www.rust-lang.org/)
[![Target: WebAssembly](https://img.shields.io/badge/Target-wasm32-654FF0?style=flat-square&logo=webassembly&logoColor=white)](https://webassembly.org/)
[![Frontend: React 19](https://img.shields.io/badge/Frontend-React_19-20232A?style=flat-square&logo=react&logoColor=61DAFB)](https://react.dev/)

**Live demo:** [one-copy-tau.vercel.app](https://one-copy-tau.vercel.app)

OneCopy splits files into content-defined chunks, hashes each chunk with BLAKE3, and stores each unique chunk only once.
Two files that share most of their bytes, such as two versions of the same document, share most of their chunks.
Only the parts that differ take up new space.

The same Rust core runs in two places:

- **A command-line tool** (`store` / `restore`) that keeps chunks in a folder on disk.
- **A web app** where the core is compiled to WebAssembly. Files are chunked and stored in the browser's IndexedDB, and nothing is uploaded to a server.

![OneCopy web app after storing two versions of the same invoice CSV](docs/screenshot.png)

*Two versions of a generated 1.07 MB invoice CSV. Version 2 has 14 edited rows and one inserted row. Together they take 1.24 MB instead of 2.14 MB (42.4% saved), close to the 50% maximum for two near-identical files.*

---

## How it works

### 1. Content-defined chunking (FastCDC)
Fixed-size blocks break down when a byte is inserted near the start of a file: every later block boundary shifts, so nothing matches the previous version.
Content-defined chunking avoids this by choosing boundaries from the content itself, using a rolling hash, so boundaries line up again soon after an edit.

OneCopy uses the FastCDC 2020 algorithm from the [`fastcdc`](https://crates.io/crates/fastcdc) crate with these sizes:

| Setting | Value |
| :--- | :--- |
| Minimum chunk | 2 KB (2,048 bytes) |
| Average chunk | 8 KB (8,192 bytes) |
| Maximum chunk | 64 KB (65,536 bytes) |

### 2. Hashing (BLAKE3)
Each chunk, and the whole file, is hashed with [BLAKE3](https://crates.io/crates/blake3).
The chunk hash is the chunk's address in the store. The whole-file hash is used to check that a restored file is byte-for-byte identical to the original.

### 3. Manifests and storage
Processing a file produces a `FileManifest`: the file name, its size, its full hash, and the ordered list of chunks (offset, size, hash).
The core works over borrowed byte slices (`&[u8]`) and doesn't copy chunk data. It only allocates the manifest metadata.

- **CLI:** unique chunks are written to `chunks/{hash}.chunk`, and manifests to `manifests/{file}.json`. `restore` rebuilds the file from its manifest, checks every chunk hash and then the full-file hash.
- **Web app:** chunks are kept in IndexedDB with a reference count. Storing a duplicate chunk only increments its count. Deleting a file decrements the counts of its chunks, and chunks that reach zero are deleted.

```text
            file bytes (&[u8] / Uint8Array)
                          │
                          ▼
           FastCDC 2020 chunking (2–64 KB)
                          │
                          ▼
              BLAKE3 hash of each chunk
                          │
           ┌──────────────┴──────────────┐
           ▼                             ▼
     new hash                     hash already stored
  store chunk bytes             increment reference count
           └──────────────┬──────────────┘
                          ▼
              write FileManifest (JSON)
```

---

## Results

These are small proof-of-concept measurements, not a full benchmark.

| Dataset | Files | Total size | Bytes saved | Savings |
| :--- | :--- | :--- | :--- | :--- |
| Invoices built from one shared template (PDF/DOCX) | 13 | 1.63 MB | 0.85 MB | **52.0%** |
| MP4 video recordings | 16 | 126.38 MB | 25.87 MB | **20.5%** |

**How savings are measured:** bytes belonging to chunks that were already in the store, divided by the total bytes processed.
The CLI prints this after `store` on a folder.

**What these numbers do and don't show**
- The invoices share a template, so high overlap is expected. This is close to a best case.
- MP4 files are already compressed, which makes most of their bytes unique. The 20.5% comes from repeated content between recordings.
- Both datasets are small. Results on larger and more varied data could be quite different.

### Compress after deduplicating, not before
Compressing a file (for example with DEFLATE / `.zip`) before deduplication destroyed most of the savings in testing.
A small edit to the original changes most of the compressed output, so chunks stop matching between versions.
Raw data should be deduplicated first, and the unique chunks compressed afterwards.

---

## Running it

### Prerequisites
- Rust toolchain ([rustup](https://rustup.rs/))
- Node.js 18+ and npm
- `wasm-pack` (`cargo install wasm-pack`), only needed to rebuild the WebAssembly module

### Web app
```bash
git clone https://github.com/Gevry/OneCopy.git
cd OneCopy/web
npm install
npm run dev
```
Open `http://localhost:5173` and drop files onto the page.

### Command-line tool
```bash
cd OneCopy
cargo build --release

# Store a file, or every file in a folder (recursively)
./target/release/onecopy store ./my-folder

# Rebuild a file from its manifest and verify it
./target/release/onecopy restore ./manifests/invoice.pdf.json
```

### Tests
```bash
cargo test
```
The unit tests check that output is deterministic, that chunks cover the whole file with no gaps or overlaps, the full-file hash, empty input, and inputs smaller than the minimum chunk size.

---

## Project layout

```text
OneCopy/
├── src/
│   ├── lib.rs              # Core: FastCDC chunking, BLAKE3 hashing, manifests, WASM bindings, unit tests
│   └── main.rs             # CLI: store / restore
├── web/
│   ├── public/             # Compiled WebAssembly module
│   ├── src/
│   │   ├── components/     # React UI components
│   │   ├── lib/
│   │   │   ├── db.js       # IndexedDB chunk store with reference counting
│   │   │   └── wasmBridge.js
│   │   ├── wasm/           # wasm-bindgen JavaScript glue
│   │   └── App.jsx
│   └── vite.config.js
├── docs/                   # README images
└── Cargo.toml
```

## Possible next steps
- A larger, more varied benchmark set, including versioned documents.
- Compressing unique chunks (e.g. zstd) after deduplication.
- Encrypting chunks at rest.
