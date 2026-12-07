// A theme colour from a CSS variable. Tailwind cannot apply an opacity modifier (bg-surface/50) to a
// plain var(), and silently emits no rule; mixing with transparent lets every modifier work.
const themed = name => `color-mix(in srgb, var(${name}) calc(<alpha-value> * 100%), transparent)`

/** @type {import('tailwindcss').Config} */
export default {
  darkMode: 'class',
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  theme: {
    extend: {
      fontFamily: {
        sans: ['Inter Variable', 'Inter', '-apple-system', 'BlinkMacSystemFont', 'Segoe UI', 'Roboto', 'sans-serif'],
        mono: ['JetBrains Mono Variable', 'JetBrains Mono', 'SFMono-Regular', 'Consolas', 'monospace'],
      },
      // text-primary, text-secondary and text-muted. DEFAULT keys merge with the colour scales of the
      // same name, so text-primary-400 and the rest still work.
      textColor: {
        primary: { DEFAULT: themed('--text-primary') },
        secondary: { DEFAULT: themed('--text-secondary') },
        muted: { DEFAULT: themed('--text-muted') },
      },
      colors: {
        canvas: {
          light: '#f8fafc',
          dark: '#090d16',
          DEFAULT: themed('--bg-canvas'),
        },
        surface: {
          light: '#ffffff',
          dark: '#111726',
          elevated: themed('--bg-surface-elevated'),
          glass: themed('--bg-surface-glass'),
          DEFAULT: themed('--bg-surface'),
        },
        border: {
          subtle: themed('--border-subtle'),
          prominent: themed('--border-prominent'),
          DEFAULT: themed('--border-subtle'),
        },
        primary: {
          50: '#eef2ff',
          100: '#e0e7ff',
          200: '#c7d2fe',
          300: '#a5b4fc',
          400: '#818cf8',
          500: '#6366f1',
          600: '#4f46e5',
          700: '#4338ca',
          800: '#3730a3',
          900: '#312e81',
          950: '#1e1b4b',
        },
        emerald: {
          400: '#34d399',
          500: '#10b981',
          600: '#059669',
        }
      },
      boxShadow: {
        'glass': '0 8px 32px 0 rgba(0, 0, 0, 0.37)',
        'glow-primary': '0 0 25px -5px rgba(99, 102, 241, 0.5)',
        'glow-emerald': '0 0 25px -5px rgba(16, 185, 129, 0.5)',
      },
      animation: {
        'pulse-subtle': 'pulse 3s cubic-bezier(0.4, 0, 0.6, 1) infinite',
        'fade-in': 'fadeIn 0.2s cubic-bezier(0.16, 1, 0.3, 1)',
        'scale-in': 'scaleIn 0.2s cubic-bezier(0.16, 1, 0.3, 1)',
      },
      keyframes: {
        fadeIn: {
          '0%': { opacity: '0' },
          '100%': { opacity: '1' },
        },
        scaleIn: {
          '0%': { opacity: '0', transform: 'scale(0.96)' },
          '100%': { opacity: '1', transform: 'scale(1)' },
        },
      },
    },
  },
  plugins: [],
}