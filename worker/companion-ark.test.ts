import { expect, it, vi } from 'vitest';
import worker from './index.js';

it('retires video forwarding even for old clients without contacting Ark', async () => {
  const upstream = vi.spyOn(globalThis, 'fetch');
  try {
    for (const method of ['OPTIONS', 'POST']) {
      const request = new Request('https://proxy.test/api/companion/ark-plan/chat/completions', { method });
      const response = await worker.fetch(request, {}, {});
      expect(response.status).toBe(410);
      expect(request.bodyUsed).toBe(false);
    }
    expect(upstream).not.toHaveBeenCalled();
  } finally { upstream.mockRestore(); }
});
