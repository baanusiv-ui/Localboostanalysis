/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        paanagam: {
          50: '#fdf8f0',
          100: '#faeedb',
          200: '#f3dab6',
          300: '#ebc188',
          400: '#e19d57',
          500: '#d98236',
          600: '#ca6a2c',
          700: '#a85126',
          800: '#874225',
          900: '#6e3821',
          950: '#3b1b10',
        },
      },
    },
  },
  plugins: [],
};
