import type { CSSProperties } from 'react';
import { useLauncherStore, getServerGroup } from '../store';
import { api } from '../api';

const socialLinks = [
  {
    name: 'Telegram', href: 'https://t.me/rivcraftnews/',
    icon: <svg className="w-[18px] h-[18px]" viewBox="0 0 24 24" fill="currentColor"><path d="M22.987 2.047a1.626 1.626 0 0 0-1.64-.322L2.294 9.347a1.443 1.443 0 0 0-.145 2.656l4.703 2.398a.28.28 0 0 0 .28.008l5.018-3.07a.21.21 0 0 1 .272.304l-4.466 5.19a.58.58 0 0 0 .022.74l2.257 2.456a.82.82 0 0 0 1.263-.065l2.28-3.367 4.577 3.354a1.554 1.554 0 0 0 2.444-.867l3.148-14.85a1.624 1.624 0 0 0-.622-1.686z"/></svg>,
  },
  {
    name: 'YouTube', href: 'https://www.youtube.com/@rivcraftnews',
    icon: <svg className="w-[18px] h-[18px]" viewBox="0 0 24 24" fill="currentColor"><path d="M23.498 6.186a3.016 3.016 0 0 0-2.122-2.136C19.505 3.545 12 3.545 12 3.545s-7.505 0-9.377.505A3.017 3.017 0 0 0 .502 6.186C0 8.07 0 12 0 12s0 3.93.502 5.814a3.016 3.016 0 0 0 2.122 2.136c1.871.505 9.376.505 9.376.505s7.505 0 9.377-.505a3.015 3.015 0 0 0 2.122-2.136C24 15.93 24 12 24 12s0-3.93-.502-5.814zM9.545 15.568V8.432L15.818 12l-6.273 3.568z"/></svg>,
  },
  {
    name: 'Discord', href: 'https://discord.gg/vGj56DETSg',
    icon: <svg className="w-[18px] h-[18px]" viewBox="0 0 24 24" fill="currentColor"><path d="M20.317 4.3698a19.7913 19.7913 0 00-4.8851-1.5152.0741.0741 0 00-.0785.0371c-.211.3753-.4447.8648-.6083 1.2495-1.8447-.2762-3.68-.2762-5.4868 0-.1636-.3933-.4058-.8742-.6177-1.2495a.077.077 0 00-.0785-.037 19.7363 19.7363 0 00-4.8852 1.515.0699.0699 0 00-.0321.0277C.5334 9.0458-.319 13.5799.0992 18.0578a.0824.0824 0 00.0312.0561c2.0528 1.5076 4.0413 2.4228 5.9929 3.0294a.0777.0777 0 00.0842-.0276c.4616-.6304.8731-1.2952 1.226-1.9942a.076.076 0 00-.0416-.1057c-.6528-.2476-1.2743-.5495-1.8722-.8923a.077.077 0 01-.0076-.1277c.1258-.0943.2517-.1923.3718-.2914a.0743.0743 0 01.0776-.0105c3.9278 1.7933 8.18 1.7933 12.0614 0a.0739.0739 0 01.0785.0095c.1202.099.246.1981.3728.2924a.077.077 0 01-.0066.1276 12.2986 12.2986 0 01-1.873.8914.0766.0766 0 00-.0407.1067c.3604.698.7719 1.3628 1.225 1.9932a.076.076 0 00.0842.0286c1.961-.6067 3.9495-1.5219 6.0023-3.0294a.077.077 0 00.0313-.0552c.5004-5.177-.8382-9.6739-3.5485-13.6604a.061.061 0 00-.0312-.0286zM8.02 15.3312c-1.1825 0-2.1569-1.0857-2.1569-2.419 0-1.3332.9555-2.4189 2.157-2.4189 1.2108 0 2.1757 1.0952 2.1568 2.419 0 1.3332-.9555 2.4189-2.1569 2.4189zm7.9748 0c-1.1825 0-2.1569-1.0857-2.1569-2.419 0-1.3332.9554-2.4189 2.1569-2.4189 1.2108 0 2.1757 1.0952 2.1568 2.419 0 1.3332-.946 2.4189-2.1568 2.4189z"/></svg>,
  },
  {
    name: 'ВКонтакте', href: 'https://vk.ru/rivcraft',
    icon: <svg className="w-[18px] h-[18px]" viewBox="0 0 24 24" fill="currentColor"><path d="M15.07 2H8.93C3.33 2 2 3.33 2 8.93v6.14C2 20.67 3.33 22 8.93 22h6.14c5.6 0 6.93-1.33 6.93-6.93V8.93C22 3.33 20.67 2 15.07 2m3.08 14.27h-1.46c-.55 0-.72-.44-1.69-1.42-.85-.82-1.22-.93-1.42-.93-.29 0-.38.08-.38.5v1.3c0 .35-.11.57-1.04.57-1.53 0-3.23-.93-4.42-2.66-1.8-2.52-2.27-4.42-2.27-4.7 0-.2.08-.39.5-.39h1.46c.37 0 .51.17.65.57.72 2.08 1.94 3.9 2.44 3.9.19 0 .27-.09.27-.56V10.8c-.06-1-.58-1.08-.58-1.44 0-.17.14-.34.37-.34h2.29c.31 0 .43.17.43.54v2.92c0 .31.14.42.23.42.19 0 .35-.11.7-.46 1.08-1.21 1.85-3.08 1.85-3.08.1-.22.27-.31.57-.31h1.46c.43 0 .52.22.43.54-.18.83-1.9 3.25-1.9 3.25-.15.24-.21.35 0 .62.15.21.66.64 1 1.04.62.7 1.1 1.29 1.22 1.7.12.4-.08.62-.47.62"/></svg>,
  },
];

