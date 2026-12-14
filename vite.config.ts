import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import { createApi } from './server/api.ts';

export default defineConfig({
  // 하위 경로에 올려도 동작하도록 상대 경로를 쓴다.
  base: './',
  plugins: [
    react(),
    {
      name: 'lyrics-api',
      configureServer(server) {
        const api = createApi({ youtube: true });
        server.middlewares.use((request, response, next) => void api(request, response, next));
      },
    },
  ],
  build: { chunkSizeWarningLimit: 1500 },
});
