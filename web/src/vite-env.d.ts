/// <reference types="vite/client" />

interface ImportMetaEnv {
  // The translate function's URL; set in .env.development and .env.production at the repo root.
  readonly VITE_API_URL?: string;
}
