/// <reference types="vite-plugin-pwa/react" />

interface ImportMetaEnv {
  /** Set by vite.config.ts: changes with every build, so the offline copy of queries is renewed. */
  readonly VITE_BUILD_ID?: string;
}
