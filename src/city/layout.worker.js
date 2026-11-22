import { buildChunk } from './layout.js';

self.onmessage = ({ data: { cx, cz } }) => {
  const chunk = buildChunk(cx, cz);
  for (const key in chunk.boxes) chunk.boxes[key] = new Float32Array(chunk.boxes[key]);
  self.postMessage(chunk, Object.values(chunk.boxes).map((batch) => batch.buffer));
};
