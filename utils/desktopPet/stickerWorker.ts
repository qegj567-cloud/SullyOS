import { createEncoder } from './stickerEncoder';

// One frame in flight. An acknowledgement releases the producer to render the next one.
let encoder: ReturnType<typeof createEncoder>;
self.onmessage = async ({ data }) => {
  try {
    if (data.pixels) {
      encoder.add(data.pixels);
      if (data.last) {
        self.postMessage(await encoder.finish());
        return;
      }
    } else encoder = createEncoder(data.size, data.frames, data.delay, data.variant);
    self.postMessage(null);
  } catch {
    self.postMessage('error');
  }
};
