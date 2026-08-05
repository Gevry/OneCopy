// ─── OneCopy WASM Bridge ─────────────────────────────────────────────────────
//
// Thin wrapper around the compiled OneCopy WebAssembly module.
// Handles initialization (once) and provides a clean JS API for chunking.
//
// The .wasm binary is served from /public/onecopy_bg.wasm.
// The JS glue code is copied from ../pkg/onecopy.js to src/wasm/onecopy.js.

import init, { processBytes } from '../wasm/onecopy.js';

let initialized = false;
let initPromise = null;

/**
 * Initialize the WASM module.  Safe to call multiple times —
 * subsequent calls are no-ops.  Returns a promise that resolves
 * when the module is ready.
 */
export async function initWasm() {
  if (initialized) return;

  // Prevent multiple concurrent initializations
  if (!initPromise) {
    initPromise = init('/onecopy_bg.wasm')
      .then(() => {
        initialized = true;
        console.log('[OneCopy] WASM engine initialized ✓');
      })
      .catch((err) => {
        initPromise = null; // Allow retry on failure
        throw err;
      });
  }

  return initPromise;
}

/**
 * Process a file through the CDC + BLAKE3 pipeline.
 *
 * @param {string}     fileName   — Display name of the file
 * @param {Uint8Array} uint8Array — Raw file bytes
 * @returns {Object} Parsed manifest with snake_case keys from Rust serde:
 *   { file_name, total_size, full_file_hash, chunks: [...] }
 */
export function chunkFile(fileName, uint8Array) {
  if (!initialized) {
    throw new Error('WASM not initialized. Call initWasm() first.');
  }

  const jsonString = processBytes(fileName, uint8Array);
  return JSON.parse(jsonString);
}

/**
 * Normalize a raw WASM manifest (snake_case from Rust serde) into
 * a clean camelCase JS object suitable for IndexedDB storage and
 * React rendering.
 */
export function normalizeManifest(raw) {
  return {
    fileName: raw.file_name,
    totalSize: raw.total_size,
    fullFileHash: raw.full_file_hash,
    chunks: raw.chunks.map((c) => ({
      sequenceOrder: c.sequence_order,
      offset: c.offset,
      chunkSize: c.chunk_size,
      blake3Hash: c.blake3_hash,
    })),
  };
}

/** Max file size allowed in the browser (500 MB). */
export const MAX_FILE_SIZE = 500 * 1024 * 1024;

/** Check whether WASM is ready. */
export function isWasmReady() {
  return initialized;
}
