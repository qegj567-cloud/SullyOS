// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import JSZip from 'jszip';
import { AppID, type FullBackupData, type NovelBook } from '../types';
import { DB, type NovelUpdate } from './db';
import { appShortcutLaunch } from './appShortcutLaunch';
import NovelApp from '../apps/NovelApp';
import { assembleV2Backup, writeV2Backup } from '../test/fixtures/legacyBackupWriter';

const { useOS, toast, processImage } = vi.hoisted(() => ({ useOS: vi.fn(), toast: vi.fn(), processImage: vi.fn() }));
vi.mock('../context/OSContext', () => ({ useOS }));
vi.mock('@phosphor-icons/react', () => ({
    PencilSimple: () => null, Robot: () => null, MaskHappy: () => null,
    PenNib: () => null, Books: () => null, FolderOpen: () => null,
}));
vi.mock('./file', async importActual => ({ ...await importActual<typeof import('./file')>(), processImage }));
vi.mock('./context', () => ({ ContextBuilder: {} }));
vi.mock('./memoryPalace/pipeline', () => ({ injectMemoryPalace: vi.fn() }));

const book: NovelBook = {
    id: 'existing', title: '旧书', subtitle: '上卷', summary: '简介', coverStyle: 'midnight',
    worldSetting: '旧世界', coverImage: 'https://example.test/old.jpg', collaboratorIds: ['old-character'],
    protagonists: [{ id: 'a', name: '阿月', role: '主角', description: '' }],
    createdAt: 1, lastActiveAt: 2,
    segments: [
        { id: '1', type: 'story', role: 'writer', content: '已归档', authorId: 'user', timestamp: 1 },
        { id: '2', type: 'analysis', focus: 'chapter_summary', content: '第一章总结', authorId: 'system', timestamp: 2 },
        { id: '3', type: 'story', role: 'writer', content: '本章原文', authorId: 'user', timestamp: 3 },
    ],
};

let host: HTMLDivElement;
let root: Root;
let pending: Promise<void> | undefined;
const readBook = async () => (await DB.getAllNovels()).find(b => b.id === book.id)!;
const find = (selector: string) => host.querySelector<HTMLElement>(selector)!;
const click = async (label: string) => {
    const button = [...host.querySelectorAll('button')].find(el => el.textContent?.trim() === label);
    expect(button, label).toBeDefined();
    await act(async () => { button!.click(); await pending?.catch(() => {}); });
};
const type = async (selector: string, value: string) => {
    const input = find(selector);
    const setter = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(input), 'value')!.set!;
    await act(async () => { setter.call(input, value); input.dispatchEvent(new Event('input', { bubbles: true })); });
};

beforeEach(async () => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    pending = undefined;
    vi.clearAllMocks();
    await DB.saveNovel(book);
    host = document.createElement('div');
    document.body.append(host);
    root = createRoot(host);
    const initial = await readBook();
    useOS.mockReturnValue({ addToast: toast, characterGroups: [] });
    function App() {
        const [novels, setNovels] = React.useState([initial]);
        const updateNovel = (id: string, patch: NovelUpdate) => {
            pending = DB.updateNovel(id, patch).then(saved => setNovels([saved]));
            return pending;
        };
        const addNovel = (b: NovelBook) => pending = DB.saveNovel(b).then(() => setNovels([b, ...novels]));
        useOS.mockReturnValue({ novels, updateNovel, addNovel, characters: [], worldbooks: [], characterGroups: [], addToast: toast });
        return React.createElement(NovelApp);
    }
    await act(async () => root.render(React.createElement(App)));
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.restoreAllMocks(); });

