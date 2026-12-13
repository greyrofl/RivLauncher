import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { useLauncherStore, getServerGroup } from '../store';
import { api } from '../api';
import { normalizeNews } from '../news';
import type { NewsItem } from '../types';
import ExpandableText from './ui/ExpandableText';
import NewsModal from './NewsModal';

/** Иконки соцсетей партнёров (порядок как в socials_<группа>). */
const partnerSocialIcons: Record<string, ReactNode> = {
  YouTube: (
    <svg className="w-[18px] h-[18px]" viewBox="0 0 24 24" fill="currentColor"><path d="M23.498 6.186a3.016 3.016 0 0 0-2.122-2.136C19.505 3.545 12 3.545 12 3.545s-7.505 0-9.377.505A3.017 3.017 0 0 0 .502 6.186C0 8.07 0 12 0 12s0 3.93.502 5.814a3.016 3.016 0 0 0 2.122 2.136c1.871.505 9.376.505 9.376.505s7.505 0 9.377-.505a3.015 3.015 0 0 0 2.122-2.136C24 15.93 24 12 24 12s0-3.93-.502-5.814zM9.545 15.568V8.432L15.818 12l-6.273 3.568z"/></svg>
  ),
  Discord: (
    <svg className="w-[18px] h-[18px]" viewBox="0 0 24 24" fill="currentColor"><path d="M20.317 4.3698a19.7913 19.7913 0 00-4.8851-1.5152.0741.0741 0 00-.0785.0371c-.211.3753-.4447.8648-.6083 1.2495-1.8447-.2762-3.68-.2762-5.4868 0-.1636-.3933-.4058-.8742-.6177-1.2495a.077.077 0 00-.0785-.037 19.7363 19.7363 0 00-4.8852 1.515.0699.0699 0 00-.0321.0277C.5334 9.0458-.319 13.5799.0992 18.0578a.0824.0824 0 00.0312.0561c2.0528 1.5076 4.0413 2.4228 5.9929 3.0294a.0777.0777 0 00.0842-.0276c.4616-.6304.8731-1.2952 1.226-1.9942a.076.076 0 00-.0416-.1057c-.6528-.2476-1.2743-.5495-1.8722-.8923a.077.077 0 01-.0076-.1277c.1258-.0943.2517-.1923.3718-.2914a.0743.0743 0 01.0776-.0105c3.9278 1.7933 8.18 1.7933 12.0614 0a.0739.0739 0 01.0785.0095c.1202.099.246.1981.3728.2924a.077.077 0 01-.0066.1276 12.2986 12.2986 0 01-1.873.8914.0766.0766 0 00-.0407.1067c.3604.698.7719 1.3628 1.225 1.9932a.076.076 0 00.0842.0286c1.961-.6067 3.9495-1.5219 6.0023-3.0294a.077.077 0 00.0313-.0552c.5004-5.177-.8382-9.6739-3.5485-13.6604a.061.061 0 00-.0312-.0286zM8.02 15.3312c-1.1825 0-2.1569-1.0857-2.1569-2.419 0-1.3332.9555-2.4189 2.157-2.4189 1.2108 0 2.1757 1.0952 2.1568 2.419 0 1.3332-.9555 2.4189-2.1569 2.4189zm7.9748 0c-1.1825 0-2.1569-1.0857-2.1569-2.419 0-1.3332.9554-2.4189 2.1569-2.4189 1.2108 0 2.1757 1.0952 2.1568 2.419 0 1.3332-.946 2.4189-2.1568 2.4189z"/></svg>
  ),
  Telegram: (
    <svg className="w-[18px] h-[18px]" viewBox="0 0 24 24" fill="currentColor"><path d="M22.987 2.047a1.626 1.626 0 0 0-1.64-.322L2.294 9.347a1.443 1.443 0 0 0-.145 2.656l4.703 2.398a.28.28 0 0 0 .28.008l5.018-3.07a.21.21 0 0 1 .272.304l-4.466 5.19a.58.58 0 0 0 .022.74l2.257 2.456a.82.82 0 0 0 1.263-.065l2.28-3.367 4.577 3.354a1.554 1.554 0 0 0 2.444-.867l3.148-14.85a1.624 1.624 0 0 0-.622-1.686z"/></svg>
  ),
  VK: (
    <svg className="w-[18px] h-[18px]" viewBox="0 0 24 24" fill="currentColor"><path d="M15.07 2H8.93C3.33 2 2 3.33 2 8.93v6.14C2 20.67 3.33 22 8.93 22h6.14c5.6 0 6.93-1.33 6.93-6.93V8.93C22 3.33 20.67 2 15.07 2m3.08 14.27h-1.46c-.55 0-.72-.44-1.69-1.42-.85-.82-1.22-.93-1.42-.93-.29 0-.38.08-.38.5v1.3c0 .35-.11.57-1.04.57-1.53 0-3.23-.93-4.42-2.66-1.8-2.52-2.27-4.42-2.27-4.7 0-.2.08-.39.5-.39h1.46c.37 0 .51.17.65.57.72 2.08 1.94 3.9 2.44 3.9.19 0 .27-.09.27-.56V10.8c-.06-1-.58-1.08-.58-1.44 0-.17.14-.34.37-.34h2.29c.31 0 .43.17.43.54v2.92c0 .31.14.42.23.42.19 0 .35-.11.7-.46 1.08-1.21 1.85-3.08 1.85-3.08.1-.22.27-.31.57-.31h1.46c.43 0 .52.22.43.54-.18.83-1.9 3.25-1.9 3.25-.15.24-.21.35 0 .62.15.21.66.64 1 1.04.62.7 1.1 1.29 1.22 1.7.12.4-.08.62-.47.62"/></svg>
  ),
  Сайт: (
    <svg className="w-[18px] h-[18px]" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M21 12a9 9 0 01-9 9m9-9a9 9 0 00-9-9m9 9H3m9 9a9 9 0 01-9-9m9 9c1.657 0 3-4.03 3-9s-1.343-9-3-9m0 18c-1.657 0-3-4.03-3-9s1.343-9 3-9m-9 9a9 9 0 019-9" /></svg>
  ),
};

