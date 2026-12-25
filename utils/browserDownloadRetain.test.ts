// @vitest-environment jsdom
// 网页下载没有完成信号。背后是临时文件的归档，交给浏览器之后要有人拿着，否则被回收时文件先删掉，下载中途失效。
import { Blob as NodeBlob, File as NodeFile } from 'node:buffer';
import { setFlagsFromString } from 'node:v8';
import { runInNewContext } from 'node:vm';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createBackupArchive, exportedBlob } from './backupArchive';
import { shareOrDownloadBlob } from './shareExport';

// 表情包打包时写临时文件的那条路
const packs = vi.hoisted(() => ({ removed: 0 }));
vi.mock('./backupArchiveWriter', () => ({ openBackupArchiveWriter: async () => ({
    onDisk: true, add: async () => 0, abort: async () => undefined,
    close: async () => ({ blob: new Blob(['pack']), size: 4, dispose: async () => { packs.removed++; } }),
}) }));

setFlagsFromString('--expose_gc');
const collect = runInNewContext('gc') as () => void;
/** 回收和它触发的清理都要让出几拍才跑。 */
const settle = async () => { for (let i = 0; i < 10; i++) { collect(); await new Promise(resolve => setTimeout(resolve, 10)); } };
const removed: string[] = [];
const archive = (name: string) => exportedBlob({ blob: new Blob([name]), size: name.length, dispose: async () => { removed.push(name); } } as any, true);

beforeEach(() => {
    vi.stubGlobal('Blob', NodeBlob);
    vi.stubGlobal('File', NodeFile);
    Object.assign(URL, { createObjectURL: () => 'blob:test', revokeObjectURL: () => undefined });
});
afterEach(() => { vi.unstubAllGlobals(); });

it('开始下载后没人再拿着归档，临时文件仍在；上一份可能还在写盘，再导出一次也不删；普通小文件不顶掉它们，第三份归档才删最早的', async () => {
    (() => { archive('never-handed-out'); })();
    await settle();
    expect(removed).toEqual(['never-handed-out']); // 没交出去的照常回收，说明这里量得到

    await (async () => { await shareOrDownloadBlob({ blob: archive('rescue'), fileName: 'rescue.zip' }); })();
    await shareOrDownloadBlob({ blob: new Blob(['card']), fileName: 'card.png' });
    await settle();
    expect(removed).toEqual(['never-handed-out']);

    await (async () => { await shareOrDownloadBlob({ blob: archive('next'), fileName: 'next.zip' }); })();
    await settle();
    expect(removed).toEqual(['never-handed-out']);

    await (async () => { await shareOrDownloadBlob({ blob: archive('third'), fileName: 'third.zip' }); })();
    await settle();
    expect(removed).toEqual(['never-handed-out', 'rescue']);
});

it('写在内存里的归档不占名额；表情包和系统备份各留各的', async () => {
    const memory = (name: string) => exportedBlob({ blob: new Blob([name]), size: name.length, dispose: async () => { removed.push(name); } } as any, false);
    removed.length = 0;
    const download = async (blob: Blob) => { await shareOrDownloadBlob({ blob, fileName: 'a.zip' }); };
    await (async () => { await download(archive('backup')); })();
    for (let i = 0; i < 3; i++) await (async () => { await download(memory('memory-' + i)); })();
    for (let i = 0; i < 3; i++) await (async () => {
        const pack = createBackupArchive();
        pack.file('stickers.json', '[]');
        await download(await pack.generateBlob());
    })();
    await settle();
    expect(removed).not.toContain('backup');
    expect(removed.filter(name => name.startsWith('memory'))).toEqual([]);
    expect(packs.removed).toBe(1); // 三个表情包留最近两个
});
