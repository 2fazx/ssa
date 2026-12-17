import { base } from "@ssa/config/eslint.config.mjs";

export default [
  ...base,
  { ignores: [".next/**", "next-env.d.ts"] },
  {
    files: ["src/**/*.{ts,tsx}"],
    rules: {
      "@next/next/no-img-element": "off"
    }
  }
];
