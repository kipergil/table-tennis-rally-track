// Copies the MediaPipe WASM runtime next to the app so pose detection works offline and under COEP.
import { cpSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const from = fileURLToPath(new URL('../node_modules/@mediapipe/tasks-vision/wasm', import.meta.url));
const to = fileURLToPath(new URL('../public/mediapipe', import.meta.url));
mkdirSync(to, { recursive: true });
cpSync(from, to, { recursive: true });
console.log('copied MediaPipe wasm to public/mediapipe');
