import { motion } from 'framer-motion';
import { Upload, Loader2, CheckCircle2, FileSearch, Database, Hash } from 'lucide-react';

const PHASES = [
  { key: 'reading', label: 'Reading', icon: FileSearch },
  { key: 'chunking', label: 'Chunking', icon: Hash },
  { key: 'storing', label: 'Storing', icon: Database },
];

function PhaseIndicator({ currentPhase }) {
  const phaseOrder = ['reading', 'chunking', 'storing'];
  const currentIndex = phaseOrder.indexOf(currentPhase);

  return (
    <div className="flex items-center justify-center gap-1 sm:gap-2 mt-5">
      {PHASES.map((phase, i) => {
        const isComplete = i < currentIndex;
        const isActive = i === currentIndex;
        const Icon = phase.icon;

        return (
          <div key={phase.key} className="flex items-center gap-1 sm:gap-2">
            {i > 0 && (
              <div
                className={`w-6 sm:w-10 h-px transition-colors duration-300 ${
                  isComplete ? 'bg-emerald-500' : 'bg-zinc-800'
                }`}
              />
            )}
            <div
              className={`pipeline-phase ${
                isComplete
                  ? 'pipeline-phase--complete'
                  : isActive
                  ? 'pipeline-phase--active'
                  : 'pipeline-phase--idle'
              }`}
            >
              {isComplete ? (
                <CheckCircle2 className="w-3.5 h-3.5" />
              ) : isActive ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Icon className="w-3.5 h-3.5" />
              )}
              <span className="hidden sm:inline">{phase.label}</span>
            </div>
          </div>
        );
      })}
    </div>
  );
}

export default function DropZone({
  onFilesSelected,
  isProcessing,
  currentPhase,
  progress,
  currentFile,
  chunkProgress,
  dragOver,
  onDragOver,
  onDragLeave,
  onDrop,
}) {
  const handleClick = () => {
    if (!isProcessing) {
      document.getElementById('file-input').click();
    }
  };

  const handleFileInput = (e) => {
    if (e.target.files.length > 0) {
      onFilesSelected(e.target.files);
      e.target.value = ''; // Reset so same file can be re-selected
    }
  };

  return (
    <motion.div
      onDragOver={onDragOver}
      onDragLeave={onDragLeave}
      onDrop={onDrop}
      animate={{
        borderColor: dragOver
          ? 'rgba(99, 102, 241, 0.5)'
          : isProcessing
          ? 'rgba(99, 102, 241, 0.2)'
          : 'rgba(255, 255, 255, 0.06)',
        backgroundColor: dragOver
          ? 'rgba(99, 102, 241, 0.04)'
          : 'rgba(18, 18, 26, 0.3)',
      }}
      transition={{ duration: 0.2 }}
      className={`relative rounded-2xl border-2 border-dashed transition-all ${
        dragOver ? 'animate-pulse-glow' : ''
      } ${isProcessing ? 'cursor-default' : 'cursor-pointer'}`}
      onClick={handleClick}
    >
      <input
        id="file-input"
        type="file"
        multiple
        className="hidden"
        onChange={handleFileInput}
      />

      {isProcessing ? (
        <div className="px-6 py-10 text-center">
          {/* Phase pipeline */}
          <PhaseIndicator currentPhase={currentPhase} />

          {/* File info */}
          <div className="mt-5">
            <p className="text-zinc-200 font-medium text-sm">{currentFile}</p>
            {chunkProgress && (
              <p className="text-zinc-500 text-xs mt-1.5 font-mono">
                Chunk {chunkProgress.current.toLocaleString()} of{' '}
                {chunkProgress.total.toLocaleString()}
                {chunkProgress.deduped > 0 && (
                  <span className="text-emerald-400 ml-2">
                    · {chunkProgress.deduped} deduped
                  </span>
                )}
              </p>
            )}
          </div>

          {/* Progress bar */}
          <div className="max-w-sm mx-auto mt-5">
            <div className="h-1.5 bg-surface-800 rounded-full overflow-hidden">
              <motion.div
                className="h-full rounded-full bg-gradient-to-r from-indigo-600 to-indigo-400"
                initial={{ width: 0 }}
                animate={{ width: `${progress}%` }}
                transition={{ duration: 0.3, ease: 'easeOut' }}
              />
            </div>
            <p className="text-zinc-600 text-[11px] mt-2 font-mono">{progress}%</p>
          </div>
        </div>
      ) : (
        <div className="px-6 py-14 text-center">
          <motion.div
            animate={dragOver ? { scale: 1.08, y: -4 } : { scale: 1, y: 0 }}
            transition={{ type: 'spring', stiffness: 300, damping: 20 }}
          >
            <Upload
              className={`w-10 h-10 mx-auto transition-colors duration-200 ${
                dragOver ? 'text-indigo-400' : 'text-zinc-700'
              }`}
              strokeWidth={1.5}
            />
          </motion.div>

          <p className="mt-5 text-zinc-300 font-medium">
            {dragOver ? 'Drop to deduplicate' : 'Drag & drop files here'}
          </p>
          <p className="text-zinc-600 text-sm mt-1.5">
            or{' '}
            <span className="text-indigo-400 hover:text-indigo-300 transition-colors">
              browse files
            </span>{' '}
            · max 500 MB per file
          </p>
        </div>
      )}
    </motion.div>
  );
}
