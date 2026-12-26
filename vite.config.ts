import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig(({ mode }) => {
  // El proxy sigue al puerto de la API definido en .env o en el entorno.
  const { PORT = '3000' } = loadEnv(mode, process.cwd(), 'PORT');
  return {
    root: 'src/web',
    plugins: [react()],
    build: { outDir: '../../dist/web', emptyOutDir: true, assetsInlineLimit: 0 },
    server: {
      port: 5173,
      strictPort: true,
      proxy: { '/api': `http://127.0.0.1:${PORT}` },
    },
  };
});
