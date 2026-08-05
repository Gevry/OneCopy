// ─── OneCopy IndexedDB Storage Layer ─────────────────────────────────────────
//
// Two object stores via the `idb` library:
//   • chunks   — content-addressable blob store, keyed by BLAKE3 hash
//   • manifests — file manifests with chunk references, keyed by full-file hash
//
// Deduplication is handled at write time: if a chunk hash already exists,
// we increment its refCount instead of writing a duplicate blob.

import { openDB } from 'idb';

const DB_NAME = 'onecopy';
const DB_VERSION = 1;

// ── Database connection (lazy singleton) ─────────────────────────────────────

let dbPromise = null;

function getDB() {
  if (!dbPromise) {
    dbPromise = openDB(DB_NAME, DB_VERSION, {
      upgrade(db) {
        // Chunk store: content-addressable by BLAKE3 hash
        if (!db.objectStoreNames.contains('chunks')) {
          db.createObjectStore('chunks', { keyPath: 'hash' });
        }

        // Manifest store: keyed by full-file BLAKE3 hash
        if (!db.objectStoreNames.contains('manifests')) {
          const store = db.createObjectStore('manifests', {
            keyPath: 'fullFileHash',
          });
          store.createIndex('fileName', 'fileName', { unique: false });
          store.createIndex('storedAt', 'storedAt', { unique: false });
        }
      },
    });
  }
  return dbPromise;
}

// ── Chunk operations ─────────────────────────────────────────────────────────

/**
 * Store a chunk blob if it doesn't already exist.
 * Returns { deduplicated: true } if the hash was already present.
 */
export async function storeChunk(hash, blob, size) {
  const db = await getDB();
  const existing = await db.get('chunks', hash);

  if (existing) {
    // Chunk already exists — increment reference count (dedup win)
    existing.refCount += 1;
    await db.put('chunks', existing);
    return { deduplicated: true };
  }

  // New unique chunk — store it
  await db.put('chunks', { hash, data: blob, size, refCount: 1 });
  return { deduplicated: false };
}

/**
 * Retrieve a chunk's blob by its BLAKE3 hash.
 */
export async function getChunk(hash) {
  const db = await getDB();
  return db.get('chunks', hash);
}

// ── Manifest operations ──────────────────────────────────────────────────────

/**
 * Store (or overwrite) a file manifest.
 * Expects a normalized manifest object with camelCase keys:
 *   { fileName, totalSize, fullFileHash, chunks: [...], storedAt }
 */
export async function storeManifest(manifest) {
  const db = await getDB();
  await db.put('manifests', {
    ...manifest,
    storedAt: new Date().toISOString(),
  });
}

/**
 * Retrieve a manifest by its full-file BLAKE3 hash.
 */
export async function getManifest(fullFileHash) {
  const db = await getDB();
  return db.get('manifests', fullFileHash);
}

/**
 * Get all stored manifests, sorted by most recent first.
 */
export async function getAllManifests() {
  const db = await getDB();
  const all = await db.getAll('manifests');
  return all.sort((a, b) => (b.storedAt || '').localeCompare(a.storedAt || ''));
}

/**
 * Delete a manifest and decrement refCounts on its chunks.
 * Chunks whose refCount reaches 0 are garbage-collected.
 */
export async function deleteManifest(fullFileHash) {
  const db = await getDB();
  const manifest = await db.get('manifests', fullFileHash);

  if (manifest && manifest.chunks) {
    const tx = db.transaction('chunks', 'readwrite');
    for (const chunk of manifest.chunks) {
      const existing = await tx.store.get(chunk.blake3Hash);
      if (existing) {
        existing.refCount -= 1;
        if (existing.refCount <= 0) {
          await tx.store.delete(chunk.blake3Hash);
        } else {
          await tx.store.put(existing);
        }
      }
    }
    await tx.done;
  }

  await db.delete('manifests', fullFileHash);
}

// ── Storage statistics ───────────────────────────────────────────────────────

/**
 * Compute aggregate deduplication statistics across all stored data.
 */
export async function getStorageStats() {
  const db = await getDB();

  // Sum of all original file sizes (logical / pre-dedup)
  const manifests = await db.getAll('manifests');
  const totalLogicalSize = manifests.reduce(
    (sum, m) => sum + (m.totalSize || 0),
    0
  );

  // Sum of unique chunk sizes (actual disk usage)
  const chunkTx = db.transaction('chunks', 'readonly');
  let actualStorage = 0;
  let uniqueChunks = 0;
  let cursor = await chunkTx.store.openCursor();
  while (cursor) {
    actualStorage += cursor.value.size;
    uniqueChunks++;
    cursor = await cursor.continue();
  }

  const savings = totalLogicalSize - actualStorage;
  const savingsPercent =
    totalLogicalSize > 0 ? (savings / totalLogicalSize) * 100 : 0;

  return {
    totalLogicalSize,
    actualStorage,
    savings,
    savingsPercent,
    fileCount: manifests.length,
    uniqueChunks,
  };
}

/**
 * Wipe everything — chunks and manifests.
 */
export async function clearAllData() {
  const db = await getDB();
  const tx1 = db.transaction('chunks', 'readwrite');
  await tx1.store.clear();
  await tx1.done;
  const tx2 = db.transaction('manifests', 'readwrite');
  await tx2.store.clear();
  await tx2.done;
}
