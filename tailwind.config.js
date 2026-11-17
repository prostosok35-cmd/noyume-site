/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        /* Палитра — CSS-переменные (см. index.css). Так темы XP/Y2K меняют
           все утилиты Tailwind сразу, без переписывания компонентов. */
        graphite: {
          50: 'rgb(var(--graphite-50) / <alpha-value>)',
          100: 'rgb(var(--graphite-100) / <alpha-value>)',
          200: 'rgb(var(--graphite-200) / <alpha-value>)',
          300: 'rgb(var(--graphite-300) / <alpha-value>)',
          400: 'rgb(var(--graphite-400) / <alpha-value>)',
          500: 'rgb(var(--graphite-500) / <alpha-value>)',
          600: 'rgb(var(--graphite-600) / <alpha-value>)',
          700: 'rgb(var(--graphite-700) / <alpha-value>)',
          800: 'rgb(var(--graphite-800) / <alpha-value>)',
          900: 'rgb(var(--graphite-900) / <alpha-value>)',
          950: 'rgb(var(--graphite-950) / <alpha-value>)',
        },
        yume: {
          50: 'rgb(var(--yume-50) / <alpha-value>)',
          100: 'rgb(var(--yume-100) / <alpha-value>)',
          200: 'rgb(var(--yume-200) / <alpha-value>)',
          300: 'rgb(var(--yume-300) / <alpha-value>)',
          400: 'rgb(var(--yume-400) / <alpha-value>)',
          500: 'rgb(var(--yume-500) / <alpha-value>)',
          600: 'rgb(var(--yume-600) / <alpha-value>)',
          700: 'rgb(var(--yume-700) / <alpha-value>)',
          800: 'rgb(var(--yume-800) / <alpha-value>)',
          900: 'rgb(var(--yume-900) / <alpha-value>)',
        },
        blossom: {
          400: 'rgb(var(--blossom-400) / <alpha-value>)',
          500: 'rgb(var(--blossom-500) / <alpha-value>)',
          600: 'rgb(var(--blossom-600) / <alpha-value>)',
        },
      },
      fontFamily: {
        sans: ['var(--font-sans)'],
        display: ['var(--font-display)'],
      },
      animation: {
        'fade-up': 'fade-up 0.6s ease-out forwards',
        'fade-in': 'fade-in 0.5s ease-out forwards',
        twinkle: 'twinkle 4s ease-in-out infinite',
        'drift-slow': 'drift 30s ease-in-out infinite alternate',
      },
      keyframes: {
        'fade-up': {
          '0%': { opacity: '0', transform: 'translateY(24px)' },
          '100%': { opacity: '1', transform: 'translateY(0)' },
        },
        'fade-in': {
          '0%': { opacity: '0' },
          '100%': { opacity: '1' },
        },
        twinkle: {
          '0%, 100%': { opacity: '0.3' },
          '50%': { opacity: '1' },
        },
        drift: {
          '0%': { transform: 'translate(0, 0) scale(1)' },
          '100%': { transform: 'translate(30px, -20px) scale(1.05)' },
        },
      },
    },
  },
  plugins: [],
};
