/**
 * Премиальный тумблер в стиле iOS: ручка едет с пружинкой,
 * включённое состояние — акцентный цвет.
 */
export default function Toggle({
  checked,
  onChange,
  label,
  disabled = false,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  label?: string;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={`relative w-11 h-6 rounded-full flex-shrink-0 cursor-pointer
                  transition-colors duration-200 active:scale-95
                  disabled:opacity-50 disabled:cursor-not-allowed
                  ${checked ? 'bg-riv-accent' : 'bg-riv-surface-light border border-riv-border'}`}
    >
      <span
        className={`absolute top-1 left-1 w-4 h-4 rounded-full
                    ${checked ? 'bg-riv-on-accent shadow' : 'bg-riv-text-muted/70'}
                    transition-transform duration-200`}
        style={{
          transform: checked ? 'translateX(20px)' : 'translateX(0)',
          transitionTimingFunction: 'var(--ease-out-back)',
        }}
      />
    </button>
  );
}
