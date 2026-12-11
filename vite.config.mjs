import { defineConfig } from 'vite';
export default defineConfig({
  root: 'src/connector/ui',
  base: './',
  build: { outDir: '../../../dist/ui', emptyOutDir: true }
});
