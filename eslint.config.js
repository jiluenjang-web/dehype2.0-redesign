import eslint from "@eslint/js";
import tseslint from "typescript-eslint";

export default tseslint.config(
  {
    ignores: ["coverage/**", "dist/**", "node_modules/**", "website/**"],
  },
  eslint.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ["**/*.{js,mjs,ts,tsx}"],
    languageOptions: {
      ecmaVersion: "latest",
      sourceType: "module",
      globals: {
        window: "readonly",
        document: "readonly",
        console: "readonly",
        chrome: "readonly",
      },
    },
  },
  {
    // Node scripts and the exchange-rate worker run outside the extension.
    // Callbacks passed to Playwright page.evaluate run in the page.
    files: ["scripts/**/*.mjs", "backend/**/*.mjs"],
    languageOptions: {
      globals: {
        process: "readonly", URL: "readonly", fetch: "readonly", Response: "readonly",
        AbortController: "readonly", setTimeout: "readonly", clearTimeout: "readonly",
        location: "readonly", getComputedStyle: "readonly",
      },
    },
  },
);