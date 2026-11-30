import { useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  FileText,
  Download,
  Trash2,
  Layers,
  Search,
  ChevronDown,
  ChevronRight,
  X,
} from 'lucide-react';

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

function ConfirmModal({ message, onConfirm, onCancel }) {
  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm"
      onClick={onCancel}
    >
      <motion.div
        initial={{ opacity: 0, scale: 0.95, y: 10 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.95, y: 10 }}
        className="glass-card rounded-2xl p-6 max-w-sm w-full mx-4 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <p className="text-sm text-zinc-200 font-medium">{message}</p>
        <p className="text-xs text-zinc-500 mt-2">
          This action cannot be undone. Chunks with no remaining references will be garbage collected.
        </p>
        <div className="flex items-center justify-end gap-2 mt-5">
          <button
            onClick={onCancel}
            className="px-3 py-1.5 rounded-lg border border-white/[0.06] text-zinc-400 text-xs font-medium hover:text-zinc-200 hover:border-white/[0.12] transition-all"
          >
            Cancel
          </button>
          <button
            onClick={onConfirm}
            className="px-3 py-1.5 rounded-lg bg-red-500/10 border border-red-500/20 text-red-300 text-xs font-medium hover:bg-red-500/20 transition-all"
          >
            Delete
          </button>
        </div>
      </motion.div>
    </motion.div>
  );
}

function FileRow({ manifest, onReconstruct, onDelete, index }) {
  const [expanded, setExpanded] = useState(false);

  return (
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, x: -16 }}
      transition={{ delay: index * 0.02 }}
    >
      {/* Main row */}
      <div className="px-5 py-3.5 flex items-center justify-between hover:bg-white/[0.015] transition-colors duration-150 group">
        <div className="flex items-center gap-3 min-w-0 flex-1">
          {/* Expand toggle */}
          <button
            onClick={() => setExpanded(!expanded)}
            className="shrink-0 text-zinc-600 hover:text-zinc-400 transition-colors"
          >
            {expanded ? (
              <ChevronDown className="w-3.5 h-3.5" />
            ) : (
              <ChevronRight className="w-3.5 h-3.5" />
            )}
          </button>

          {/* File icon */}
          <div className="w-8 h-8 rounded-lg bg-surface-800/80 border border-white/[0.06] flex items-center justify-center shrink-0">
            <FileText className="w-3.5 h-3.5 text-zinc-500" />
          </div>

          {/* File info */}
          <div className="min-w-0">
            <p className="text-sm font-medium text-zinc-200 truncate">
              {manifest.fileName}
            </p>
            <div className="flex items-center gap-2.5 mt-0.5">
              <span className="text-[11px] text-zinc-600">
                {formatBytes(manifest.totalSize)}
              </span>
              <span className="text-zinc-800">·</span>
              <span className="text-[11px] text-zinc-600">
                {manifest.chunks?.length || 0} chunks
              </span>
              <span className="text-zinc-800">·</span>
              <span className="text-[11px] text-zinc-600">
                {formatDate(manifest.storedAt)}
              </span>
            </div>
          </div>
        </div>

        {/* Always-visible actions */}
        <div className="flex items-center gap-1.5 shrink-0 ml-3">
          <button
            onClick={() => onReconstruct(manifest)}
            className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-indigo-500/8 border border-indigo-500/15 text-indigo-300 text-[11px] font-medium hover:bg-indigo-500/15 transition-all duration-200"
            title="Reconstruct & download"
          >
            <Download className="w-3 h-3" />
            <span className="hidden sm:inline">Restore</span>
          </button>
          <button
            onClick={() => onDelete(manifest)}
            className="flex items-center justify-center w-7 h-7 rounded-lg border border-white/[0.06] text-zinc-600 hover:text-red-400 hover:border-red-500/20 hover:bg-red-500/5 transition-all duration-200"
            title="Delete manifest & dereference chunks"
          >
            <Trash2 className="w-3 h-3" />
          </button>
        </div>
      </div>

      {/* Expanded chunk detail */}
      <AnimatePresence>
        {expanded && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.2 }}
            className="overflow-hidden"
          >
            <div className="px-5 pb-4 pt-1 ml-[52px]">
              <div className="bg-surface-900/50 rounded-xl border border-white/[0.04] p-3 max-h-48 overflow-y-auto">
                <div className="grid grid-cols-[auto_1fr_auto] gap-x-4 gap-y-1 text-[11px]">
                  <span className="text-zinc-600 font-medium">#</span>
                  <span className="text-zinc-600 font-medium">BLAKE3 Hash</span>
                  <span className="text-zinc-600 font-medium text-right">Size</span>
                  {manifest.chunks?.slice(0, 50).map((chunk) => (
                    <Fragment key={chunk.sequenceOrder}>
                      <span className="text-zinc-600 font-mono">{chunk.sequenceOrder}</span>
                      <span className="text-zinc-400 font-mono truncate">
                        {chunk.blake3Hash}
                      </span>
                      <span className="text-zinc-500 font-mono text-right">
                        {formatBytes(chunk.chunkSize)}
                      </span>
                    </Fragment>
                  ))}
                  {manifest.chunks?.length > 50 && (
                    <>
                      <span />
                      <span className="text-zinc-600 italic">
                        ... and {manifest.chunks.length - 50} more chunks
                      </span>
                      <span />
                    </>
                  )}
                </div>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </motion.div>
  );
}

