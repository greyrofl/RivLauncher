import { api } from '../api';

export default function SocialBar() {
  const links = [
    { name: 'Discord', icon: 'D', href: 'https://discord.gg/rivlauncher' },
    { name: 'Telegram', icon: 'T', href: 'https://t.me/riv_launcher' },
    { name: 'VK', icon: 'V', href: 'https://vk.com/rivlauncher' },
    { name: 'Web', icon: 'W', href: 'https://rivlauncher.example.com' },
  ];

  return (
    <div className="w-14 flex flex-col items-center justify-center gap-4 border-l border-riv-border flex-shrink-0">
      {links.map((link) => (
        <button
          key={link.name}
          onClick={() => api.openExternal(link.href)}
          className="w-9 h-9 rounded-xl bg-riv-surface-light hover:bg-riv-surface transition-all flex items-center justify-center text-riv-text-muted hover:text-riv-text text-xs font-bold border border-riv-border hover:border-riv-text-muted cursor-pointer"
          title={link.name}
        >
          {link.icon}
        </button>
      ))}
    </div>
  );
}
