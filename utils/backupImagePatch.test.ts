import JSZip from 'jszip';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { isBackupImage, stripBackupImages } from './backupExport';
import { applyImagePatches, createPatchReport, fillImages, imagePatch, logPatchReport, pickImages } from './backupImagePatch';
import { openBackupZip } from './backupZipReader';
import { DB, openSpaceDB } from './db';
import { exportUserSpaces, importUserSpaces } from './userSpaceBackup';
import { commitSpaceRows, readSpaceRow, readSpaceStore } from './userSpaceData';

const [a, b, c] = ['QUFB', 'QkJC', 'Q0ND'].map(text => `data:image/png;base64,${text}`);

describe('哪些字符串算图片', () => {
    it.each([a, 'blobref:img_1', 'data:image/svg+xml,%3Csvg%3E', 'data:audio/mpeg;base64,QUJD', 'data:font/woff2;base64,QUJD',
        'data:application/octet-stream;base64,QUJD', 'data:application/font-woff;charset=utf-8;base64,QUJD'])('%s', value => {
        expect(isBackupImage(value)).toBe(true);
    });
    it.each(['data: 今天的数据', 'data:a/b 两类都要', 'data:text/html,<b>你好</b>', 'data:text/plain;base64,这里放内容', 'data:application/json,{}', 'data:image/png 是图片的类型'])('正文：%s', value => {
        expect(isBackupImage(value)).toBe(false);
        expect(stripBackupImages({ content: value })).toEqual({ content: value });
    });
});

describe('没有 id 的数组', () => {
    const saved = [{ who: '甲', image: a }, { who: '乙', image: b }, { who: '丙', image: c }];
    const blank = () => stripBackupImages(saved) as typeof saved;
    const skipped = (local: unknown) => { const skip = vi.fn(); return { filled: fillImages(local, pickImages(saved), skip), skips: skip.mock.calls.length }; };

    it('原样没动过的全部补回；数字和开关变了不影响', () => {
        expect(skipped(blank())).toEqual({ filled: saved, skips: 0 });
        expect(skipped(blank().map(item => ({ ...item, order: 1, pinned: true }))).skips).toBe(0);
    });
    it('删过元素、换过位置的按文字认回原来的元素', () => {
        const [first, second, third] = blank();
        expect(skipped([second, third])).toEqual({ filled: [saved[1], saved[2]], skips: 1 });
        expect(skipped([second, first, third])).toEqual({ filled: [saved[1], saved[0], saved[2]], skips: 0 });
    });
    it('改过文字的元素不填，其余照常', () => {
        const [first, second, third] = blank();
        expect(skipped([{ ...first, who: '改名' }, second, third])).toEqual({ filled: [{ ...first, who: '改名' }, saved[1], saved[2]], skips: 1 });
    });
    it('文字相同、认不出是哪一个的，挪动过就不填', () => {
        const twins = [{ who: '甲', image: a }, { who: '甲', image: b }, { who: '丙', image: c }], [first, , third] = stripBackupImages(twins);
        const skip = vi.fn(), local = [third, first];
        expect(fillImages(local, pickImages(twins), skip)).toEqual([twins[2], first]);
        expect(skip).toHaveBeenCalledTimes(2);
    });
    it('补丁里只有摘要，没有元素的文字', () => {
        expect(JSON.stringify(imagePatch('groups', 'id', { id: 'g', list: saved }))).not.toMatch(/甲|乙|丙/);
    });
});

describe('名字像身份的字段', () => {
    const restore = (saved: any[], change: (blank: any[]) => any[]) => {
        const skip = vi.fn(), local = change(stripBackupImages(saved));
        return { local, filled: fillImages(local, pickImages(saved), skip), skips: skip.mock.calls.length };
    };

    it.each(['id', 'assetId', '_imageId', 'hash', 'key', 'code'])('%s 里存的是图片：不当身份，换过顺序也回到原来的元素', field => {
        const saved = [{ [field]: 'blobref:img_1', name: '甲', image: a }, { [field]: b, name: '乙', image: 'blobref:img_2' }];
        expect(restore(saved, blank => blank)).toMatchObject({ filled: saved, skips: 0 });
        expect(restore(saved, blank => blank.reverse())).toMatchObject({ filled: [...saved].reverse(), skips: 0 });
        // 改过文字又换过顺序：认不出来，不填也不填错
        const lost = restore(saved, blank => blank.reverse().map(item => ({ ...item, name: item.name + '改' })));
        expect(lost).toMatchObject({ filled: lost.local, skips: 2 });
    });

    it('本机没有这个身份字段时用文字核对', () => {
        const saved = [{ slotId: 'a', name: '甲', image: a }, { slotId: 'b', name: '乙', image: b }];
        const without = (item: any) => { const { slotId: _slotId, ...rest } = item; return rest; };
        expect(restore(saved, blank => blank.reverse().map(without))).toMatchObject({ filled: saved.map(without).reverse(), skips: 0 });
        const renamed = restore(saved, blank => blank.reverse().map(item => ({ ...without(item), name: '改名' })));
        expect(renamed).toMatchObject({ filled: renamed.local, skips: 2 });
        // 没有文字可核对的也不按下标猜
        const bare = restore(saved.map(({ name: _name, ...item }) => item), blank => blank.reverse().map(without));
        expect(bare).toMatchObject({ filled: bare.local, skips: 2 });
    });
});

