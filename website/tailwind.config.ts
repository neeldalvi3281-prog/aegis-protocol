import type { Config } from "tailwindcss";

const config: Config = {
  content: ["./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        ops: { bg: "#0b0f14", panel: "#111823", line: "#1f2a3a", text: "#dbe4f0", dim: "#8fa0b5" },
        sev: { critical: "#ef4444", moderate: "#f59e0b", low: "#22c55e" },
      },
    },
  },
  plugins: [],
};
export default config;
