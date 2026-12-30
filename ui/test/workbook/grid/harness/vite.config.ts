import preact from '@preact/preset-vite';
import tailwindcss from '@tailwindcss/vite';
import { defineConfig } from 'vite';

export default defineConfig({
  root: import.meta.dirname,
  base: './',
  plugins: [preact(), tailwindcss()],
  build: { outDir: '../../../../test-results/grid-harness', emptyOutDir: true },
});