/**
 * Разбирает значение socials_<группа>: `"ссылка", "ссылка", none, "ссылка", "ссылка"`.
 * Порядок фиксирован (yt, ds, tg, vk, сайт), позиция определяет плитку,
 * none без кавычек — плитка скрыта.
 */
function parsePartnerSocials(raw: string): Array<{ name: string; url: string }> {
  const order = ['YouTube', 'Discord', 'Telegram', 'VK', 'Сайт'];
  const result: Array<{ name: string; url: string }> = [];
  raw.split(',').forEach((part, i) => {
    const t = part.trim();
    if (i >= order.length || !t || t === 'none') return;
    const url = t.replace(/^"|"$/g, '');
    if (url) result.push({ name: order[i], url });
  });
  return result;
}

type TabId = 'description' | 'news' | 'wiki' | 'socials';

export default function WikiWidget() {
  const config = useLauncherStore((s) => s.config);
  const selectedPack = useLauncherStore((s) => s.getSelectedPack());
  const sections = config?.features?.wiki === true && Array.isArray(config.wiki) ? config.wiki : [];
  const rawNews = config?.news;
  const news = useMemo(() => normalizeNews(rawNews), [rawNews]);
  const [tab, setTab] = useState<TabId>('description');
  const [reading, setReading] = useState<{ item: NewsItem; open: boolean } | null>(null);
  // Развёрнутое описание: виджет растёт, чтобы текст читался без прокрутки в «окошке»
  const [descOpen, setDescOpen] = useState(false);

  // Наши серверы — префикс riv в id сборки: им показываем Новости/Вики.
  // Партнёрам вместо них — вкладка «Соцсети» из socials_<группа>.
  const group = selectedPack ? getServerGroup(selectedPack.id).toLowerCase() : '';
  const isOurs = group === 'riv';
  const socialsRaw = !isOurs && group ? config?.[`socials_${group}`] : undefined;
  const socials = socialsRaw ? parsePartnerSocials(socialsRaw) : [];

  const description = selectedPack?.description || '';
  const tabs: Array<{ id: TabId; label: string }> = [{ id: 'description', label: 'Описание' }];
  if (isOurs) {
    tabs.push({ id: 'news', label: 'Новости' });
    if (sections.length > 0) tabs.push({ id: 'wiki', label: 'Вики' });
  } else if (socials.length > 0) {
    tabs.push({ id: 'socials', label: 'Соцсети' });
  }
  const activeTab = tabs.some((t) => t.id === tab) ? tab : 'description';
  const items: NewsItem[] = activeTab === 'news' ? news : sections;

  /*
   * Скользящая «пилюля» активной вкладки: измеряем кнопку и двигаем
   * индикатор трансформом (не left/width) — плавно и без reflow.
   */
  const tabRefs = useRef(new Map<TabId, HTMLButtonElement | null>());
  const [pill, setPill] = useState({ x: 0, w: 0, ready: false });

  useLayoutEffect(() => {
    const measure = () => {
      const el = tabRefs.current.get(activeTab);
      if (el) setPill({ x: el.offsetLeft, w: el.offsetWidth, ready: true });
    };
    measure();
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, [activeTab, tabs.length]);

  return (
    <div
      className="glass rounded-2xl overflow-hidden flex flex-col transition-[height] duration-300 ease-out"
      style={{ height: descOpen && activeTab === 'description' ? 460 : 280 }}
    >
      <div className="px-4 pt-3 pb-2 border-b border-white/5 flex-shrink-0">
        <div className="relative flex items-center gap-1">
          {/* Скользящий индикатор активной вкладки */}
          {pill.ready && (
            <div
              className="absolute top-0 h-[30px] rounded-lg bg-riv-accent/15 border border-riv-accent/30
                         transition-transform duration-300 ease-out pointer-events-none"
              style={{ width: pill.w, transform: `translateX(${pill.x}px)` }}
            />
          )}
          {tabs.map((t) => (
            <button
              key={t.id}
              ref={(el) => {
                tabRefs.current.set(t.id, el);
              }}
              onClick={() => setTab(t.id)}
              className={`relative z-10 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors duration-200 cursor-pointer ${
                activeTab === t.id ? 'text-riv-accent-text' : 'text-riv-text-muted hover:text-riv-text'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>
      {/* Контент сменяется с мягким фейдом при переключении вкладки */}
      <div key={activeTab} className="p-3 space-y-1 overflow-y-auto flex-1 scrollbar-hidden animate-content-in">
        {activeTab === 'description' ? (
          description ? (
            <div className="px-3 py-2">
              <ExpandableText
                text={description}
                lines={7}
                onToggle={setDescOpen}
                className="text-riv-text-muted text-sm leading-relaxed break-words"
              />
            </div>
          ) : (
            <p className="text-riv-text-muted/50 text-sm px-3 py-2 italic">
              Описание сборки отсутствует
            </p>
          )
        ) : activeTab === 'socials' ? (
          /* Вкладка соцсетей партнёра — плитки в том же стиле, что пункты вики/новостей */
          socials.map((s) => (
            <button
              key={s.name}
              onClick={() => api.openExternal(s.url)}
              className="w-full flex items-center gap-3 px-3 py-2.5 rounded-xl hover:bg-white/5 transition-colors text-left cursor-pointer group"
            >
              <span className="w-9 h-9 rounded-xl bg-riv-accent/10 border border-riv-accent/20 flex items-center justify-center text-riv-accent-text flex-shrink-0 group-hover:bg-riv-accent/20 transition-colors">
                {partnerSocialIcons[s.name]}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-medium text-riv-text group-hover:text-white transition-colors truncate">
                  {s.name}
                </span>
              </span>
              <span className="text-riv-text-muted group-hover:translate-x-0.5 group-hover:text-riv-accent-text transition-all flex-shrink-0">
                →
              </span>
            </button>
          ))
        ) : activeTab === 'news' && items.length === 0 ? (
          <p className="text-riv-text-muted text-sm px-3 py-2">Новостей пока нет</p>
        ) : (
          items.map((item, index) => (
            <button
              key={index}
              type="button"
              aria-haspopup={activeTab === 'news' ? 'dialog' : undefined}
              onClick={() => {
                if (activeTab === 'news') setReading({ item, open: true });
                else if (item.url) void api.openExternal(item.url);
              }}
              className="w-full flex items-center gap-3 px-3 py-2.5 rounded-xl hover:bg-white/5 transition-colors text-left cursor-pointer group"
            >
              <span className="w-9 h-9 rounded-xl bg-riv-accent/10 border border-riv-accent/20 flex items-center justify-center text-riv-accent-text flex-shrink-0 group-hover:bg-riv-accent/20 transition-colors">
                {activeTab === 'news' ? (
                  <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
                  </svg>
                ) : (
                  <svg className="w-4 h-4" fill="currentColor" viewBox="0 0 24 24">
                    <path d="M12 6.18c-1.94-1.05-4.41-1.55-7-1.55-1.13 0-2.24.1-3.3.3-1.2.22-2.05 1.28-2.05 2.51v10.44c0 .83.68 1.51 1.51 1.51.16 0 .32-.03.48-.08 1.07-.32 2.87-.6 4.86-.6s3.79.28 4.86.6c.16.05.32.08.48.08.83 0 1.51-.68 1.51-1.51V7.44c0-1.23-.85-2.29-2.05-2.51-1.06-.2-2.17-.3-3.3-.3zm-6 12.31c-1.2.3-2.3.55-3 .72V7.6c.9-.17 1.97-.31 3-.31 1.44 0 2.87.33 4 1v9.19c-1.17-.66-2.55-.99-4-.99zm16-13.95a9.7 9.7 0 0 0-3.3-.3c-2.59 0-5.06.5-7 1.55v9.19c1.13-.67 2.56-1 4-1 1.03 0 2.1.14 3 .31v9.61c-.7-.17-1.8-.42-3-.72-.92-.23-1.87-.28-2.82-.23v2.02c.94.03 1.91.08 2.82.23 1.09.28 2.24.43 3.3.43.83 0 1.51-.68 1.51-1.51V7.44c0-1.23-.85-2.29-2.05-2.51z" />
                  </svg>
                )}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-medium text-riv-text group-hover:text-white transition-colors truncate">
                  {item.title}
                </span>
                {item.description && (
                  <span className="block text-xs text-riv-text-muted truncate">
                    {item.description}
                  </span>
                )}
                {item.date && (
                  <span className="block text-[10px] text-riv-accent-text/70 uppercase tracking-wider">
                    {item.date}
                  </span>
                )}
              </span>
              <span className="text-riv-text-muted group-hover:translate-x-0.5 group-hover:text-riv-accent-text transition-all flex-shrink-0">
                →
              </span>
            </button>
          ))
        )}
      </div>
      {reading && <NewsModal item={reading.item} open={reading.open} onClose={() => setReading({ ...reading, open: false })} />}
    </div>
  );
}
