import type { Config } from 'tailwindcss';

/**
 * Дизайн-система Nevermore («эфир турнира»).
 * Красный — бренд (логотип). Два смысловых акцента взяты из самой игры:
 *  • gold — «chicken dinner»: 1-е место, WWCD, лидер таблицы;
 *  • zone — синий «зоны»: только мотив сужающегося круга и отсчёт до игры.
 * Контраст по WCAG AA: белый на accent — 4.76:1, muted на card — 7.2:1, accent-text на card — 5.6:1,
 * gold на card — 10.9:1.
 */
const config: Config = {
  content: ['./src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        bg: '#09070A',
        card: '#131014',
        raised: '#1C171C',
        line: '#2B2228',
        muted: '#A89EA4',
        // Акцент зависит от сезонной темы (переменные в globals.css, [data-theme])
        accent: {
          DEFAULT: 'rgb(var(--nm-accent) / <alpha-value>)',
          strong: 'rgb(var(--nm-accent-strong) / <alpha-value>)',
          deep: 'rgb(var(--nm-accent-deep) / <alpha-value>)',
          text: 'rgb(var(--nm-accent-text) / <alpha-value>)',
        },
        gold: { DEFAULT: '#F4C451', deep: '#7A5A12' },
        zone: { DEFAULT: '#5B9BFF', deep: '#1B3A73' },
        hi: '#F7B9C1',
        ok: '#3DDC97',
        warn: '#F5C542',
        danger: '#FB7185',
      },
      fontFamily: {
        sans: ['var(--font-body)', 'system-ui', 'sans-serif'],
        display: ['var(--font-display)', 'var(--font-body)', 'system-ui', 'sans-serif'],
      },
      fontSize: {
        // Узкий дисплейный шрифт: крупные цифры и заголовки в стиле графики трансляций
        'display-xl': ['clamp(3.5rem, 9vw, 7.5rem)', { lineHeight: '0.86', letterSpacing: '-0.01em' }],
        'display-lg': ['clamp(2.5rem, 5.5vw, 4.25rem)', { lineHeight: '0.92', letterSpacing: '-0.005em' }],
        'display-md': ['clamp(1.75rem, 3.2vw, 2.5rem)', { lineHeight: '1' }],
        'display-sm': ['1.5rem', { lineHeight: '1.05' }],
      },
      borderRadius: { card: '18px' },
      boxShadow: {
        glow: '0 0 0 1px rgb(var(--nm-accent) / 0.35), 0 12px 40px -14px rgb(var(--nm-accent) / 0.6)',
        gold: '0 0 0 1px rgba(244,196,81,0.35), 0 10px 30px -14px rgba(244,196,81,0.55)',
        card: 'inset 0 1px 0 rgba(255,255,255,0.04), 0 18px 40px -24px rgba(0,0,0,0.9)',
        lift: 'inset 0 1px 0 rgba(255,255,255,0.06), 0 24px 50px -22px rgba(0,0,0,0.95)',
      },
      keyframes: {
        shimmer: { '100%': { transform: 'translateX(100%)' } },
        pulseDot: { '0%,100%': { opacity: '1' }, '50%': { opacity: '0.35' } },
        // Расходящееся кольцо вокруг точки «в эфире»
        ping: { '0%': { transform: 'scale(1)', opacity: '0.7' }, '80%,100%': { transform: 'scale(2.6)', opacity: '0' } },
        rise: { from: { opacity: '0', transform: 'translateY(14px)' }, to: { opacity: '1', transform: 'translateY(0)' } },
        fadeIn: { from: { opacity: '0' }, to: { opacity: '1' } },
        rowIn: { from: { opacity: '0', transform: 'translateX(-10px)' }, to: { opacity: '1', transform: 'translateX(0)' } },
        // Зона: круг сужается до безопасной области
        zoneShrink: { '0%': { transform: 'scale(1.35)', opacity: '0' }, '35%': { opacity: '1' }, '100%': { transform: 'scale(1)', opacity: '1' } },
        spinSlow: { to: { transform: 'rotate(360deg)' } },
        sheen: { '0%': { transform: 'translateX(-120%) skewX(-18deg)' }, '100%': { transform: 'translateX(220%) skewX(-18deg)' } },
        slideDown: { from: { opacity: '0', transform: 'translateY(-6px)' }, to: { opacity: '1', transform: 'translateY(0)' } },
        tick: { '0%': { transform: 'translateY(-35%)', opacity: '0' }, '100%': { transform: 'translateY(0)', opacity: '1' } },
        beam: { '0%,100%': { transform: 'rotate(var(--tw-rotate)) translateX(0)', opacity: '0.7' }, '50%': { transform: 'rotate(var(--tw-rotate)) translateX(40px)', opacity: '1' } },
        marquee: { from: { transform: 'translateX(0)' }, to: { transform: 'translateX(-50%)' } },
      },
      animation: {
        shimmer: 'shimmer 1.4s infinite',
        'pulse-dot': 'pulseDot 1.6s ease-in-out infinite',
        ping: 'ping 1.8s cubic-bezier(0,0,0.2,1) infinite',
        rise: 'rise 0.7s cubic-bezier(0.2,0.8,0.2,1) both',
        'fade-in': 'fadeIn 0.5s ease-out both',
        'row-in': 'rowIn 0.45s cubic-bezier(0.2,0.8,0.2,1) both',
        'zone-shrink': 'zoneShrink 1.6s cubic-bezier(0.65,0,0.35,1) both',
        'spin-slow': 'spinSlow 60s linear infinite',
        sheen: 'sheen 0.9s ease-out',
        'slide-down': 'slideDown 0.3s ease-out both',
        tick: 'tick 0.35s cubic-bezier(0.2,0.8,0.2,1) both',
        beam: 'beam 9s ease-in-out infinite',
        marquee: 'marquee var(--nm-marquee, 40s) linear infinite',
      },
    },
  },
  plugins: [],
};
export default config;
