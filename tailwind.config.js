/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      fontFamily: {
        sans: ['Inter', 'Plus Jakarta Sans', 'system-ui', '-apple-system', 'sans-serif'],
      },
      colors: {
        obsidian: {
          950: '#0b101b',
          900: '#101726',
          850: '#141d2e',
          800: '#1a2438',
          700: '#24314a',
        },
      },
      animation: {
        'float-slow': 'floatSlow 14s ease-in-out infinite',
        'float-medium': 'floatMedium 11s ease-in-out infinite',
        'float-reverse': 'floatReverse 16s ease-in-out infinite',
      },
      keyframes: {
        floatSlow: {
          '0%, 100%': { transform: 'translate3d(0px, 0px, 0px) scale(1)' },
          '50%': { transform: 'translate3d(12px, -18px, 0px) scale(1.03)' },
        },
        floatMedium: {
          '0%, 100%': { transform: 'translate3d(0px, 0px, 0px) scale(1)' },
          '50%': { transform: 'translate3d(-14px, 14px, 0px) scale(0.97)' },
        },
        floatReverse: {
          '0%, 100%': { transform: 'translate3d(0px, 0px, 0px)' },
          '50%': { transform: 'translate3d(16px, 12px, 0px)' },
        },
      },
    },
  },
  plugins: [],
};
