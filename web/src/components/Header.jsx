import { Layers, Shield, Github } from 'lucide-react';

export default function Header({ wasmReady }) {
  return (
    <>
      {/* Brand gradient bar — Linear-inspired top accent */}
      <div className="brand-bar animate-gradient" />

      <header className="border-b border-white/[0.06] bg-surface-950/80 backdrop-blur-2xl sticky top-0 z-40">
        <div className="max-w-6xl mx-auto px-6 h-14 flex items-center justify-between">
          {/* ── Brand ──────────────────────────────────────── */}
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-indigo-500 to-indigo-700 flex items-center justify-center shadow-lg shadow-indigo-500/20">
              <Layers className="w-4 h-4 text-white" />
            </div>
            <div className="flex items-baseline gap-2">
              <h1 className="text-sm font-semibold tracking-tight text-zinc-50">
                OneCopy
              </h1>
              <span className="text-[10px] text-zinc-600 font-medium tracking-widest uppercase hidden sm:inline">
                Deduplication Engine
              </span>
            </div>
          </div>

          {/* ── Status + Links ─────────────────────────────── */}
          <div className="flex items-center gap-3">
            {/* WASM status pill */}
            <div className="flex items-center gap-2 px-2.5 py-1 rounded-full bg-surface-900/80 border border-white/[0.06] text-[11px] text-zinc-400">
              <span className="relative flex h-1.5 w-1.5">
                <span
                  className={`absolute inline-flex h-full w-full rounded-full opacity-75 ${
                    wasmReady
                      ? 'bg-emerald-400 animate-ping'
                      : 'bg-amber-400 animate-pulse'
                  }`}
                />
                <span
                  className={`relative inline-flex rounded-full h-1.5 w-1.5 ${
                    wasmReady ? 'bg-emerald-400' : 'bg-amber-400'
                  }`}
                />
              </span>
              <span className="font-medium">
                {wasmReady ? 'Engine Ready' : 'Loading...'}
              </span>
              <Shield className="w-3 h-3 text-zinc-600" />
            </div>

            {/* GitHub link */}
            <a
              href="https://github.com/Gevry/OneCopy"
              target="_blank"
              rel="noopener noreferrer"
              className="w-8 h-8 rounded-lg border border-white/[0.06] bg-surface-900/50 flex items-center justify-center text-zinc-500 hover:text-zinc-300 hover:border-white/[0.12] transition-all duration-200"
            >
              <Github className="w-4 h-4" />
            </a>
          </div>
        </div>
      </header>
    </>
  );
}
