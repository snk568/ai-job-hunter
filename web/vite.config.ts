import { cpSync, existsSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { defineConfig, type Plugin } from 'vite';

const DATA_DIR = path.resolve(__dirname, '../data');

/** Serves ../data at /data in dev and copies it into dist/data on build. */
function jobData(): Plugin {
  return {
    name: 'job-data',
    configureServer(server) {
      server.middlewares.use('/data', (req, res, next) => {
        const file = path.join(DATA_DIR, decodeURIComponent((req.url ?? '/').split('?')[0]!));
        if (!file.startsWith(DATA_DIR) || !existsSync(file) || !statSync(file).isFile()) return next();
        res.setHeader('Content-Type', 'application/json');
        res.end(readFileSync(file));
      });
    },
    closeBundle() {
      if (existsSync(DATA_DIR)) cpSync(DATA_DIR, path.resolve(__dirname, 'dist/data'), { recursive: true });
    },
  };
}

export default defineConfig({
  // Relative base so the site works at https://<user>.github.io/ai-job-hunter/
  base: './',
  plugins: [react(), tailwindcss(), jobData()],
});
