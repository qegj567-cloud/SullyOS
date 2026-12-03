import { Capacitor, registerPlugin } from '@capacitor/core';
import { createLocalId } from '../localId.js';

interface CompanionVideoPlugin {
  convert(options: { id: string; webm: string }): Promise<{ mp4: string }>;
  cancel(options: { id: string }): Promise<void>;
}
const native = registerPlugin<CompanionVideoPlugin>('CompanionVideo');
export const canConvertCompanionWebm = () =>
  Capacitor.getPlatform() === 'android' && Capacitor.isPluginAvailable('CompanionVideo');

export async function convertCompanionWebm(dataUrl: string, signal: AbortSignal, maxBytes: number): Promise<`data:video/mp4;base64,${string}`> {
  signal.throwIfAborted();
  const id = createLocalId();
  const encoded = dataUrl.slice(dataUrl.indexOf(',') + 1);
  const cancel = () => { void native.cancel({ id }).catch(() => {}); };
  signal.addEventListener('abort', cancel, { once: true });
  try {
    const { mp4 } = await native.convert({ id, webm: encoded });
    signal.throwIfAborted();
    if (!mp4 || mp4.length % 4 !== 0) throw new Error('转换后的 MP4 大小无效，本段未发送');
    const padding = mp4.endsWith('==') ? 2 : mp4.endsWith('=') ? 1 : 0;
    if (mp4.length / 4 * 3 - padding > maxBytes) throw new Error('转换后的 MP4 大小无效，本段未发送');
    // Android verified the video track and encoded the payload. Only inspect the container header here.
    if (atob(mp4.slice(0, 12)).slice(4, 8) !== 'ftyp')
      throw new Error('手机未能生成有效的 MP4，本段未发送');
    return `data:video/mp4;base64,${mp4}`;
  } finally {
    signal.removeEventListener('abort', cancel);
  }
}
