/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        riv: {
          // Акцент задаётся css-переменной (см. src/accents.ts), чтобы цвет
          // переключался в настройках без пересборки. riv-yellow оставлен
          // псевдонимом: так продолжают работать все существующие классы
          // text-riv-yellow / bg-riv-yellow/15 / border-riv-yellow/40.
          accent: 'rgb(var(--riv-accent) / <alpha-value>)',
          yellow: 'rgb(var(--riv-accent) / <alpha-value>)',
          // Текст на акцентном фоне: тёмный или белый — по яркости акцента
          // (вычисляется в src/accents.ts), чтобы белый/чёрный акцент
          // не делал надписи на кнопках нечитаемыми
          'on-accent': 'var(--riv-on-accent)',
          // Читаемый вариант акцента: text-riv-accent-text. На светлых акцентах
          // совпадает с акцентом, на тёмных (чёрный) осветляется в accents.ts,
          // чтобы текст/иконки не сливались с тёмным фоном
          'accent-text': 'rgb(var(--riv-accent-text) / <alpha-value>)',
          dark: '#0A0A0F',
          surface: '#14141D',
          'surface-light': '#1C1C2A',
          border: '#2A2A3A',
          text: '#E0E0E0',
          'text-muted': '#808090',
        },
        // hover:bg-yellow-400 в акцентных кнопках означает «акцент чуть светлее»,
        // а не жёлтый: иначе при смене акцента кнопки желтели под курсором.
        yellow: {
          400: 'rgb(var(--riv-accent-hover) / <alpha-value>)',
        },
      },
      fontFamily: {
        sans: ['Inter', 'system-ui', 'sans-serif'],
      },
      animation: {
        'fade-in': 'fadeIn 0.5s ease-out',
        'fade-in-slow': 'fadeIn 0.8s ease-out',
      },
      keyframes: {
        fadeIn: {
          '0%': { opacity: '0' },
          '100%': { opacity: '1' },
        },
      },
    },
  },
  plugins: [],
};
