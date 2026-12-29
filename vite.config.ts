import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  build: {
    target: 'chrome140',
    // Tout reste servi par l'origine de l'application : la CSP refuse le reste.
    assetsInlineLimit: 0,
    modulePreload: { polyfill: false },
  },
  test: {
    include: ['tests/{unit,integration}/**/*.test.{ts,tsx}'],
    restoreMocks: true,
  },
});
