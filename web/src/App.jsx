import { useState, useEffect, useCallback } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  Layers,
  Upload,
  HardDrive,
  Database,
  TrendingDown,
  FileText,
  Download,
  Trash2,
  Loader2,
  CheckCircle2,
  XCircle,
  Zap,
  Shield,
} from 'lucide-react';
import {
  initWasm,
  chunkFile,
  normalizeManifest,
  isWasmReady,
  MAX_FILE_SIZE,
} from './lib/wasmBridge.js';
import {
  storeChunk,
  getChunk,
  storeManifest,
  getAllManifests,
  deleteManifest,
  getStorageStats,
  clearAllData,
} from './lib/db.js';

// ─── Helpers ─────────────────────────────────────────────────────────────────

function formatBytes(bytes) {
  if (bytes === 0) return '0 B';
  const k = 1024;
  const sizes = ['B', 'KB', 'MB', 'GB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return `${(bytes / Math.pow(k, i)).toFixed(i > 1 ? 2 : 0)} ${sizes[i]}`;
}

function formatDate(iso) {
  if (!iso) return '—';
  return new Date(iso).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

// ─── App ─────────────────────────────────────────────────────────────────────

export default function App() {
  // State
  const [wasmReady, setWasmReady] = useState(false);
  const [wasmError, setWasmError] = useState(null);
  const [processing, setProcessing] = useState(false);
  const [processingFile, setProcessingFile] = useState('');
  const [processingProgress, setProcessingProgress] = useState(0);
  const [manifests, setManifests] = useState([]);
  const [stats, setStats] = useState({
    totalLogicalSize: 0,
    actualStorage: 0,
    savings: 0,
    savingsPercent: 0,
    fileCount: 0,
    uniqueChunks: 0,
  });
  const [dragOver, setDragOver] = useState(false);
  const [toast, setToast] = useState(null);

  // ── Initialize WASM + load persisted data ──────────────────────────────

  useEffect(() => {
    async function boot() {
      try {
        await initWasm();
        setWasmReady(true);
      } catch (err) {
        console.error('[OneCopy] WASM init failed:', err);
        setWasmError(err.message || 'Failed to load WASM engine');
      }

      try {
        const [loadedManifests, loadedStats] = await Promise.all([
          getAllManifests(),
          getStorageStats(),
        ]);
        setManifests(loadedManifests);
        setStats(loadedStats);
      } catch (err) {
        console.error('[OneCopy] DB load failed:', err);
      }
    }
    boot();
  }, []);

  // ── Toast helper ───────────────────────────────────────────────────────

  const showToast = useCallback((message, type = 'info') => {
    setToast({ message, type });
    setTimeout(() => setToast(null), 4000);
  }, []);

  // ── Refresh stats + manifests from IndexedDB ───────────────────────────

  const refreshData = useCallback(async () => {
    const [m, s] = await Promise.all([getAllManifests(), getStorageStats()]);
    setManifests(m);
    setStats(s);
  }, []);

  // ── Core processing pipeline ──────────────────────────────────────────

  const processFile = useCallback(
    async (file) => {
      // Size guard
      if (file.size > MAX_FILE_SIZE) {
        showToast(
          `"${file.name}" exceeds 500 MB browser memory limit.`,
          'error'
        );
        return;
      }

      if (file.size === 0) {
        showToast(`"${file.name}" is empty — skipped.`, 'error');
        return;
      }

      setProcessing(true);
      setProcessingFile(file.name);
      setProcessingProgress(10);

      try {
        // 1. Read file into ArrayBuffer → Uint8Array
        const buffer = await file.arrayBuffer();
        const uint8 = new Uint8Array(buffer);
        setProcessingProgress(30);

        // 2. Run WASM chunking pipeline
        const rawManifest = chunkFile(file.name, uint8);
        const manifest = normalizeManifest(rawManifest);
        setProcessingProgress(50);

        // 3. Store unique chunks in IndexedDB
        let newChunks = 0;
        let dedupedChunks = 0;
        const totalChunks = manifest.chunks.length;

        for (let i = 0; i < totalChunks; i++) {
          const chunk = manifest.chunks[i];
          const chunkBytes = uint8.slice(
            chunk.offset,
            chunk.offset + chunk.chunkSize
          );
          const blob = new Blob([chunkBytes]);
          const result = await storeChunk(chunk.blake3Hash, blob, chunk.chunkSize);

          if (result.deduplicated) {
            dedupedChunks++;
          } else {
            newChunks++;
          }

          // Update progress (50% → 90% during chunk storage)
          if (i % 50 === 0 || i === totalChunks - 1) {
            setProcessingProgress(50 + Math.round((i / totalChunks) * 40));
          }
        }

        // 4. Store manifest
        await storeManifest(manifest);
        setProcessingProgress(100);

        // 5. Refresh UI
        await refreshData();

        const ratio =
          totalChunks > 0
            ? ((dedupedChunks / totalChunks) * 100).toFixed(1)
            : '0';
        showToast(
          `✓ "${file.name}" — ${totalChunks} chunks (${dedupedChunks} deduped, ${ratio}% ratio)`,
          'success'
        );
      } catch (err) {
        console.error('[OneCopy] Processing failed:', err);
        showToast(`Failed to process "${file.name}": ${err.message}`, 'error');
      } finally {
        setProcessing(false);
        setProcessingFile('');
        setProcessingProgress(0);
      }
    },
    [refreshData, showToast]
  );

  // ── Handle file drop / select ──────────────────────────────────────────

  const handleFiles = useCallback(
    async (fileList) => {
      if (!isWasmReady()) {
        showToast('WASM engine is still loading...', 'error');
        return;
      }

      for (const file of Array.from(fileList)) {
        await processFile(file);
      }
    },
    [processFile, showToast]
  );

  // ── Reconstruct a file from manifest + chunks ─────────────────────────

  const handleReconstruct = useCallback(
    async (manifest) => {
      try {
        showToast(`Reconstructing "${manifest.fileName}"...`, 'info');

        const parts = [];
        for (const chunk of manifest.chunks) {
          const stored = await getChunk(chunk.blake3Hash);
          if (!stored) {
            throw new Error(`Missing chunk: ${chunk.blake3Hash.slice(0, 12)}...`);
          }
          parts.push(stored.data);
        }

        const fullBlob = new Blob(parts);
        const url = URL.createObjectURL(fullBlob);
        const a = document.createElement('a');
        a.href = url;
        a.download = manifest.fileName;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);

        showToast(
          `✓ "${manifest.fileName}" reconstructed (${formatBytes(manifest.totalSize)})`,
          'success'
        );
      } catch (err) {
        showToast(`Reconstruction failed: ${err.message}`, 'error');
      }
    },
    [showToast]
  );

  // ── Delete a manifest ──────────────────────────────────────────────────

  const handleDelete = useCallback(
    async (manifest) => {
      try {
        await deleteManifest(manifest.fullFileHash);
        await refreshData();
        showToast(`Deleted "${manifest.fileName}"`, 'info');
      } catch (err) {
        showToast(`Delete failed: ${err.message}`, 'error');
      }
    },
    [refreshData, showToast]
  );

  // ── Drag & drop handlers ───────────────────────────────────────────────

  const onDragOver = (e) => {
    e.preventDefault();
    e.stopPropagation();
    setDragOver(true);
  };

  const onDragLeave = (e) => {
    e.preventDefault();
    e.stopPropagation();
    setDragOver(false);
  };

  const onDrop = (e) => {
    e.preventDefault();
    e.stopPropagation();
    setDragOver(false);
    if (e.dataTransfer.files.length > 0) {
      handleFiles(e.dataTransfer.files);
    }
  };

  const onFileInput = (e) => {
    if (e.target.files.length > 0) {
      handleFiles(e.target.files);
    }
  };

  // ─── RENDER ────────────────────────────────────────────────────────────

  return (
    <div className="noise-overlay min-h-screen">
      {/* ── Toast Notification ──────────────────────────────────────── */}
      <AnimatePresence>
        {toast && (
          <motion.div
            initial={{ opacity: 0, y: -40, x: '-50%' }}
            animate={{ opacity: 1, y: 0, x: '-50%' }}
            exit={{ opacity: 0, y: -40, x: '-50%' }}
            className={`fixed top-6 left-1/2 z-50 flex items-center gap-3 px-5 py-3 rounded-xl border text-sm font-medium shadow-2xl backdrop-blur-xl ${
              toast.type === 'error'
                ? 'bg-red-500/10 border-red-500/20 text-red-300'
                : toast.type === 'success'
                ? 'bg-emerald-500/10 border-emerald-500/20 text-emerald-300'
                : 'bg-zinc-800/80 border-white/10 text-zinc-200'
            }`}
          >
            {toast.type === 'error' ? (
              <XCircle className="w-4 h-4 shrink-0" />
            ) : toast.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 shrink-0" />
            ) : (
              <Zap className="w-4 h-4 shrink-0" />
            )}
            {toast.message}
          </motion.div>
        )}
      </AnimatePresence>

      {/* ── Header ──────────────────────────────────────────────────── */}
      <header className="border-b border-white/[0.06] bg-zinc-950/80 backdrop-blur-xl sticky top-0 z-40">
        <div className="max-w-6xl mx-auto px-6 h-16 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-indigo-500 to-indigo-700 flex items-center justify-center shadow-lg shadow-indigo-500/20">
              <Layers className="w-5 h-5 text-white" />
            </div>
            <div>
              <h1 className="text-base font-semibold tracking-tight text-zinc-50">
                OneCopy
              </h1>
              <p className="text-[11px] text-zinc-500 -mt-0.5 font-medium tracking-wide">
                DEDUPLICATION ENGINE
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <div className="flex items-center gap-2 px-3 py-1.5 rounded-lg bg-zinc-900/80 border border-white/[0.06] text-xs text-zinc-400">
              <span className="relative flex h-2 w-2">
                <span
                  className={`absolute inline-flex h-full w-full rounded-full opacity-75 ${
                    wasmReady
                      ? 'bg-emerald-400 animate-ping'
                      : 'bg-amber-400 animate-pulse'
                  }`}
                />
                <span
                  className={`relative inline-flex rounded-full h-2 w-2 ${
                    wasmReady ? 'bg-emerald-400' : 'bg-amber-400'
                  }`}
                />
              </span>
              <span className="font-medium">
                {wasmReady ? 'WASM + IndexedDB' : 'Loading...'}
              </span>
              <Shield className="w-3 h-3 text-zinc-500" />
              <span className="text-zinc-500">Offline</span>
            </div>
          </div>
        </div>
      </header>

      {/* ── Main content ────────────────────────────────────────────── */}
      <main className="max-w-6xl mx-auto px-6 py-10 space-y-8">
        {/* WASM error state */}
        {wasmError && (
          <div className="rounded-2xl border border-red-500/20 bg-red-500/5 p-6 text-center">
            <XCircle className="w-8 h-8 text-red-400 mx-auto mb-3" />
            <p className="text-red-300 font-medium">
              Failed to load WASM engine
            </p>
            <p className="text-red-400/60 text-sm mt-1">{wasmError}</p>
          </div>
        )}

        {/* ── Drop Zone ─────────────────────────────────────────────── */}
        <motion.div
          onDragOver={onDragOver}
          onDragLeave={onDragLeave}
          onDrop={onDrop}
          animate={{
            borderColor: dragOver
              ? 'rgba(99, 102, 241, 0.6)'
              : processing
              ? 'rgba(99, 102, 241, 0.3)'
              : 'rgba(255, 255, 255, 0.08)',
            backgroundColor: dragOver
              ? 'rgba(99, 102, 241, 0.05)'
              : 'rgba(24, 24, 27, 0.3)',
          }}
          transition={{ duration: 0.2 }}
          className={`relative rounded-2xl border-2 border-dashed p-12 text-center cursor-pointer transition-all ${
            dragOver ? 'animate-pulse-glow' : ''
          }`}
          onClick={() =>
            !processing && document.getElementById('file-input').click()
          }
        >
          <input
            id="file-input"
            type="file"
            multiple
            className="hidden"
            onChange={onFileInput}
          />

          {processing ? (
            <div className="space-y-4">
              <Loader2 className="w-12 h-12 text-indigo-400 mx-auto animate-spin" />
              <div>
                <p className="text-zinc-200 font-medium">
                  Chunking &amp; hashing...
                </p>
                <p className="text-zinc-500 text-sm mt-1">{processingFile}</p>
              </div>
              {/* Progress bar */}
              <div className="max-w-xs mx-auto">
                <div className="h-1.5 bg-zinc-800 rounded-full overflow-hidden">
                  <motion.div
                    className="h-full bg-gradient-to-r from-indigo-500 to-indigo-400 rounded-full"
                    initial={{ width: 0 }}
                    animate={{ width: `${processingProgress}%` }}
                    transition={{ duration: 0.3, ease: 'easeOut' }}
                  />
                </div>
                <p className="text-zinc-600 text-xs mt-2">
                  {processingProgress}%
                </p>
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              <motion.div
                animate={dragOver ? { scale: 1.1, y: -4 } : { scale: 1, y: 0 }}
                transition={{ type: 'spring', stiffness: 300 }}
              >
                <Upload
                  className={`w-12 h-12 mx-auto transition-colors duration-200 ${
                    dragOver ? 'text-indigo-400' : 'text-zinc-600'
                  }`}
                />
              </motion.div>
              <div>
                <p className="text-zinc-300 font-medium text-lg">
                  {dragOver ? 'Drop to deduplicate' : 'Drag & drop files here'}
                </p>
                <p className="text-zinc-600 text-sm mt-1">
                  or click to browse · max 500 MB per file
                </p>
              </div>
            </div>
          )}
        </motion.div>

        {/* ── Metrics Panel ─────────────────────────────────────────── */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {[
            {
              label: 'Total Logical Size',
              value: formatBytes(stats.totalLogicalSize),
              sub: `${stats.fileCount} file${stats.fileCount !== 1 ? 's' : ''} stored`,
              icon: HardDrive,
              color: 'text-indigo-400',
              glow: 'group-hover:shadow-indigo-500/10',
            },
            {
              label: 'Actual Storage',
              value: formatBytes(stats.actualStorage),
              sub: `${stats.uniqueChunks.toLocaleString()} unique chunks`,
              icon: Database,
              color: 'text-amber-400',
              glow: 'group-hover:shadow-amber-500/10',
            },
            {
              label: 'Space Saved',
              value: formatBytes(stats.savings),
              sub:
                stats.savingsPercent > 0
                  ? `${stats.savingsPercent.toFixed(1)}% deduplication`
                  : 'Process files to see savings',
              icon: TrendingDown,
              color: 'text-emerald-400',
              glow: 'group-hover:shadow-emerald-500/10',
            },
          ].map((metric) => (
            <motion.div
              key={metric.label}
              layout
              className={`glass-card group rounded-2xl p-6 transition-all duration-200 hover:shadow-2xl ${metric.glow}`}
            >
              <div className="flex items-start justify-between">
                <div className="space-y-3">
                  <p className="text-xs font-medium text-zinc-500 uppercase tracking-wider">
                    {metric.label}
                  </p>
                  <motion.p
                    key={metric.value}
                    initial={{ opacity: 0, y: 8 }}
                    animate={{ opacity: 1, y: 0 }}
                    className="text-2xl font-bold text-zinc-50 tracking-tight"
                  >
                    {metric.value}
                  </motion.p>
                  <p className="text-xs text-zinc-500">{metric.sub}</p>
                </div>
                <div
                  className={`w-10 h-10 rounded-xl bg-zinc-800/80 border border-white/[0.06] flex items-center justify-center ${metric.color}`}
                >
                  <metric.icon className="w-5 h-5" />
                </div>
              </div>
            </motion.div>
          ))}
        </div>

        {/* ── Manifest History Table ─────────────────────────────────── */}
        <div className="glass-card rounded-2xl overflow-hidden">
          <div className="px-6 py-4 border-b border-white/[0.06] flex items-center justify-between">
            <div className="flex items-center gap-3">
              <FileText className="w-4 h-4 text-zinc-500" />
              <h2 className="text-sm font-semibold text-zinc-200">
                Processed Files
              </h2>
              {manifests.length > 0 && (
                <span className="text-xs px-2 py-0.5 rounded-full bg-zinc-800 text-zinc-400 border border-white/[0.06]">
                  {manifests.length}
                </span>
              )}
            </div>
            {manifests.length > 0 && (
              <button
                onClick={async () => {
                  await clearAllData();
                  await refreshData();
                  showToast('All data cleared', 'info');
                }}
                className="text-xs text-zinc-600 hover:text-red-400 transition-colors duration-200 flex items-center gap-1.5"
              >
                <Trash2 className="w-3 h-3" />
                Clear all
              </button>
            )}
          </div>

          {manifests.length === 0 ? (
            <div className="py-16 text-center">
              <div className="w-16 h-16 rounded-2xl bg-zinc-900/80 border border-white/[0.06] flex items-center justify-center mx-auto mb-4">
                <Layers className="w-8 h-8 text-zinc-700" />
              </div>
              <p className="text-zinc-500 font-medium">
                No files processed yet
              </p>
              <p className="text-zinc-700 text-sm mt-1">
                Drop a file above to get started
              </p>
            </div>
          ) : (
            <div className="divide-y divide-white/[0.04]">
              <AnimatePresence>
                {manifests.map((manifest, i) => (
                  <motion.div
                    key={manifest.fullFileHash}
                    initial={{ opacity: 0, y: 12 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, x: -20 }}
                    transition={{ delay: i * 0.03 }}
                    className="px-6 py-4 flex items-center justify-between hover:bg-white/[0.02] transition-colors duration-150 group"
                  >
                    <div className="flex items-center gap-4 min-w-0 flex-1">
                      <div className="w-9 h-9 rounded-lg bg-zinc-800/80 border border-white/[0.06] flex items-center justify-center shrink-0">
                        <FileText className="w-4 h-4 text-zinc-500" />
                      </div>
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-zinc-200 truncate">
                          {manifest.fileName}
                        </p>
                        <div className="flex items-center gap-3 mt-0.5">
                          <span className="text-xs text-zinc-600">
                            {formatBytes(manifest.totalSize)}
                          </span>
                          <span className="text-zinc-800">·</span>
                          <span className="text-xs text-zinc-600">
                            {manifest.chunks?.length || 0} chunks
                          </span>
                          <span className="text-zinc-800">·</span>
                          <span className="text-xs text-zinc-600">
                            {formatDate(manifest.storedAt)}
                          </span>
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 opacity-0 group-hover:opacity-100 transition-opacity duration-200">
                      <button
                        onClick={() => handleReconstruct(manifest)}
                        className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-500/10 border border-indigo-500/20 text-indigo-300 text-xs font-medium hover:bg-indigo-500/20 transition-all duration-200"
                      >
                        <Download className="w-3 h-3" />
                        Reconstruct
                      </button>
                      <button
                        onClick={() => handleDelete(manifest)}
                        className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-zinc-800/80 border border-white/[0.06] text-zinc-500 text-xs font-medium hover:text-red-400 hover:border-red-500/20 transition-all duration-200"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>
                  </motion.div>
                ))}
              </AnimatePresence>
            </div>
          )}
        </div>

        {/* ── Footer ────────────────────────────────────────────────── */}
        <footer className="text-center py-6 text-zinc-700 text-xs">
          <p>
            OneCopy Engine · FastCDC + BLAKE3 · WebAssembly · Built with Rust
          </p>
        </footer>
      </main>
    </div>
  );
}
