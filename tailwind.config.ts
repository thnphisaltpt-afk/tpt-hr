import type { Config } from "tailwindcss";
import twColors from "tailwindcss/colors";

// v1.40 navy/blue theme (was White + Orange). Values live in src/app/globals.css as CSS variables, so the palette is changed in one place.
const token = (name: string) => `rgb(var(--${name}) / <alpha-value>)`;

export default {
  content: ["./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        bg: token("bg"),
        panel: token("panel"),
        surface: token("surface"),
        "surface-2": token("surface-2"),
        line: token("line"),
        "line-strong": token("line-strong"),
        fg: token("fg"),
        muted: token("muted"),
        brand: { DEFAULT: token("brand"), hover: token("brand-hover"), soft: token("brand-soft"), tint: token("brand-tint"), ink: token("brand-ink") },
        "on-brand": token("on-brand"),
        success: token("success"),
        warning: token("warning"),
        danger: token("danger"),
        info: token("info"),
        // Chart series (validated categorical order: orange → blue → aqua) and the neutral "in use" step.
        series: { 1: token("series-1"), 2: token("series-2"), 3: token("series-3"), 4: token("series-4") },
        idle: token("idle"),
        // Decorative orange-* classes across the app follow the blue theme.
        orange: twColors.blue,
      },
      fontFamily: {
        sans: ["var(--font-sans)", "var(--font-fallback)", "system-ui", "sans-serif"],
        mono: ["var(--font-mono)", "ui-monospace", "SFMono-Regular", "Consolas", "var(--font-sans)", "monospace"],
      },
      borderRadius: {
        // Card 8px (lg), input/button 6px (md), modal 10px.
        modal: "12px",
      },
      boxShadow: {
        card: "0 1px 3px rgb(15 23 42 / 0.04)",
        lift: "0 4px 12px -2px rgb(15 23 42 / 0.08)",
        pop: "0 12px 32px -4px rgb(15 23 42 / 0.14)",
        brand: "0 1px 0 rgb(255 255 255 / 0.22) inset, 0 1px 2px rgb(29 70 190 / 0.35), 0 4px 10px -4px rgb(37 99 235 / 0.45)",
        inset: "inset 0 1px 1px rgb(15 23 42 / 0.04)",
      },
      transitionTimingFunction: {
        out: "cubic-bezier(0.2, 0.8, 0.2, 1)",
      },
    },
  },
  plugins: [],
} satisfies Config;
