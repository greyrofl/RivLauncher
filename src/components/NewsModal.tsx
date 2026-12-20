import { Fragment, useEffect, useId, useRef, useState } from 'react';
import type { RefObject } from 'react';
import { createPortal } from 'react-dom';
import { api } from '../api';
import { parseNewsBlocks, parseNewsInline, sanitizeNewsHtml } from '../news';
import type { NewsItem } from '../types';
import Modal from './ui/Modal';

function Spoiler({ text }: { text: string }) {
  const [revealed, setRevealed] = useState(false);
  const id = useId();

  return (
    <>
      <button
        type="button"
        aria-expanded={revealed}
        aria-controls={id}
        onClick={() => setRevealed(!revealed)}
        className="px-1.5 rounded bg-riv-surface-light border border-riv-border text-xs font-semibold
                   text-riv-text-muted hover:text-riv-text transition-colors cursor-pointer"
      >
        {revealed ? 'Скрыть спойлер' : 'Показать спойлер'}
      </button>
      <span id={id} hidden={!revealed}> {text}</span>
    </>
  );
}

function NewsText({ line, openLink }: { line: string; openLink: (url: string) => void }) {
  return parseNewsInline(line).map((part, index) => {
    switch (part.kind) {
      case 'bold': return <strong key={index}>{part.text}</strong>;
      case 'italic': return <em key={index}>{part.text}</em>;
      case 'small': return <small key={index} className="text-xs">{part.text}</small>;
      case 'strike': return <s key={index}>{part.text}</s>;
      case 'code': return <code key={index} className="bg-riv-surface-light rounded px-1">{part.text}</code>;
      case 'spoiler': return <Spoiler key={index} text={part.text} />;
      case 'link': return (
        <button
          key={index}
          type="button"
          onClick={() => openLink(part.url)}
          className="inline text-left text-riv-accent-text underline underline-offset-2 cursor-pointer"
        >
          {part.text}
        </button>
      );
      default: return part.text;
    }
  });
}

function NewsBody({
  item,
  openLink,
  articleRef,
}: {
  item: NewsItem;
  openLink: (url: string) => void;
  articleRef: RefObject<HTMLElement | null>;
}) {
  if (item.html) {
    return (
      <div
        ref={articleRef as RefObject<HTMLDivElement>}
        className="news-content"
        dangerouslySetInnerHTML={{ __html: sanitizeNewsHtml(item.html) }}
      />
    );
  }
  if (!item.body) {
    return <p className="whitespace-pre-wrap">{item.description || 'Текст новости пока не добавлен.'}</p>;
  }

  const headings = ['h3', 'h4', 'h5'] as const;
  const headingSizes = ['text-xl', 'text-lg', 'text-base'];

  return parseNewsBlocks(item.body).map((block, index) => {
    if (block.kind === 'heading') {
      const Heading = headings[block.level - 1];
      return (
        <Heading key={index} className={`font-bold ${headingSizes[block.level - 1]}`}>
          <NewsText line={block.text} openLink={openLink} />
        </Heading>
      );
    }

    if (block.kind === 'list') {
      return (
        <ul key={index} className="list-disc pl-5 space-y-1">
          {block.items.map((line, i) => <li key={i}><NewsText line={line} openLink={openLink} /></li>)}
        </ul>
      );
    }

    return (
      <p key={index}>
        {block.lines.map((line, i) => (
          <Fragment key={i}>
            {i > 0 && <br />}
            <NewsText line={line} openLink={openLink} />
          </Fragment>
        ))}
      </p>
    );
  });
}

function NewsArticle({ item, onClose }: { item: NewsItem; onClose: () => void }) {
  const titleId = useId();
  const closeRef = useRef<HTMLButtonElement>(null);
  const articleRef = useRef<HTMLDivElement>(null);
  const [linkError, setLinkError] = useState(false);

  const openLink = (url: string) => {
    setLinkError(false);
    void api.openExternal(url).catch(() => setLinkError(true));
  };

  useEffect(() => {
    const previousFocus = document.activeElement;
    closeRef.current?.focus();
    return () => {
      if (previousFocus instanceof HTMLElement && previousFocus.isConnected) previousFocus.focus();
    };
  }, []);

  useEffect(() => {
    const root = articleRef.current;
    if (!root) return;
    const onClick = (event: MouseEvent) => {
      const target = event.target as HTMLElement;
      const spoiler = target.closest<HTMLElement>('.news-spoiler');
      if (spoiler) {
        event.preventDefault();
        spoiler.toggleAttribute('data-revealed');
        return;
      }
      const link = target.closest<HTMLAnchorElement>('a[href^="http"]');
      if (link) {
        event.preventDefault();
        openLink(link.href);
      }
    };
    root.addEventListener('click', onClick);
    return () => root.removeEventListener('click', onClick);
  }, [item.html]);

  return (
    <section
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      className="flex max-h-[84vh] flex-col"
      onKeyDown={(event) => {
        if (event.key !== 'Tab') return;
        const stops = event.currentTarget.querySelectorAll<HTMLElement>('button, [tabindex="0"]');
        const first = stops[0];
        const last = stops[stops.length - 1];
        if (event.shiftKey ? event.target === first : event.target === last) {
          event.preventDefault();
          (event.shiftKey ? last : first)?.focus();
        }
      }}
    >
      <header className="flex items-start justify-between gap-4 px-6 py-5 border-b border-riv-border">
        <div className="min-w-0">
          {item.date && <p className="mb-1 text-xs text-riv-accent-text">{item.date}</p>}
          <h2 id={titleId} className="text-xl font-bold text-riv-text break-words">{item.title}</h2>
        </div>
        <button
          ref={closeRef}
          type="button"
          onClick={onClose}
          title="Закрыть"
          aria-label="Закрыть новость"
          className="w-8 h-8 rounded-lg flex items-center justify-center shrink-0 cursor-pointer
                     text-riv-text-muted hover:text-riv-text hover:bg-riv-surface-light transition-colors"
        >
          <svg aria-hidden="true" className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
            <path strokeLinecap="round" d="M6 18L18 6M6 6l12 12" />
          </svg>
        </button>
      </header>
      <article tabIndex={0} className="min-h-0 overflow-y-auto px-6 py-5 space-y-3 text-sm leading-relaxed text-riv-text break-words select-text">
        <NewsBody item={item} openLink={openLink} articleRef={articleRef} />
      </article>
      {(item.url || linkError) && (
        <footer className="flex flex-wrap items-center justify-end gap-3 px-6 py-3 border-t border-riv-border">
          {linkError && <p role="status" className="mr-auto text-xs text-red-400">Не удалось открыть ссылку.</p>}
          {item.url && (
            <button
              type="button"
              onClick={() => openLink(item.url!)}
              className="px-3 py-2 rounded-lg bg-riv-accent/15 text-riv-accent-text text-xs font-semibold
                         hover:bg-riv-accent/25 transition-colors cursor-pointer"
            >
              Открыть источник ↗
            </button>
          )}
        </footer>
      )}
    </section>
  );
}

export default function NewsModal({ item, open, onClose }: { item: NewsItem; open: boolean; onClose: () => void }) {
  // Иначе transform/overflow у виджета ограничат оверлей областью карточки сборки.
  return createPortal(
    <Modal open={open} onClose={onClose} cardClassName="w-full max-w-2xl mx-4 rounded-2xl glass border border-riv-border">
      <NewsArticle item={item} onClose={onClose} />
    </Modal>,
    document.body,
  );
}
