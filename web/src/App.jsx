import { useState, useEffect, useCallback } from 'react';
import { ToastProvider, useToast } from './components/Toast.jsx';
import Header from './components/Header.jsx';
import HeroSection from './components/HeroSection.jsx';
import DropZone from './components/DropZone.jsx';
import MetricsPanel from './components/MetricsPanel.jsx';
import FileTable from './components/FileTable.jsx';
import Footer from './components/Footer.jsx';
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

// ─── Inner App (has access to ToastProvider context) ─────────────────────────

function AppInner() {
  const showToast = useToast();

  // ── State ────────────────────────────────────────────────────────────────
  const [wasmReady, setWasmReady] = useState(false);
  const [wasmError, setWasmError] = useState(null);
  const [processing, setProcessing] = useState(false);
  const [processingFile, setProcessingFile] = useState('');
  const [processingProgress, setProcessingProgress] = useState(0);
  const [processingPhase, setProcessingPhase] = useState('reading');
  const [chunkProgress, setChunkProgress] = useState(null);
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

  // ── Initialize WASM + load persisted data ────────────────────────────────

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
        const [m, s] = await Promise.all([getAllManifests(), getStorageStats()]);
        setManifests(m);
        setStats(s);
      } catch (err) {
        console.error('[OneCopy] DB load failed:', err);
      }
    }
    boot();
  }, []);

  // ── Refresh data from IndexedDB ──────────────────────────────────────────

  const refreshData = useCallback(async () => {
    const [m, s] = await Promise.all([getAllManifests(), getStorageStats()]);
    setManifests(m);
    setStats(s);
  }, []);

  // ── Core file processing pipeline ────────────────────────────────────────

  const processFile = useCallback(
    async (file) => {
      if (file.size > MAX_FILE_SIZE) {
        showToast(`"${file.name}" exceeds 500 MB browser memory limit.`, 'error');
        return;
      }
      if (file.size === 0) {
        showToast(`"${file.name}" is empty — skipped.`, 'error');
        return;
      }

      setProcessing(true);
      setProcessingFile(file.name);
      setProcessingProgress(5);
      setProcessingPhase('reading');
      setChunkProgress(null);

      try {
        // Phase 1: Read file into ArrayBuffer → Uint8Array
        const buffer = await file.arrayBuffer();
        const uint8 = new Uint8Array(buffer);
        setProcessingProgress(20);

        // Phase 2: Run WASM chunking pipeline
        setProcessingPhase('chunking');
        setProcessingProgress(30);
        const rawManifest = chunkFile(file.name, uint8);
        const manifest = normalizeManifest(rawManifest);
        setProcessingProgress(45);

        // Phase 3: Store unique chunks in IndexedDB
        setProcessingPhase('storing');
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

          // Update progress (45% → 95% during chunk storage)
          if (i % 25 === 0 || i === totalChunks - 1) {
            setProcessingProgress(45 + Math.round((i / totalChunks) * 50));
            setChunkProgress({
              current: i + 1,
              total: totalChunks,
              deduped: dedupedChunks,
            });
          }
        }

        // Finalize
        await storeManifest(manifest);
        setProcessingProgress(100);
        await refreshData();

        const ratio =
          totalChunks > 0
            ? ((dedupedChunks / totalChunks) * 100).toFixed(1)
            : '0';
        showToast(
          `"${file.name}" — ${totalChunks} chunks (${dedupedChunks} deduped, ${ratio}%)`,
          'success'
        );
      } catch (err) {
        console.error('[OneCopy] Processing failed:', err);
        showToast(`Failed: ${err.message}`, 'error');
      } finally {
        setProcessing(false);
        setProcessingFile('');
        setProcessingProgress(0);
        setProcessingPhase('reading');
        setChunkProgress(null);
      }
    },
    [refreshData, showToast]
  );

  // ── Handle file selection ────────────────────────────────────────────────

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

  // ── Reconstruct file from manifest ───────────────────────────────────────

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
        showToast(`"${manifest.fileName}" reconstructed successfully`, 'success');
      } catch (err) {
        showToast(`Reconstruction failed: ${err.message}`, 'error');
      }
    },
    [showToast]
  );

  // ── Delete manifest ──────────────────────────────────────────────────────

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

  // ── Clear all data ───────────────────────────────────────────────────────

  const handleClearAll = useCallback(async () => {
    await clearAllData();
    await refreshData();
    showToast('All data cleared', 'info');
  }, [refreshData, showToast]);

  // ── Drag & drop handlers ─────────────────────────────────────────────────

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

  // ── Render ───────────────────────────────────────────────────────────────

  return (
    <div className="noise-overlay min-h-screen">
      <Header wasmReady={wasmReady} />

      <main className="max-w-5xl mx-auto px-5 py-8 space-y-6">
        {/* WASM error state */}
        {wasmError && (
          <div className="rounded-2xl border border-red-500/20 bg-red-500/5 p-6 text-center">
            <p className="text-red-300 font-medium text-sm">
              Failed to load WASM engine
            </p>
            <p className="text-red-400/60 text-xs mt-1">{wasmError}</p>
          </div>
        )}

        {/* Hero section — only on first visit */}
        {stats.fileCount === 0 && !processing && <HeroSection />}

        {/* Drop zone */}
        <DropZone
          onFilesSelected={handleFiles}
          isProcessing={processing}
          currentPhase={processingPhase}
          progress={processingProgress}
          currentFile={processingFile}
          chunkProgress={chunkProgress}
          dragOver={dragOver}
          onDragOver={onDragOver}
          onDragLeave={onDragLeave}
          onDrop={onDrop}
        />

        {/* Metrics panel */}
        <MetricsPanel stats={stats} />

        {/* File table */}
        <FileTable
          manifests={manifests}
          onReconstruct={handleReconstruct}
          onDelete={handleDelete}
          onClearAll={handleClearAll}
        />

        <Footer />
      </main>
    </div>
  );
}

// ─── Root App (wraps with ToastProvider) ──────────────────────────────────────

export default function App() {
  return (
    <ToastProvider>
      <AppInner />
    </ToastProvider>
  );
}
