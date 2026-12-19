import fs from 'node:fs';
import path from 'node:path';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

const pkg = JSON.parse(
  fs.readFileSync(path.resolve(__dirname, './package.json'), 'utf-8')
) as { version?: string };

const appOtaVersion = (process.env.VITE_OTA_VERSION || pkg.version || '4.2.0').trim();

export default defineConfig({
  base: './',
  define: {
    __APP_OTA_VERSION__: JSON.stringify(appOtaVersion),
  },
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
  server: {
    port: 5173,
    strictPort: true,
    host: true,
  },
  preview: {
    port: 5173,
    strictPort: true,
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    sourcemap: false,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (!id.includes('node_modules')) return undefined;
          if (id.includes('/node_modules/xlsx/') || id.includes('\\node_modules\\xlsx\\')) {
            return 'xlsx';
          }
          if (
            id.includes('/node_modules/recharts') ||
            id.includes('\\node_modules\\recharts') ||
            id.includes('/node_modules/d3-') ||
            id.includes('\\node_modules\\d3-') ||
            id.includes('/node_modules/victory-vendor') ||
            id.includes('\\node_modules\\victory-vendor') ||
            id.includes('/node_modules/react-smooth') ||
            id.includes('\\node_modules\\react-smooth')
          ) {
            return 'charts';
          }
          if (id.includes('/node_modules/@supabase/') || id.includes('\\node_modules\\@supabase\\')) {
            return 'supabase';
          }
          if (
            id.includes('/node_modules/react/') ||
            id.includes('\\node_modules\\react\\') ||
            id.includes('/node_modules/react-dom/') ||
            id.includes('\\node_modules\\react-dom\\') ||
            id.includes('/node_modules/scheduler/') ||
            id.includes('\\node_modules\\scheduler\\') ||
            id.includes('/node_modules/motion/') ||
            id.includes('\\node_modules\\motion\\') ||
            id.includes('/node_modules/clsx/') ||
            id.includes('\\node_modules\\clsx\\')
          ) {
            return 'vendor';
          }
          return undefined;
        },
      },
    },
  },
});
