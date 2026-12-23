import { vi } from 'vitest';
import { sniffImageMime } from '../../utils/file';

/** 测试用：Node 和 jsdom 都解不了图。按文件头决定能不能「打开」，内容不是图片时照样触发 onerror。 */
export function stubImageDecoder(): void {
  const blobs = new Map<string, Blob>();
  vi.stubGlobal('URL', class extends URL {
    static createObjectURL = (blob: Blob) => { const url = `blob:test-${blobs.size}`; blobs.set(url, blob); return url; };
    static revokeObjectURL = () => {};
  });
  vi.stubGlobal('Image', class {
    onload?: () => void;
    onerror?: () => void;
    set src(url: string) { void sniffImageMime(blobs.get(url)!).then(type => type ? this.onload?.() : this.onerror?.()); }
  });
}
