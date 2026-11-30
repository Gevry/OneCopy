export default function Footer() {
  return (
    <footer className="py-8 text-center">
      <div className="flex items-center justify-center gap-3 flex-wrap text-[11px] text-zinc-700">
        <span className="px-2 py-0.5 rounded-full border border-white/[0.04]">
          FastCDC v2020
        </span>
        <span className="px-2 py-0.5 rounded-full border border-white/[0.04]">
          BLAKE3
        </span>
        <span className="px-2 py-0.5 rounded-full border border-white/[0.04]">
          WebAssembly
        </span>
        <span className="px-2 py-0.5 rounded-full border border-white/[0.04]">
          Rust
        </span>
      </div>
      <p className="mt-3 text-zinc-800 text-[11px]">
        Runs entirely in your browser · No server required
      </p>
    </footer>
  );
}
