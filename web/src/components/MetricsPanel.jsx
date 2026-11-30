import { motion } from 'framer-motion';
import { HardDrive, Database, TrendingDown } from 'lucide-react';

function formatBytes(bytes) {
  if (bytes === 0) return '0 B';
  const k = 1024;
  const sizes = ['B', 'KB', 'MB', 'GB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return `${(bytes / Math.pow(k, i)).toFixed(i > 1 ? 2 : 0)} ${sizes[i]}`;
}

function MetricCard({ label, value, sub, icon: Icon, accentColor, glowColor }) {
  return (
    <div className="glass-card group rounded-2xl p-5 transition-all duration-200 hover:shadow-2xl">
      <div className="flex items-start justify-between">
        <div className="space-y-2.5">
          <p className="text-[11px] font-medium text-zinc-500 uppercase tracking-widest">
            {label}
          </p>
          <motion.p
            key={value}
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.3 }}
            className="text-2xl font-extrabold text-zinc-50 tracking-tight"
          >
            {value}
          </motion.p>
          <p className="text-[11px] text-zinc-600">{sub}</p>
        </div>
        <div
          className={`w-9 h-9 rounded-xl border border-white/[0.06] flex items-center justify-center ${accentColor}`}
          style={{ backgroundColor: glowColor }}
        >
          <Icon className="w-4 h-4" />
        </div>
      </div>
    </div>
  );
}

function DedupGauge({ actualStorage, totalLogicalSize, savingsPercent }) {
  const storagePercent = totalLogicalSize > 0
    ? ((actualStorage / totalLogicalSize) * 100).toFixed(1)
    : 100;
  const savedPercent = savingsPercent.toFixed(1);

  if (totalLogicalSize === 0) return null;

  return (
    <div className="glass-card rounded-2xl p-5">
      <div className="flex items-center justify-between mb-3">
        <span className="text-[11px] font-medium text-zinc-500 uppercase tracking-widest">
          Storage Efficiency
        </span>
        <span className="text-xs font-mono text-zinc-400">
          {savedPercent}% deduplicated
        </span>
      </div>

      <div className="dedup-gauge">
        <div className="flex h-full">
          <motion.div
            className="dedup-gauge__fill bg-amber-500/80"
            initial={{ width: 0 }}
            animate={{ width: `${storagePercent}%` }}
            transition={{ duration: 0.8, ease: [0.22, 1, 0.36, 1] }}
          />
          <motion.div
            className="dedup-gauge__fill bg-emerald-500/80"
            initial={{ width: 0 }}
            animate={{ width: `${savedPercent}%` }}
            transition={{ duration: 0.8, delay: 0.1, ease: [0.22, 1, 0.36, 1] }}
          />
        </div>
      </div>

      <div className="flex items-center justify-between mt-3 text-[11px]">
        <div className="flex items-center gap-1.5">
          <div className="w-2 h-2 rounded-full bg-amber-500/80" />
          <span className="text-zinc-500">
            Stored: {formatBytes(actualStorage)}
          </span>
        </div>
        <div className="flex items-center gap-1.5">
          <div className="w-2 h-2 rounded-full bg-emerald-500/80" />
          <span className="text-zinc-500">
            Saved: {formatBytes(totalLogicalSize - actualStorage)}
          </span>
        </div>
      </div>
    </div>
  );
}

export default function MetricsPanel({ stats }) {
  const metrics = [
    {
      label: 'Total Logical Size',
      value: formatBytes(stats.totalLogicalSize),
      sub: `${stats.fileCount} file${stats.fileCount !== 1 ? 's' : ''} ingested`,
      icon: HardDrive,
      accentColor: 'text-indigo-400',
      glowColor: 'rgba(99, 102, 241, 0.1)',
    },
    {
      label: 'Actual Storage',
      value: formatBytes(stats.actualStorage),
      sub: `${stats.uniqueChunks.toLocaleString()} unique chunks`,
      icon: Database,
      accentColor: 'text-amber-400',
      glowColor: 'rgba(245, 158, 11, 0.1)',
    },
    {
      label: 'Space Saved',
      value: formatBytes(stats.savings),
      sub:
        stats.savingsPercent > 0
          ? `${stats.savingsPercent.toFixed(1)}% deduplication ratio`
          : 'Process files to see savings',
      icon: TrendingDown,
      accentColor: 'text-emerald-400',
      glowColor: 'rgba(16, 185, 129, 0.1)',
    },
  ];

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
        {metrics.map((m) => (
          <MetricCard key={m.label} {...m} />
        ))}
      </div>

      <DedupGauge
        actualStorage={stats.actualStorage}
        totalLogicalSize={stats.totalLogicalSize}
        savingsPercent={stats.savingsPercent}
      />
    </div>
  );
}
