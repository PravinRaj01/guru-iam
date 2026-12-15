/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** FastAPI base URL including /api/v1. Dev builds fall back to http://localhost:8000/api/v1. */
  readonly VITE_API_BASE_URL?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
