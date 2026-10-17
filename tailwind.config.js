/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        graphite: {
          50: '#f5f5f7',
          100: '#e8e8ee',
          200: '#c8c8d4',
          300: '#a0a0b0',
          400: '#6e6e80',
          500: '#4a4a58',
          600: '#33333d',
          700: '#26262e',
          800: '#1a1a20',
          900: '#131318',
          950: '#0d0d11',
        },
        yume: {
          50: '#f5f0ff',
          100: '#ebe0ff',
          200: '#d4c2ff',
          300: '#b89bff',
          400: '#9b6fff',
          500: '#7c4dff',
          600: '#6a35e8',
          700: '#5a28c4',
          800: '#4a22a0',
          900: '#3d1d80',
        },
        blossom: {
          400: '#e879b5',
          500: '#d85aa0',
          600: '#c04088',
        },
      },
      fontFamily: {
        sans: ['"Inter"', 'system-ui', 'sans-serif'],
        display: ['"Sora"', '"Inter"', 'system-ui', 'sans-serif'],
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
