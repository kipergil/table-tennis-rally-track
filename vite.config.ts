import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// COOP/COEP enable SharedArrayBuffer (multithreaded WASM) for future ONNX runtime use.
const isolationHeaders = {
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Embedder-Policy': 'require-corp',
};

export default defineConfig({
  plugins: [react()],
  server: { headers: isolationHeaders },
  preview: { headers: isolationHeaders },
  worker: { format: 'es' },
  build: { target: 'es2022' },
  // @ts-expect-error vitest config
  test: { include: ['tests/**/*.test.ts'], environment: 'node' },
});
