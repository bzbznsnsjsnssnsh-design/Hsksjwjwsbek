import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import {defineConfig, loadEnv, type Plugin} from 'vite';

const EXCLUDED_PUBLIC_DIRS = new Set([
  'manga_storage',
  'generated',
  'diagnostic_screens',
]);

function copyFilteredPublicPlugin(): Plugin {
  return {
    name: 'copy-filtered-public',
    apply: 'build',
    closeBundle() {
      const publicDir = path.resolve(__dirname, 'public');
      const outDir = path.resolve(__dirname, 'dist');
      if (!fs.existsSync(publicDir)) return;
      fs.mkdirSync(outDir, {recursive: true});
      fs.cpSync(publicDir, outDir, {
        recursive: true,
        filter(src) {
          const rel = path.relative(publicDir, src);
          if (!rel) return true;
          const topSegment = rel.split(path.sep)[0];
          if (EXCLUDED_PUBLIC_DIRS.has(topSegment)) return false;
          if (rel.endsWith('.zip')) return false;
          return true;
        },
      });
    },
  };
}

export default defineConfig(({mode}) => {
  const env = loadEnv(mode, '.', '');
  return {
    plugins: [react(), tailwindcss(), copyFilteredPublicPlugin()],
    define: {
      'process.env.GEMINI_API_KEY': JSON.stringify(env.GEMINI_API_KEY),
    },
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    server: {
      hmr: false,
    },
    optimizeDeps: {
      entries: ['index.html'],
    },
    build: {
      copyPublicDir: false,
      chunkSizeWarningLimit: 1500,
      rollupOptions: {
        output: {
          manualChunks(id) {
            if (id.includes('node_modules/lucide-react')) {
              return 'vendor-icons';
            }
            if (id.includes('node_modules/react') || id.includes('node_modules/scheduler')) {
              return 'vendor-react';
            }
            if (id.includes('node_modules/jszip')) {
              return 'vendor-jszip';
            }
          },
        },
      },
    },
  };
});
