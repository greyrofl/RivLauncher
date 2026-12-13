import type { ProgressStep } from '../types';

export function formatSpeed(bytesPerSec?: number): string | null {
  if (!bytesPerSec || bytesPerSec <= 0) return null;
  if (bytesPerSec >= 1024 * 1024) return `${(bytesPerSec / (1024 * 1024)).toFixed(1)} МБ/с`;
  if (bytesPerSec >= 1024) return `${(bytesPerSec / 1024).toFixed(0)} КБ/с`;
  return `${bytesPerSec} Б/с`;
}

export function formatEta(seconds?: number): string | null {
  if (seconds == null || !isFinite(seconds) || seconds < 0) return null;
  const s = Math.round(seconds);
  if (s < 60) return `${s} сек`;
  if (s < 3600) return `${Math.floor(s / 60)} мин ${s % 60} сек`;
  return `${Math.floor(s / 3600)} ч ${Math.floor((s % 3600) / 60)} мин`;
}

export function CircularProgress({
  percent,
  size = 24,
  strokeWidth = 3,
  indeterminate = false,
  className,
}: {
  percent?: number;
  size?: number;
  strokeWidth?: number;
  indeterminate?: boolean;
  className?: string;
}) {
  const r = (size - strokeWidth) / 2;
  const c = 2 * Math.PI * r;
  const pct = Math.max(0, Math.min(100, percent ?? 0));
  const offset = c - (pct / 100) * c;
  return (
    <svg
      width={size}
      height={size}
      viewBox={`0 0 ${size} ${size}`}
      className={`${indeterminate ? 'animate-spin' : ''} ${className ?? ''}`}
    >
      <circle
        cx={size / 2}
        cy={size / 2}
        r={r}
        stroke="currentColor"
        strokeWidth={strokeWidth}
        fill="none"
        className="opacity-20"
      />
      <circle
        cx={size / 2}
        cy={size / 2}
        r={r}
        stroke="currentColor"
        strokeWidth={strokeWidth}
        fill="none"
        strokeLinecap="round"
        strokeDasharray={c}
        strokeDashoffset={indeterminate ? c * 0.75 : offset}
        className={indeterminate ? 'opacity-80' : 'transition-all duration-300'}
        transform={`rotate(-90 ${size / 2} ${size / 2})`}
      />
    </svg>
  );
}

function StepIcon({ status }: { status: ProgressStep['status'] }) {
  if (status === 'done') {
    return (
      <span className="w-4 h-4 rounded-full bg-green-500/20 border border-green-500/40 flex items-center justify-center flex-shrink-0">
        <svg className="w-2.5 h-2.5 text-green-400" fill="none" viewBox="0 0 24 24" stroke="currentColor">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={3} d="M5 13l4 4L19 7" />
        </svg>
      </span>
    );
  }
  if (status === 'active') {
    return (
      <span className="w-4 h-4 rounded-full bg-riv-yellow/20 border border-riv-yellow/40 flex items-center justify-center flex-shrink-0">
        <svg className="w-2.5 h-2.5 text-riv-accent-text animate-spin" fill="none" viewBox="0 0 24 24">
          <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
          <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
        </svg>
      </span>
    );
  }
  return (
    <span className="w-4 h-4 rounded-full bg-riv-surface-light border border-riv-border flex items-center justify-center flex-shrink-0">
      <span className="w-1 h-1 rounded-full bg-riv-text-muted/60" />
    </span>
  );
}

export function ProgressHoverCard({
  percent,
  indeterminate = false,
  speed,
  eta,
  steps,
  message,
}: {
  percent?: number;
  indeterminate?: boolean;
  speed?: number;
  eta?: number;
  steps?: ProgressStep[];
  message?: string;
}) {
  const speedStr = formatSpeed(speed);
  const etaStr = formatEta(eta);
  const pct = percent ?? 0;

  return (
    <div className="rounded-2xl bg-[#14141d]/95 backdrop-blur-md border border-riv-border p-4 shadow-2xl shadow-black/50">
      <div className="flex items-center justify-between mb-3">
        <div className="min-w-0">
          <div className="text-xs text-riv-text-muted truncate">
            {message || 'Загрузка...'}
          </div>
          <div className="flex items-baseline gap-1.5 mt-1">
            <span className="text-2xl font-black text-riv-text tabular-nums leading-none">
              {indeterminate ? '—' : `${pct}%`}
            </span>
            {(speedStr || etaStr) && (
              <span className="text-[11px] text-riv-text-muted tabular-nums">
                {[speedStr, etaStr ? `осталось ${etaStr}` : null].filter(Boolean).join(' · ')}
              </span>
            )}
          </div>
        </div>
        <CircularProgress percent={pct} indeterminate={indeterminate} size={44} strokeWidth={4} />
      </div>

      {steps && steps.length > 0 && (
        <ul className="space-y-2">
          {steps.map((step, i) => (
            <li key={i} className="flex items-center gap-2.5">
              <StepIcon status={step.status} />
              <span
                className={`flex-1 text-xs truncate ${
                  step.status === 'done'
                    ? 'text-riv-text-muted'
                    : step.status === 'active'
                    ? 'text-riv-text font-semibold'
                    : 'text-riv-text-muted/70'
                }`}
              >
                {step.name}
              </span>
              {step.status === 'active' && step.percent != null && (
                <span className="text-[11px] text-riv-accent-text tabular-nums flex-shrink-0">
                  {step.percent}%
                </span>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
