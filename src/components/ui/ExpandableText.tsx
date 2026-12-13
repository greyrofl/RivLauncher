import { useEffect, useRef, useState } from 'react';
import type { CSSProperties } from 'react';

interface Props {
  text: string;
  /** Сколько строк видно в свёрнутом виде. */
  lines?: number;
  /** Классы самого текста. */
  className?: string;
  /** Классы кнопки «Развернуть/Свернуть». */
  buttonClassName?: string;
  /** Сообщать наружу о разворачивании: например, чтобы вырос контейнер. */
  onToggle?: (expanded: boolean) => void;
}

/**
 * Описание с кнопкой «Развернуть». В свёрнутом виде текст обрезается по числу
 * строк (webkit-line-clamp), кнопка появляется только если текст не поместился
 * целиком — у коротких описаний лишней ссылки не будет.
 */
export default function ExpandableText({
  text,
  lines = 3,
  className = '',
  buttonClassName = 'mt-1 text-xs font-semibold text-riv-accent-text hover:underline cursor-pointer',
  onToggle,
}: Props) {
  const [expanded, setExpanded] = useState(false);
  const [clamped, setClamped] = useState(false);
  const ref = useRef<HTMLParagraphElement>(null);

  // Другой текст (другая сборка) — снова свёрнуто
  useEffect(() => {
    setExpanded(false);
    onToggle?.(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [text]);

  // Кнопка нужна, только если в свёрнутом виде текст не помещается.
  // В развёрнутом состоянии флаг не трогаем — иначе кнопка исчезнет.
  useEffect(() => {
    const el = ref.current;
    if (!el || expanded) return;
    setClamped(el.scrollHeight > el.clientHeight + 1);
  }, [text, lines, expanded]);

  const toggle = () => {
    const next = !expanded;
    setExpanded(next);
    onToggle?.(next);
  };

  const clampStyle: CSSProperties | undefined = expanded
    ? undefined
    : ({
        display: '-webkit-box',
        WebkitBoxOrient: 'vertical',
        WebkitLineClamp: lines,
        overflow: 'hidden',
      } as CSSProperties);

  return (
    <div>
      <p ref={ref} className={className} style={clampStyle}>
        {text}
      </p>
      {clamped && (
        <button type="button" onClick={toggle} className={buttonClassName}>
          {expanded ? 'Свернуть' : 'Развернуть'}
        </button>
      )}
    </div>
  );
}