it('通话截图被单用户文字备份删掉、记成已过期的，补回时去掉标记；本机新拍的不动', () => {
    const images = pickImages({ metadata: { cameraSnapshotRef: 'blobref:img_1' } });
    expect(fillImages({ metadata: { cameraSnapshotExpired: true } }, images)).toEqual({ metadata: { cameraSnapshotRef: 'blobref:img_1' } });
    const taken = { metadata: { cameraSnapshotRef: 'blobref:img_2' } };
    expect(fillImages(taken, images)).toBe(taken);
});

describe('写库', () => {
    beforeEach(async () => {
        localStorage.clear();
        const db = await openSpaceDB('default');
        await commitSpaceRows(db, Object.fromEntries(Array.from(db.objectStoreNames).map(name => [name, []])), true);
    });
    afterEach(() => { vi.restoreAllMocks(); });
    const restore = async (zip: JSZip) => {
        const reader = await openBackupZip(await zip.generateAsync({ type: 'blob' }));
        await importUserSpaces(reader).finally(() => reader.close());
    };
    const packed = async (mode: 'text_only' | 'media_only') => JSZip.loadAsync(await (await exportUserSpaces(mode, 'current')).arrayBuffer());

    it('没填上的只汇总表名和数量', async () => {
        const db = await openSpaceDB('default'), report = createPatchReport();
        await commitSpaceRows(db, { groups: [{ id: 'g', name: '秘密群名', list: [{ image: '' }] }], characters: [] });
        const patches = [imagePatch('groups', 'id', { id: 'g', name: '秘密群名', list: [{ image: a }, { image: b }] })!, imagePatch('groups', 'id', { id: 'gone', avatar: a })!];
        await applyImagePatches(db, 'groups', patches, report);
        await applyImagePatches(db, 'characters', [imagePatch('characters', 'id', { id: 'x', avatar: a })!], report);
        await applyImagePatches(db, 'future', [{ store: 'future', key: 'x', images: a }], report);
        expect(report).toEqual({ skipped: { groups: 3, characters: 1, future: 1 }, missingCharacters: new Set(['x']) });
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
        logPatchReport(report);
        expect(warn).toHaveBeenCalledOnce();
        expect(warn.mock.calls[0][0]).toContain('groups 3 处、characters 1 处、future 1 处');
        expect(warn.mock.calls[0][0]).not.toContain('秘密');
        warn.mockClear();
        logPatchReport(createPatchReport());
        expect(warn).not.toHaveBeenCalled();
    });

    it('包里有这一版不认识或不走补丁的表时跳过它们，其余照常恢复', async () => {
        const db = await openSpaceDB('default');
        await commitSpaceRows(db, { groups: [{ id: 'g', avatar: a }] });
        const zip = await packed('media_only');
        const manifest = JSON.parse(await zip.file('user-spaces.json')!.async('string'));
        for (const store of ['memory_nodes', 'future_table', 'custom_apps']) {
            const path = `spaces/default/patch_${store}.0.json`;
            manifest.spaces[0].imagePatches.stores[store] = [path];
            zip.file(path, JSON.stringify([{ store, key: 'x', images: { a } }]));
        }
        zip.file('user-spaces.json', JSON.stringify(manifest));
        await commitSpaceRows(db, { groups: [{ id: 'g', avatar: '' }] });
        await restore(zip);
        expect(await readSpaceRow(db, 'groups', 'g')).toEqual({ id: 'g', avatar: a });
    });

    it('解不开的 data: 文字原样进出，不让整份导出失败', async () => {
        const db = await openSpaceDB('default');
        const messages = ['data:text/plain;base64,这里放内容', 'data:font/woff2;base64,截断'].map((content, id) => ({ id: id + 1, charId: 'c', role: 'user', type: 'text', timestamp: id, content }));
        await commitSpaceRows(db, { messages });
        const zip = await JSZip.loadAsync(await (await exportUserSpaces('full', 'current')).arrayBuffer());
        await commitSpaceRows(db, { messages: [] }, true);
        await restore(zip);
        expect(await readSpaceStore(db, 'messages')).toEqual(messages);
        const text = await packed('text_only');
        await restore(text);
        expect((await readSpaceStore(db, 'messages'))[0].content).toBe(messages[0].content);
    });

    it('没有补丁的旧单用户媒体包按编号合并日程、捏人部件和像素小屋，不清空本机后来新增的', async () => {
        const db = await openSpaceDB('default');
        const mine = { daily_schedule: [{ id: 'mine', note: '新日程' }], cc_custom_parts: [{ id: 'mine', src: b }], pixel_home_assets: [{ id: 'mine', src: b }], pixel_home_layouts: [{ charId: 'c', roomId: 'mine' }] };
        await commitSpaceRows(db, mine);
        await DB.importFullData({ collaborationBackupMode: 'media_only', mediaAssets: [], dailySchedules: [{ id: 'old', coverImage: a }], customCreatorParts: [{ id: 'old', src: a }],
            pixelHomeAssets: [{ id: 'old', src: a }], pixelHomeLayouts: [{ charId: 'c', roomId: 'old' }] } as any);
        for (const [store, rows] of Object.entries(mine)) {
            const after = await readSpaceStore(db, store);
            expect(after, store).toHaveLength(2);
            expect(after, store).toContainEqual(rows[0]);
        }
    });
});
