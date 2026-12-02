import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';

function relaxCspInDev(): Plugin {
  return {
    name: 'relax-csp-in-dev',
    apply: 'serve',
    transformIndexHtml(html) {
      return html.replace(
        /\s*<meta\s+http-equiv="Content-Security-Policy"[^>]*>\s*/i,
        '\n'
      );
    },
  };
}

export default defineConfig({
  plugins: [react(), relaxCspInDev()],
  base: process.env.VITE_BASE_PATH || './',
});
