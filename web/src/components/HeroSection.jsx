import { motion } from 'framer-motion';
import { Zap, Shield, Globe } from 'lucide-react';

const features = [
  { icon: Zap, label: 'FastCDC', desc: 'Content-Defined Chunking' },
  { icon: Shield, label: 'BLAKE3', desc: 'Cryptographic Hashing' },
  { icon: Globe, label: 'Zero Server', desc: 'Runs in Your Browser' },
];

export default function HeroSection() {
  return (
    <motion.div
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.5, ease: 'easeOut' }}
      className="text-center py-12 px-6"
    >
      <motion.h2
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ delay: 0.1, duration: 0.5 }}
        className="text-3xl sm:text-4xl font-extrabold tracking-tight text-zinc-50"
      >
        Eliminate Redundant{' '}
        <span className="bg-gradient-to-r from-indigo-400 to-indigo-300 bg-clip-text text-transparent">
          Storage
        </span>
      </motion.h2>

      <motion.p
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ delay: 0.2, duration: 0.5 }}
        className="mt-4 text-zinc-500 max-w-lg mx-auto text-sm leading-relaxed"
      >
        Sub-file deduplication powered by WebAssembly.
        Drop any file to identify and eliminate duplicate byte sequences — entirely client-side.
      </motion.p>

      <motion.div
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ delay: 0.35, duration: 0.5 }}
        className="mt-8 flex items-center justify-center gap-3 flex-wrap"
      >
        {features.map((f) => (
          <div
            key={f.label}
            className="flex items-center gap-2 px-3 py-1.5 rounded-full bg-surface-900/80 border border-white/[0.06] text-xs text-zinc-400"
          >
            <f.icon className="w-3.5 h-3.5 text-indigo-400" />
            <span className="font-medium text-zinc-300">{f.label}</span>
            <span className="text-zinc-600 hidden sm:inline">· {f.desc}</span>
          </div>
        ))}
      </motion.div>
    </motion.div>
  );
}
