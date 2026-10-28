import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath, URL } from 'node:url';
import { createReadStream, existsSync, statSync } from 'node:fs';
import { promises as fsp } from 'node:fs';
import path from 'node:path';

const MEDIA_ROOT = fileURLToPath(new URL('./site-media', import.meta.url));

const MIME: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
};

/**
 * Файловая система медиа: папка site-media/ раздаётся сайтом по /media/*.
 *  - dev: мидлварь читает файл прямо из репозитория;
 *  - build: папка целиком копируется в dist/media.
 * Так обложки/аватары живут бесплатно (не тратят Storage Supabase) и
 * переезжают вместе с проектом одной папкой.
 */
function siteMedia(): Plugin {
  return {
    name: 'site-media',
    configureServer(server) {
      server.middlewares.use('/media', (req, res, next) => {
        const rel = decodeURIComponent((req.url ?? '/').split('?')[0]);
        const file = path.normalize(path.join(MEDIA_ROOT, rel));
        // Защита от выхода за пределы site-media (path traversal).
        if (!file.startsWith(MEDIA_ROOT)) return next();
        if (!existsSync(file) || !statSync(file).isFile()) return next();
        const ext = path.extname(file).toLowerCase();
        res.setHeader('Content-Type', MIME[ext] ?? 'application/octet-stream');
        res.setHeader('Cache-Control', 'public, max-age=3600');
        createReadStream(file).pipe(res);
      });
    },
    closeBundle: async () => {
      const outDir = fileURLToPath(new URL('./dist/media', import.meta.url));
      await fsp.mkdir(outDir, { recursive: true });
      await fsp.cp(MEDIA_ROOT, outDir, { recursive: true });
    },
  };
}

// https://vitejs.dev/config/
export default defineConfig({
  plugins: [react(), siteMedia()],
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  optimizeDeps: {
    exclude: ['lucide-react'],
  },
});
