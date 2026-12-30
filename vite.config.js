import { fileURLToPath } from 'node:url';
import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

import { createAssistant } from './server/assistant.js';

function assistantPlugin() {
  function configure(server) {
    const env = loadEnv(server.config.mode, server.config.envDir, ['ASSISTANT_', 'OLLAMA_', 'PUBLIC_ORIGIN']);
    const assistant = createAssistant(env);
    server.middlewares.use('/api/assistant', assistant);
  }

  return {
    name: 'unya-assistant',
    configureServer: configure,
    configurePreviewServer: configure,
  };
}

export default defineConfig({
  plugins: [react(), tailwindcss(), assistantPlugin()],
  server: {
    proxy: {
      // The Doomscroll reels player talks to the local Python reels server (reels-server/app.py).
      '/reels-api': {
        target: 'http://127.0.0.1:8765',
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/reels-api/, ''),
      },
    },
  },
  resolve: {
    alias: {
      // The dance detector uses MoveNet only; see the stub for why.
      '@mediapipe/pose': fileURLToPath(
        new URL('./src/features/dance/mediapipePoseStub.js', import.meta.url),
      ),
    },
  },
});
