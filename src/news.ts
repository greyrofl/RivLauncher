import { safeWebUrl } from './links';
import type { NewsItem } from './types';

export function normalizeNews(value: unknown): NewsItem[] {
  if (!Array.isArray(value)) return [];
  const text = (value: unknown) => typeof value === 'string' ? value.trim() || undefined : undefined;

  const news: NewsItem[] = [];
  for (const entry of value) {
    if (!entry || typeof entry !== 'object') continue;
    const title = text(entry.title);
    if (!title) continue;
    news.push({ title, url: safeWebUrl(entry.url), description: text(entry.description),
      date: text(entry.date), html: text(entry.html), body: text(entry.body) });
  }
  return news;
}

export type NewsBlock =
  | { kind: 'heading'; level: number; text: string }
  | { kind: 'paragraph'; lines: string[] }
  | { kind: 'list'; items: string[] };

/** Небольшой набор разметки, без вставки HTML. */
export function parseNewsBlocks(body: string): NewsBlock[] {
  const blocks: NewsBlock[] = [];
  let current: NewsBlock | undefined;

  for (const line of body.split(/\r\n?|\n/)) {
    if (!line.trim()) {
      current = undefined;
      continue;
    }
    const heading = /^(#{1,3})\s+(.+)$/.exec(line);
    const bullet = /^-\s+(.+)$/.exec(line);

    if (heading) {
      blocks.push({ kind: 'heading', level: heading[1].length, text: heading[2] });
      current = undefined;
    } else if (bullet) {
      if (current?.kind !== 'list') {
        current = { kind: 'list', items: [] };
        blocks.push(current);
      }
      current.items.push(bullet[1]);
    } else {
      if (current?.kind !== 'paragraph') {
        current = { kind: 'paragraph', lines: [] };
        blocks.push(current);
      }
      current.lines.push(line);
    }
  }
  return blocks;
}

const ALLOWED_NEWS_TAGS = new Set([
  'p', 'br', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'strong', 'b', 'em', 'i',
  's', 'strike', 'u', 'code', 'pre', 'ul', 'ol', 'li', 'blockquote', 'a',
  'span', 'div', 'hr',
]);

/** Оставляем только безопасную разметку новости с сайта. */
export function sanitizeNewsHtml(html: string): string {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const clean = (parent: Element) => {
    for (const child of Array.from(parent.children)) {
      if (!ALLOWED_NEWS_TAGS.has(child.tagName.toLowerCase())) {
        child.replaceWith(...Array.from(child.childNodes));
        continue;
      }
      for (const attr of Array.from(child.attributes)) {
        const name = attr.name.toLowerCase();
        if (!['class', 'href', 'title', 'role', 'tabindex'].includes(name)) {
          child.removeAttribute(attr.name);
          continue;
        }
        if (name === 'class' && !/^[a-z0-9\s._\-:[\]/]+$/i.test(attr.value)) {
          child.removeAttribute(attr.name);
        }
        if (name === 'href' && !/^https?:\/\//i.test(attr.value)) {
          child.removeAttribute(attr.name);
        }
      }
      if (child.tagName.toLowerCase() === 'a' && child.hasAttribute('href')) {
        child.setAttribute('target', '_blank');
        child.setAttribute('rel', 'noopener noreferrer');
      }
      clean(child);
    }
  };
  clean(doc.body);
  return doc.body.innerHTML;
}

export type NewsInline =
  | { kind: 'text' | 'bold' | 'italic' | 'small' | 'spoiler' | 'strike' | 'code'; text: string }
  | { kind: 'link'; text: string; url: string };

const INLINE = /`(?<code>[^`]+)`|\*\*(?<bold>[^*]+)\*\*|\*(?<italic>[^*]+)\*|~~(?<strike>[^~]+)~~|\|\|(?<spoiler>[^|]+)\|\||\[small\](?<small>[^\[]+)\[\/small\]|\[(?<label>[^\[\]]+)\]\((?<url>[^\s()\[\]<>]+)\)/g;

export function parseNewsInline(line: string): NewsInline[] {
  const parts: NewsInline[] = [];
  let end = 0;
  for (const match of line.matchAll(INLINE)) {
    const start = match.index!;
    if (start > end) parts.push({ kind: 'text', text: line.slice(end, start) });

    const groups = match.groups!;
    const url = safeWebUrl(groups.url);
    const kind = (['code', 'bold', 'italic', 'strike', 'spoiler', 'small'] as const)
      .find((kind) => groups[kind] !== undefined);
    if (url) parts.push({ kind: 'link', text: groups.label, url });
    else if (kind) parts.push({ kind, text: groups[kind] });
    else parts.push({ kind: 'text', text: match[0] });

    end = start + match[0].length;
  }
  if (end < line.length) parts.push({ kind: 'text', text: line.slice(end) });
  return parts;
}
