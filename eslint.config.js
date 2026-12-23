import js from "@eslint/js";
import globals from "globals";
import reactHooks from "eslint-plugin-react-hooks";
import reactRefresh from "eslint-plugin-react-refresh";
import tseslint from "typescript-eslint";

export default tseslint.config(
  // supabase/ is the old Deno backend, kept on disk as reference and never built.
  // mobile/ has its own config (expo lint).
  { ignores: ["dist", "supabase", "mobile"] },
  {
    extends: [js.configs.recommended, ...tseslint.configs.recommended],
    files: ["**/*.{ts,tsx}"],
    languageOptions: {
      ecmaVersion: 2020,
      globals: globals.browser,
    },
    plugins: {
      "react-hooks": reactHooks,
      "react-refresh": reactRefresh,
    },
    rules: {
      ...reactHooks.configs.recommended.rules,
      "react-refresh/only-export-components": ["warn", { allowConstantExport: true }],
      "@typescript-eslint/no-unused-vars": "off",
    },
  },
  // The shared package runs in the browser and in React Native (MOBILE_PLAN.md
  // §5): no browser-only globals, no Vite env, no React. Whatever differs per
  // app is passed in, like the API client's storage and lock.
  {
    files: ["packages/shared/src/**/*.ts"],
    rules: {
      "no-restricted-globals": [
        "error",
        ...["window", "document", "localStorage", "sessionStorage", "navigator", "location"].map((name) => ({
          name,
          message: "Not available in React Native: pass it in from the app instead.",
        })),
      ],
      "no-restricted-syntax": [
        "error",
        { selector: "MetaProperty[meta.name='import'][property.name='meta']", message: "import.meta is Vite-only: pass the value in." },
      ],
      "no-restricted-imports": [
        "error",
        { patterns: [{ group: ["react", "react-dom", "react-dom/*", "react-native", "@/*"], message: "The shared package has no React and no app imports." }] },
      ],
    },
  },
);
