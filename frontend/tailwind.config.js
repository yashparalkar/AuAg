/** @type {import('tailwindcss').Config} */

// Colours are CSS variables (see src/index.css) so light and dark share one set of classes.
const token = (name) => `rgb(var(--${name}) / <alpha-value>)`;

module.exports = {
  content: ['./src/**/*.{js,jsx}', './public/index.html'],
  theme: {
    extend: {
      colors: {
        canvas: token('canvas'),
        surface: token('surface'),
        hover: token('hover'),
        line: token('line'),
        text: token('text'),
        muted: token('muted'),
        gold: { DEFAULT: token('gold'), text: token('gold-text'), wash: token('gold-wash') },
        silver: token('silver'),
        bar: { DEFAULT: token('bar'), line: token('bar-line') },
        ink: token('ink'),
        danger: { DEFAULT: token('danger'), wash: token('danger-wash') },
        primary: { DEFAULT: token('primary'), text: token('primary-text') },
      },
      fontFamily: {
        sans: ['"Instrument Sans Variable"', 'system-ui', 'sans-serif'],
      },
      keyframes: {
        rise: { from: { opacity: 0, transform: 'translateY(6px)' }, to: { opacity: 1, transform: 'none' } },
      },
      animation: { rise: 'rise 160ms ease-out' },
    },
  },
  plugins: [],
};
