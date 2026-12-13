import { useEffect, useRef, useState } from 'react';
import { useLauncherStore } from '../store';

export default function ConsoleOverlay({ closing = false }: { closing?: boolean }) {
  const minecraftLogs = useLauncherStore((s) => s.minecraftLogs);
  const setShowConsoleOverlay = useLauncherStore((s) => s.setShowConsoleOverlay);
  const clearMinecraftLogs = useLauncherStore((s) => s.clearMinecraftLogs);
  const bottomRef = useRef<HTMLDivElement>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [minecraftLogs]);

  // Esc закрывает консоль
  useEffect(() => {
    if (closing) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setShowConsoleOverlay(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [closing, setShowConsoleOverlay]);

  const copyLogs = async () => {
    try {
      await navigator.clipboard.writeText(minecraftLogs.join('\n'));
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {}
  };

  return (
    <div
      className={`fixed inset-0 z-50 flex flex-col bg-black/80 backdrop-blur-sm ${
        closing ? 'animate-console-out pointer-events-none' : 'animate-console-in'
      }`}
    >
      <div className="flex items-center justify-between px-6 py-3 border-b border-riv-border flex-shrink-0">
        <div className="flex items-center gap-3">
          <h2 className="text-sm font-bold text-riv-text">Консоль Minecraft</h2>
          {minecraftLogs.length > 0 && (
            <span className="px-2 py-0.5 rounded-full bg-riv-surface-light border border-riv-border text-[10px] font-bold text-riv-text-muted tabular-nums">
              {minecraftLogs.length}
            </span>
          )}
        </div>
        <div className="flex items-center gap-2">
          {minecraftLogs.length > 0 && (
            <button
              onClick={copyLogs}
              className={`px-3 py-1.5 rounded-lg text-xs transition-all duration-200 border cursor-pointer active:scale-95 ${
                copied
                  ? 'bg-green-500/15 text-green-400 border-green-500/40'
                  : 'text-riv-text-muted hover:text-riv-text hover:bg-riv-surface-light border-riv-border'
              }`}
            >
              {copied ? 'Скопировано' : 'Копировать'}
            </button>
          )}
          <button
            onClick={clearMinecraftLogs}
            className="px-3 py-1.5 rounded-lg text-xs text-riv-text-muted hover:text-riv-text hover:bg-riv-surface-light transition-all duration-200 border border-riv-border cursor-pointer active:scale-95"
          >
            Очистить
          </button>
          <button
            onClick={() => setShowConsoleOverlay(false)}
            className="w-8 h-8 rounded-lg flex items-center justify-center hover:bg-riv-surface-light transition-all duration-200 text-riv-text-muted hover:text-riv-text border border-transparent hover:border-riv-border cursor-pointer active:scale-90"
          >
            <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>
      </div>
      <div className="flex-1 overflow-y-auto p-4 font-mono text-xs leading-relaxed edge-fade">
        {minecraftLogs.length === 0 ? (
          <p className="text-riv-text-muted italic">Нет сообщений</p>
        ) : (
          minecraftLogs.map((line, i) => (
            <div key={i} className="text-riv-text/80 hover:text-riv-text whitespace-pre-wrap break-all">
              {line}
            </div>
          ))
        )}
        <div ref={bottomRef} />
      </div>
    </div>
  );
}
