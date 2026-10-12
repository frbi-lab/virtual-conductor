// Replaces the original Parcel 1 setup, which no longer builds on current Node.
import { defineConfig } from 'vite';

export default defineConfig({
  root: 'src',
  resolve: { alias: { url: 'url/' } }, // pixi.js 4 needs the Node 'url' module (Parcel used to polyfill it)
  // Quiet build-time notices about the 2018 stylesheets' old Sass syntax (harmless)
  css: { preprocessorOptions: { scss: { api: 'modern-compiler', silenceDeprecations: ['import', 'global-builtin', 'color-functions'] } } },
  publicDir: '../static',   // samples/ and textures/ are served from /samples and /textures
  build: { outDir: '../dist', emptyOutDir: true, chunkSizeWarningLimit: 3000 },
  server: { open: true }
});
