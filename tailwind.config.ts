import type { Config } from "tailwindcss";

export default {
  content: ["./app/**/*.{ts,tsx}", "./components/**/*.{ts,tsx}", "./lib/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        // soft plum instead of navy, for the few dark surfaces (dark-mode sidebar, the "to pay" box)
        ink: { 900: "#3f3768", 800: "#4b427a", 700: "#5c528f", 600: "#7066a8" },
        grocery: "#3cc6b4",
        bright: "#9585f2",
        raw: "#6cb8ef",
      },
      fontFamily: {
        sans: ["Inter", "ui-sans-serif", "system-ui", "-apple-system", "Segoe UI", "Roboto", "sans-serif"],
      },
    },
  },
  plugins: [],
} satisfies Config;
