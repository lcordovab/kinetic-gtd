/** @type {import('tailwindcss').Config} */
export default {
  darkMode: 'class',
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      fontFamily: {
        sans: [
          'Plus Jakarta Sans',
          'Inter',
          'system-ui',
          '-apple-system',
          'BlinkMacSystemFont',
          'Segoe UI',
          'Roboto',
          'sans-serif',
        ],
      },
      colors: {
        canvas: '#FAF9F6',
        surface: '#FFFFFF',
        hairline: '#E8E5DF',
        ink: {
          DEFAULT: '#1F2421',
          muted: '#5C635E',
          soft: '#828A85',
        },
        sage: {
          bg: '#E7F5EC',
          border: '#C5E6D1',
          text: '#1B5E38',
        },
        tealsoft: {
          bg: '#E6F4F4',
          border: '#BCE0E0',
          text: '#14585A',
        },
        amberwarm: {
          bg: '#FEF3E2',
          border: '#F7D9AA',
          text: '#8C4F0B',
        },
        indigosoft: {
          bg: '#EEF0FF',
          border: '#CDD4FB',
          text: '#2E3A87',
        },
        accent: {
          DEFAULT: '#1D6B62',
          hover: '#16554E',
        },
      },
    },
  },
  plugins: [],
};
