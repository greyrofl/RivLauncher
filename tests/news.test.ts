import { expect, test } from 'bun:test';
import { getProfileEditUrl } from '../src/links';
import { normalizeNews, parseNewsBlocks, parseNewsInline } from '../src/news';

test('accepts legacy previews and complete posts without a source link', () => {
  const news = normalizeNews([
    null,
    { title: '  Старый пост ', description: 'Превью', url: 'https://t.me/rivcraftnews/1' },
    { title: ' Новый пост ', description: ' ', date: '11.12.2026', body: ' # Заголовок\n\nТекст ' },
    { title: 'Недопустимый источник', url: 'file:///a.exe', body: 'Текст' },
    { title: ' ' },
  ]);

  expect(news).toHaveLength(3);
  expect(news[0]).toMatchObject({ title: 'Старый пост', description: 'Превью', url: 'https://t.me/rivcraftnews/1' });
  expect(news[1]).toMatchObject({ title: 'Новый пост', date: '11.12.2026', body: '# Заголовок\n\nТекст' });
  expect(news[1].url).toBeUndefined();
  expect(news[2].url).toBeUndefined();
  expect(normalizeNews([{ title: 'Сайт', html: '<p><strong>Текст</strong></p>' }])[0].html)
    .toBe('<p><strong>Текст</strong></p>');
  expect(normalizeNews(null)).toEqual([]);
});

test('formats headings, paragraphs, and lists with Windows and Unix line endings', () => {
  expect(parseNewsBlocks('# Большой\r\nТекст\r\nЕщё строка\r\n\r\nАбзац\n- Один\n- Два\n### Меньше')).toEqual([
    { kind: 'heading', level: 1, text: 'Большой' },
    { kind: 'paragraph', lines: ['Текст', 'Ещё строка'] },
    { kind: 'paragraph', lines: ['Абзац'] },
    { kind: 'list', items: ['Один', 'Два'] },
    { kind: 'heading', level: 3, text: 'Меньше' },
  ]);
});

test('recognizes inline styles and spoilers, but leaves HTML and non-web links as text', () => {
  expect(parseNewsInline('**Жирный** *Курсив* [small]Мелкий[/small] ||Секрет|| ~~Старое~~ `код`')
    .filter((part) => part.kind !== 'text')).toEqual([
    { kind: 'bold', text: 'Жирный' },
    { kind: 'italic', text: 'Курсив' },
    { kind: 'small', text: 'Мелкий' },
    { kind: 'spoiler', text: 'Секрет' },
    { kind: 'strike', text: 'Старое' },
    { kind: 'code', text: 'код' },
  ]);

  expect(parseNewsInline('<b>HTML</b> [Читать](https://rivcraft.ru/docs) [не ссылка](file:///post.html)')).toEqual([
    { kind: 'text', text: '<b>HTML</b> ' },
    { kind: 'link', text: 'Читать', url: 'https://rivcraft.ru/docs' },
    { kind: 'text', text: ' ' },
    { kind: 'text', text: '[не ссылка](file:///post.html)' },
  ]);
});

test('opens the official web login unless a same-origin edit link is configured', () => {
  expect(getProfileEditUrl(undefined)).toBe('https://rivcraft.ru/web/login');
  expect(getProfileEditUrl('https://rivcraft.ru/web/settings#about')).toBe('https://rivcraft.ru/web/settings#about');
  expect(getProfileEditUrl('https://rivcraft.ru.example.com/profile')).toBe('https://rivcraft.ru/web/login');
});
