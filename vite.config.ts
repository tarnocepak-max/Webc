import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import {defineConfig, Plugin} from 'vite';

function distSecurityPlugin(): Plugin {
  return {
    name: 'security-clean-dist-backups',
    closeBundle() {
      const distDir = path.resolve(import.meta.dirname, 'dist');
      if (fs.existsSync(distDir)) {
        const aistudioAssetsDir = path.join(distDir, 'assets', 'aistudio');
        if (fs.existsSync(aistudioAssetsDir)) {
          fs.rmSync(aistudioAssetsDir, { recursive: true, force: true });
          console.warn('[Security Plugin] Removed dist/assets/aistudio directory');
        }
        const scanAndPurge = (dir: string) => {
          const entries = fs.readdirSync(dir, { withFileTypes: true });
          for (const entry of entries) {
            const fullPath = path.join(dir, entry.name);
            if (entry.isDirectory()) {
              scanAndPurge(fullPath);
            } else {
              const lower = entry.name.toLowerCase();
              const isCompiledCodeAsset =
                lower.endsWith('.js') || lower.endsWith('.mjs') || lower.endsWith('.css');
              if (
                lower.endsWith('.map') ||
                lower.endsWith('.zip') ||
                lower.endsWith('.bak') ||
                lower.endsWith('.sql') ||
                lower.endsWith('.backup') ||
                lower.includes('database.json') ||
                (!isCompiledCodeAsset && lower.includes('backup'))
              ) {
                fs.unlinkSync(fullPath);
                console.warn(`[Security Plugin] Purged sensitive/map file from dist: ${entry.name}`);
              }
            }
          }
        };
        scanAndPurge(distDir);
      }
    }
  };
}

export default defineConfig(() => {
  return {
    base: '/',
    plugins: [react(), tailwindcss(), distSecurityPlugin()],
    resolve: {
      alias: {
        '@': path.resolve(import.meta.dirname, '.'),
      },
    },
    build: {
      sourcemap: false,
      rollupOptions: {
        output: {
          manualChunks(id) {
            if (!id.includes('node_modules')) return undefined;
            if (id.includes('/react-dom/') || id.includes('/react/') || id.includes('/scheduler/')) {
              return 'vendor-react';
            }
            if (id.includes('/xlsx/')) {
              return 'vendor-xlsx';
            }
            if (id.includes('/@zxing/')) {
              return 'vendor-zxing';
            }
            if (id.includes('/leaflet/')) {
              return 'vendor-leaflet';
            }
            if (id.includes('/motion/') || id.includes('/framer-motion/')) {
              return 'vendor-motion';
            }
            if (id.includes('/lucide-react/')) {
              return 'vendor-icons';
            }
            return undefined;
          }
        }
      }
    },
    server: {
      host: '0.0.0.0',
      port: 3000,
      allowedHosts: true as const,
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