// Need Fragment for the chunk detail grid
import { Fragment } from 'react';

export default function FileTable({ manifests, onReconstruct, onDelete, onClearAll }) {
  const [searchQuery, setSearchQuery] = useState('');
  const [confirmAction, setConfirmAction] = useState(null);

  const filteredManifests = searchQuery
    ? manifests.filter((m) =>
        m.fileName.toLowerCase().includes(searchQuery.toLowerCase())
      )
    : manifests;

  const handleDelete = (manifest) => {
    setConfirmAction({
      message: `Delete "${manifest.fileName}" and dereference its ${manifest.chunks?.length || 0} chunks?`,
      onConfirm: () => {
        onDelete(manifest);
        setConfirmAction(null);
      },
    });
  };

  const handleClearAll = () => {
    setConfirmAction({
      message: `Delete all ${manifests.length} files and wipe the entire chunk store?`,
      onConfirm: () => {
        onClearAll();
        setConfirmAction(null);
      },
    });
  };

  return (
    <>
      {/* Confirmation modal */}
      <AnimatePresence>
        {confirmAction && (
          <ConfirmModal
            message={confirmAction.message}
            onConfirm={confirmAction.onConfirm}
            onCancel={() => setConfirmAction(null)}
          />
        )}
      </AnimatePresence>

      <div className="glass-card rounded-2xl overflow-hidden">
        {/* Table header */}
        <div className="px-5 py-3.5 border-b border-white/[0.06] flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <FileText className="w-4 h-4 text-zinc-600" />
            <h2 className="text-sm font-semibold text-zinc-200">
              Processed Files
            </h2>
            {manifests.length > 0 && (
              <span className="text-[11px] px-1.5 py-0.5 rounded-full bg-surface-800 text-zinc-500 border border-white/[0.06] font-mono">
                {manifests.length}
              </span>
            )}
          </div>

          <div className="flex items-center gap-2">
            {/* Search */}
            {manifests.length > 3 && (
              <div className="relative">
                <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3 h-3 text-zinc-600" />
                <input
                  type="text"
                  placeholder="Filter..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="w-36 pl-7 pr-2 py-1 rounded-lg bg-surface-900/80 border border-white/[0.06] text-xs text-zinc-300 placeholder-zinc-700 focus:outline-none focus:border-indigo-500/30 transition-colors"
                />
              </div>
            )}

            {/* Clear all */}
            {manifests.length > 0 && (
              <button
                onClick={handleClearAll}
                className="text-[11px] text-zinc-600 hover:text-red-400 transition-colors duration-200 flex items-center gap-1 px-2 py-1 rounded-lg hover:bg-red-500/5"
              >
                <Trash2 className="w-3 h-3" />
                Clear all
              </button>
            )}
          </div>
        </div>

        {/* Table body */}
        {filteredManifests.length === 0 ? (
          <div className="py-16 text-center">
            <div className="w-14 h-14 rounded-2xl bg-surface-900/80 border border-white/[0.06] flex items-center justify-center mx-auto mb-4">
              <Layers className="w-7 h-7 text-zinc-800" />
            </div>
            <p className="text-zinc-500 font-medium text-sm">
              {manifests.length > 0 ? 'No matching files' : 'No files processed yet'}
            </p>
            <p className="text-zinc-700 text-xs mt-1">
              {manifests.length > 0
                ? 'Try adjusting your search query'
                : 'Drop a file above to get started'}
            </p>
          </div>
        ) : (
          <div className="divide-y divide-white/[0.04]">
            <AnimatePresence>
              {filteredManifests.map((manifest, i) => (
                <FileRow
                  key={manifest.fullFileHash}
                  manifest={manifest}
                  onReconstruct={onReconstruct}
                  onDelete={handleDelete}
                  index={i}
                />
              ))}
            </AnimatePresence>
          </div>
        )}
      </div>
    </>
  );
}
