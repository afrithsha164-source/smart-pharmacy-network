/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{js,jsx,ts,tsx}"],
  theme: {
    extend: {
      fontFamily: {
        display: ["Sora", "Plus Jakarta Sans", "system-ui", "sans-serif"],
        sans: ["DM Sans", "Inter", "system-ui", "-apple-system", "sans-serif"],
        mono: ["JetBrains Mono", "ui-monospace", "SFMono-Regular", "monospace"],
      },
      colors: {
        navy: {
          50: "#EEF3F9",
          100: "#DCE6F2",
          200: "#B8CCE4",
          500: "#2C5282",
          600: "#17427A",
          700: "#0F386E",
          800: "#0B2D5B",
          900: "#0B2D5B",
          950: "#071E3D",
        },
        medvox: {
          navy: "#0B2D5B",
          green: "#10B981",
          bg: "#F4F7FA",
          text: "#14243B",
        },
        pharmacy: {
          green: "#10B981",
          greenLight: "#ECFDF5",
          blue: "#0B2D5B",
          blueLight: "#EEF3F9",
        },
      },
    },
  },
  plugins: [],
};
