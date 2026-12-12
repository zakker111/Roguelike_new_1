import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import {defineConfig} from 'vite';

const pkg = JSON.parse(fs.readFileSync(path.resolve(__dirname, 'package.json'), 'utf8'));

export default defineConfig(() => {
  return {
    base: './',
    define: {
      __APP_VERSION__: JSON.stringify(pkg.version),
    },
    plugins: [react(), tailwindcss()],
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    build: {
      rollupOptions: {
        output: {
          manualChunks(id) {
            if (id.includes('node_modules')) {
              if (id.includes('react-dom') || id.includes('/react/')) {
                return 'vendor-react';
              }
              if (id.includes('lucide-react')) {
                return 'vendor-lucide';
              }
              return 'vendor';
            }
            if (id.endsWith('.json')) {
              return 'game-catalogs';
            }
            if (id.includes('/src/canvas/')) {
              return 'canvas-engine';
            }
            if (
              id.includes('/src/world/') ||
              id.includes('/src/engine/') ||
              id.includes('/src/utils/overworld') ||
              id.includes('/src/utils/elemental') ||
              id.includes('/src/utils/ai.ts') ||
              id.includes('/src/utils/dungeon') ||
              id.includes('/src/utils/gameUtils') ||
              id.includes('/src/utils/weatherEngine') ||
              id.includes('/src/utils/tradeEconomy') ||
              id.includes('/src/utils/combatArchetypes') ||
              id.includes('/src/utils/relics') ||
              id.includes('/src/factions/') ||
              id.includes('/src/effects/') ||
              id.includes('/src/events/')
            ) {
              return 'world-and-engine';
            }
            if (id.includes('/src/utils/audio/') || id.includes('/src/utils/storyteller/')) {
              return 'audio-story-engine';
            }
          },
        },
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modifyâfile watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
