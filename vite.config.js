import { defineConfig } from 'vite';

export default defineConfig({
  // Relative URLs support both the Cloudflare root and GitHub Pages project paths.
  base: './',
  server: {
    port: 8888,
    strictPort: true,
  },
});
