import { handleDoubaoAsr } from './index.js';

export default {
  fetch(request) {
    if (new URL(request.url).pathname !== '/doubao/asr') return new Response(null, { status: 404 });
    return handleDoubaoAsr(request);
  },
};
