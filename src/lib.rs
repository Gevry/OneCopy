//! OneCopy - file deduplication engine
//! Hashes files and chunks them using FastCDC

use fastcdc::v2020::FastCDC;
use serde::{Deserialize, Serialize};

// chunk size constants
const MIN_CHUNK_SIZE: usize = 2_048;   // min chunk size
const AVG_CHUNK_SIZE: usize = 8_192;   // target chunk size
const MAX_CHUNK_SIZE: usize = 65_536;  // max chunk size

// ─── Data structures ─────────────────────────────────────────────────────────

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ChunkInfo {
    pub sequence_order: usize,  // chunk number
    pub offset: usize,          // where it starts
    pub chunk_size: usize,      // how many bytes
    pub blake3_hash: String,    // the hash
}

// file manifest with all chunks
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct FileManifest {
    pub file_name: String,
    pub total_size: usize,
    pub full_file_hash: String,
    pub chunks: Vec<ChunkInfo>,
}

// main function - hash file and split into chunks
pub fn process_bytes(file_name: &str, data: &[u8]) -> FileManifest {
    // hash the whole file
    let full_file_hash = blake3::hash(data).to_hex().to_string();

    // chunk the data
    let chunker = FastCDC::new(data, MIN_CHUNK_SIZE, AVG_CHUNK_SIZE, MAX_CHUNK_SIZE);

    // hash each chunk
    let chunks: Vec<ChunkInfo> = chunker
        .enumerate()
        .map(|(index, chunk)| {
            let chunk_bytes = &data[chunk.offset..chunk.offset + chunk.length];
            let hash = blake3::hash(chunk_bytes).to_hex().to_string();

            ChunkInfo {
                sequence_order: index,
                offset: chunk.offset,
                chunk_size: chunk.length,
                blake3_hash: hash,
            }
        })
        .collect();

    FileManifest {
        file_name: file_name.to_string(),
        total_size: data.len(),
        full_file_hash,
        chunks,
    }
}

// tests
#[cfg(test)]
mod tests {
    use super::*;

    // should produce same output twice
    #[test]
    fn deterministic_output() {
        let data: Vec<u8> = (0..32_768u32).map(|i| (i.wrapping_mul(2654435761)) as u8).collect();

        let m1 = process_bytes("test.bin", &data);
        let m2 = process_bytes("test.bin", &data);

        assert_eq!(m1.full_file_hash, m2.full_file_hash);
        assert_eq!(m1.chunks.len(), m2.chunks.len());
        for (a, b) in m1.chunks.iter().zip(m2.chunks.iter()) {
            assert_eq!(a.blake3_hash, b.blake3_hash);
            assert_eq!(a.offset, b.offset);
            assert_eq!(a.chunk_size, b.chunk_size);
        }
    }

    // chunks should cover the whole file
    #[test]
    fn chunks_cover_entire_file() {
        let data = vec![0xABu8; 100_000];
        let manifest = process_bytes("filler.bin", &data);

        assert_eq!(manifest.total_size, data.len());

        let mut expected_offset = 0usize;
        for (i, chunk) in manifest.chunks.iter().enumerate() {
            assert_eq!(chunk.sequence_order, i, "sequence_order mismatch at chunk {i}");
            assert_eq!(chunk.offset, expected_offset, "gap/overlap at chunk {i}");
            assert!(chunk.chunk_size > 0, "zero-length chunk at {i}");
            expected_offset += chunk.chunk_size;
        }
        assert_eq!(expected_offset, data.len(), "chunks don't cover the entire file");
    }

    // full file hash should match blake3
    #[test]
    fn full_file_hash_matches_blake3() {
        let data = b"Hello, OneCopy! This is an integrity test.";
        let manifest = process_bytes("greeting.txt", data);

        let expected = blake3::hash(data).to_hex().to_string();
        assert_eq!(manifest.full_file_hash, expected);
    }

    // test empty file
    #[test]
    fn empty_file() {
        let manifest = process_bytes("empty.bin", &[]);
        assert_eq!(manifest.total_size, 0);
        assert!(manifest.chunks.is_empty());
        // BLAKE3 of empty input is well-defined.
        let expected = blake3::hash(&[]).to_hex().to_string();
        assert_eq!(manifest.full_file_hash, expected);
    }

    // tiny file should be one chunk
    #[test]
    fn tiny_file_single_chunk() {
        let data = vec![42u8; 512]; // 512 bytes — well under 2 KB minimum
        let manifest = process_bytes("tiny.bin", &data);

        assert_eq!(manifest.chunks.len(), 1);
        assert_eq!(manifest.chunks[0].offset, 0);
        assert_eq!(manifest.chunks[0].chunk_size, 512);
    }
}

// wasm bindings
#[cfg(target_arch = "wasm32")]
use wasm_bindgen::prelude::*;

#[cfg(target_arch = "wasm32")]
#[wasm_bindgen(start)]
pub fn init_panic_hook() {
    console_error_panic_hook::set_once();
}

// expose to js - returns json string
#[cfg(target_arch = "wasm32")]
#[wasm_bindgen(js_name = processBytes)]
pub fn process_bytes_wasm(file_name: &str, data: &[u8]) -> Result<String, JsValue> {
    let manifest = process_bytes(file_name, data);
    serde_json::to_string(&manifest)
        .map_err(|e| JsValue::from_str(&format!("Failed to serialize manifest: {}", e)))
}

// expose to js - returns object
#[cfg(target_arch = "wasm32")]
#[wasm_bindgen(js_name = processBytesObject)]
pub fn process_bytes_object_wasm(file_name: &str, data: &[u8]) -> Result<JsValue, JsValue> {
    let manifest = process_bytes(file_name, data);
    serde_wasm_bindgen::to_value(&manifest)
        .map_err(|e| JsValue::from_str(&format!("Failed to serialize manifest: {}", e)))
}