/**
 * Правый столбец с соцсетями и переключением фона.
 * Соцсети показываются только для «своих» сборок (группа riv):
 * у остальных групп нет соцсетей, а иконки переключения фона
 * не очень полезны.
 * z-10 — чтобы не перекрывал действия LaunchButton (у тех z-40/z-50).
 */
export default function SocialRail() {
  const selectedPack = useLauncherStore((s) => s.getSelectedPack());
  const bgMode = useLauncherStore((s) => s.bgMode);
  const setBgMode = useLauncherStore((s) => s.setBgMode);
  const config = useLauncherStore((s) => s.config);

  const videoUrl = selectedPack?.assets.background_video || config?.launcher_video || config?.site_video || null;
  const isRiv = selectedPack ? getServerGroup(selectedPack.id) === 'riv' : false;

  return (
    <div className="absolute right-4 top-1/2 -translate-y-1/2 z-10 flex flex-col items-center gap-2">
      {/* Переключение фона — баннер / видео */}
      {videoUrl && (
        <div className="plate rounded-full p-1 flex flex-col items-center gap-0.5 animate-slide-right">
          <button
            onClick={() => setBgMode('banner')}
            title="Фото"
            className={`w-8 h-8 rounded-full flex items-center justify-center transition-all duration-300 cursor-pointer active:scale-90 ${
              bgMode === 'banner'
                ? 'bg-riv-yellow text-riv-on-accent shadow-lg shadow-riv-yellow/20'
                : 'text-riv-text-muted hover:text-riv-text hover:bg-white/10'
            }`}
          >
            <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M2.25 15.75l5.159-5.159a2.25 2.25 0 013.182 0l5.159 5.159m-1.5-1.5l1.409-1.409a2.25 2.25 0 013.182 0l2.909 2.909M18 9h.008v.008H18V9zm-15 9.75A2.25 2.25 0 005.25 21h13.5a2.25 2.25 0 002.25-2.25V5.25A2.25 2.25 0 0018.75 3H5.25A2.25 2.25 0 003 5.25v13.5z" />
            </svg>
          </button>
          <button
            onClick={() => setBgMode('video')}
            title="Видео"
            className={`w-8 h-8 rounded-full flex items-center justify-center transition-all duration-300 cursor-pointer active:scale-90 ${
              bgMode === 'video'
                ? 'bg-riv-yellow text-riv-on-accent shadow-lg shadow-riv-yellow/20'
                : 'text-riv-text-muted hover:text-riv-text hover:bg-white/10'
            }`}
          >
            <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M5.25 5.653c0-.856.917-1.398 1.667-.986l11.54 6.348a1.125 1.125 0 010 1.971l-11.54 6.347a1.125 1.125 0 01-1.667-.985V5.653z" />
            </svg>
          </button>
        </div>
      )}

      {/* Соцсети для «своей» группы (riv) */}
      {isRiv && (
        <div className="plate rounded-full p-1.5 flex flex-col gap-1 animate-slide-right">
          {socialLinks.map((link, index) => (
            <button
              key={link.name}
              onClick={() => api.openExternal(link.href)}
              style={{ '--i': index } as CSSProperties}
              className="stagger-up w-9 h-9 rounded-full flex items-center justify-center text-riv-text-muted
                         hover:text-riv-accent-text hover:bg-white/10 active:scale-90
                         transition-all duration-200 cursor-pointer"
              title={link.name}
            >
              {link.icon}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}