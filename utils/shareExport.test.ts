import { afterEach, describe, expect, it, vi } from 'vitest';
import { shareOrDownloadBlob, shareOrDownloadImages } from './shareExport';

const originalShare = Object.getOwnPropertyDescriptor(navigator, 'share');
const originalCanShare = Object.getOwnPropertyDescriptor(navigator, 'canShare');

afterEach(() => {
  if (originalShare) Object.defineProperty(navigator, 'share', originalShare);
  else Reflect.deleteProperty(navigator, 'share');
  if (originalCanShare) Object.defineProperty(navigator, 'canShare', originalCanShare);
  else Reflect.deleteProperty(navigator, 'canShare');
});

describe('shareOrDownloadBlob web file sharing', () => {
  it('hands the real file to Web Share before considering a browser download', async () => {
    const share = vi.fn().mockResolvedValue(undefined);
    const canShare = vi.fn().mockReturnValue(true);
    Object.defineProperty(navigator, 'share', { configurable: true, value: share });
    Object.defineProperty(navigator, 'canShare', { configurable: true, value: canShare });

    const result = await shareOrDownloadBlob({
      blob: new Blob(['real file'], { type: 'application/pdf' }),
      fileName: '协同交付.pdf',
      shareTitle: '协同交付',
    });

    expect(result).toBe('shared');
    expect(canShare).toHaveBeenCalledTimes(1);
    expect(share).toHaveBeenCalledTimes(1);
    const payload = share.mock.calls[0][0] as ShareData;
    expect(payload.title).toBe('协同交付');
    expect(payload.files?.[0]?.name).toBe('协同交付.pdf');
    expect(payload.files?.[0]?.size).toBe(9);
  });

  it('reports a dismissed share sheet as cancelled, system backups included, without falling back to a download', async () => {
    Object.defineProperty(navigator, 'share', { configurable: true, value: vi.fn().mockRejectedValue(new DOMException('Share canceled', 'AbortError')) });
    Object.defineProperty(navigator, 'canShare', { configurable: true, value: () => true });
    const createObjectURL = vi.spyOn(URL, 'createObjectURL');

    const result = await shareOrDownloadBlob({ blob: new Blob(['zip']), fileName: 'backup.zip', systemBackup: true });

    expect(result).toBe('cancelled');
    expect(createObjectURL).not.toHaveBeenCalled();
    createObjectURL.mockRestore();
  });
});

describe('shareOrDownloadImages', () => {
  const files = [new File(['a'], '1.png', { type: 'image/png' }), new File(['b'], '2.png', { type: 'image/png' })];
  const prepare = (share: () => Promise<void>) => {
    Object.defineProperty(navigator, 'share', { configurable: true, value: vi.fn(share) });
    Object.defineProperty(navigator, 'canShare', { configurable: true, value: () => true });
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const names: string[] = [];
    vi.stubGlobal('document', { createElement: () => ({ download: '', click() { names.push(this.download); }, remove() {} }), body: { appendChild() {} } });
    return names;
  };
  afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

  it('shares every image in one go', async () => {
    const names = prepare(async () => {});
    expect(await shareOrDownloadImages(files, '年度报告')).toBe('shared');
    expect(vi.mocked(navigator.share).mock.calls[0][0]!.files).toEqual(files);
    expect(names).toEqual([]);
  });

  it('downloads them one by one when the browser refuses that many files, but not when the user cancels', async () => {
    const names = prepare(async () => { throw new DOMException('Permission denied', 'NotAllowedError'); });
    expect(await shareOrDownloadImages(files, '年度报告')).toBe('downloaded');
    expect(names).toEqual(['1.png', '2.png']);
    names.length = 0;
    Object.defineProperty(navigator, 'share', { configurable: true, value: async () => { throw new DOMException('', 'AbortError'); } });
    expect(await shareOrDownloadImages(files, '年度报告')).toBe('cancelled');
    expect(names).toEqual([]);
  });
});