describe('笔友会 · 编辑已有书稿', () => {
    it('从书架修改书名、链接封面和世界观，取消和保存均回到书架', async () => {
        await click('编辑设定');
        await type('[placeholder="书名"]', '取消改名');
        await click('取消');
        await click('编辑设定');
        expect((find('[placeholder="书名"]') as HTMLInputElement).value).toBe(book.title);
        await type('[placeholder="书名"]', '新书名');
        await type('[placeholder="粘贴图片链接..."]', 'https://example.test/new.jpg');
        await type('[placeholder="世界观设定..."]', '新世界');
        await click('保存');
        expect(find('h3').textContent).toBe('新书名');
        expect(await readBook()).toMatchObject({
            ...book, title: '新书名', worldSetting: '新世界', coverImage: 'https://example.test/new.jpg', lastActiveAt: expect.any(Number),
        });
    });

    it('正文修改后打开设定，保留新内容、历史章节和输入框里的草稿', async () => {
        await act(async () => find('h3').click());
        const paragraph = [...host.querySelectorAll('div')].find(el => el.textContent === '本章原文')!;
        await act(async () => { paragraph.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true })); });
        await click('编辑');
        await type('textarea:not([placeholder])', '改后的正文');
        await click('保存');
        await type('textarea[placeholder]', '这段还没发送');
        await act(async () => find('[title="编辑设定"]').click());
        await type('[placeholder="书名"]', '修改设定');
        await click('清除封面');
        await click('保存');
        expect(host.textContent).toContain('改后的正文');
        expect((find('textarea[placeholder]') as HTMLTextAreaElement).value).toBe('这段还没发送');
        expect(await readBook()).toMatchObject({
            title: '修改设定', coverImage: '', segments: [...book.segments.slice(0, 2), { ...book.segments[2], content: '改后的正文' }],
        });
    });

    it('封面上传期间不能提前保存，上传后清除旧图片链接', async () => {
        await click('编辑设定');
        let finish!: (data: string) => void;
        processImage.mockReturnValueOnce(new Promise(resolve => { finish = resolve; }));
        const input = find('input[type="file"]');
        Object.defineProperty(input, 'files', { value: [new File(['image'], 'cover.png')] });
        await act(async () => { input.dispatchEvent(new Event('change', { bubbles: true })); });
        expect(host.textContent).toContain('处理封面中');
        await act(async () => finish('data:image/png;base64,YQ=='));
        await click('保存');
        expect((await readBook()).coverImage).toBe('data:image/png;base64,YQ==');
    });

    it('异步续写与设定修改合并，迟到的保存不会恢复已删除书稿', async () => {
        const extra = { ...book.segments[2], id: '4', content: '续写' };
        await Promise.all([
            DB.updateNovel(book.id, b => ({ segments: [...b.segments, extra] })),
            DB.updateNovel(book.id, { worldSetting: '新设定' }),
        ]);
        expect(await readBook()).toMatchObject({ worldSetting: '新设定', segments: [...book.segments, extra] });
        await DB.deleteNovel(book.id);
        await expect(DB.updateNovel(book.id, { title: '已删除' })).rejects.toThrow('书稿已不存在');
        expect(await readBook()).toBeUndefined();
    });

    it('已有书稿编辑后通过整合备份 ZIP 恢复，保留封面、世界观和章节', async () => {
        const saved = await DB.updateNovel(book.id, { title: '备份书稿', worldSetting: '新设定', coverImage: 'data:image/png;base64,YQ==' });
        const zip = new JSZip();
        await writeV2Backup(zip, { novels: await DB.getAllNovels() }, { mode: 'full' });
        const loaded = await JSZip.loadAsync(await zip.generateAsync({ type: 'uint8array' }));
        const restored = await assembleV2Backup(loaded, JSON.parse(await loaded.file('manifest.json')!.async('string')));
        await DB.deleteNovel(book.id);
        expect(await readBook()).toBeUndefined();
        await DB.importFullData(restored as FullBackupData);
        expect(await readBook()).toEqual(saved);
    });

    it('空书名和存储失败都保留表单，修正后可重试', async () => {
        await click('编辑设定');
        await type('[placeholder="书名"]', '  ');
        await click('保存');
        expect(toast).toHaveBeenCalledWith('请输入标题', 'error');
        await type('[placeholder="书名"]', '重试书稿');
        vi.spyOn(DB, 'updateNovel').mockRejectedValueOnce(new Error('QuotaExceededError'));
        await click('保存');
        expect(toast).toHaveBeenCalledWith('书稿保存失败，请重试', 'error');
        expect((find('[placeholder="书名"]') as HTMLInputElement).value).toBe('重试书稿');
        expect(await readBook()).toEqual(book);
        await click('保存');
        expect((await readBook()).title).toBe('重试书稿');
    });

    it('编辑时切换快捷入口，新书不沿用之前的封面或设定', async () => {
        await click('编辑设定');
        await type('[placeholder="书名"]', '未保存');
        await act(async () => appShortcutLaunch.request({ appId: AppID.Novel, entryId: 'create' }));
        expect((find('[placeholder="书名"]') as HTMLInputElement).value).toBe('');
        await type('[placeholder="书名"]', '另一本');
        await click('保存');
        const created = (await DB.getAllNovels()).find(b => b.title === '另一本');
        expect(created).toMatchObject({ worldSetting: '', coverImage: '', protagonists: [], segments: [], collaboratorIds: [] });
        expect(await readBook()).toEqual(book);
        expect(find('[title="编辑设定"]').textContent).toContain('另一本');
    });
});
