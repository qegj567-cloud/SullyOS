// Exercise the same upgrade and first frame as the browser, without sending a key or audio upstream.
import { setTimeout as delay } from 'node:timers/promises';

async function check() {
  const socket = new WebSocket('wss://proxy.friedsully.com/doubao/asr');
  try {
    await new Promise((resolve, reject) => {
      const timeout = AbortSignal.timeout(8000);
      timeout.onabort = () => reject(new Error('Speech relay handshake timed out'));
      socket.onopen = () => socket.send(JSON.stringify({ type: 'start', apiKey: '', resourceId: 'volc.seedasr.sauc.duration' }));
      socket.onmessage = ({ data }) => {
        try {
          const reply = JSON.parse(data);
          if (reply.type !== 'error' || reply.code !== 'invalid-config') throw new Error('Unexpected speech relay response');
          resolve();
        } catch (error) { reject(error); }
      };
      socket.onerror = () => reject(new Error('Speech relay WebSocket upgrade failed'));
      socket.onclose = () => reject(new Error('Speech relay closed before confirming the protocol'));
    });
  } finally { socket.close(); }
}

for (let attempt = 1; ; attempt++) {
  try { await check(); break; }
  catch (error) {
    if (attempt === 6) throw error;
    await delay(5000);
  }
}
console.log('Public Doubao WebSocket handshake and configuration validation passed.');
