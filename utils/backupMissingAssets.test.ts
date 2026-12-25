// @vitest-environment jsdom
import { expect, it } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { act, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { BackupMissingAssetsNotice, RestoreDamagedAssetsStartupNotice } from '../components/BackupMissingAssetsNotice';
import { readRestoreDamagedAssets, RESTORE_DAMAGED_ASSETS_KEY, saveRestoreDamagedAssets } from './backupImportPolicy';
import { backupAssetField, recordMissingBackupAsset, writeMissingBackupAssets, type BackupMissingAsset } from './backupMissingAssets';

/** 与外壳同样的用法：启动时读一次清单，关掉后清空。 */
function Notice({ blocked }: { blocked: boolean }) {
    const [damaged, setDamaged] = useState(readRestoreDamagedAssets);
    return createElement(RestoreDamagedAssetsStartupNotice, { damaged, blocked, onClose: () => setDamaged(null) });
}

it('bounds repeated reference locations while retaining every missing asset', () => {
    const items = new Map<string, BackupMissingAsset>();
    for (let index = 0; index < 20; index++) recordMissingBackupAsset(items, 'one', `位置 ${index}`);
    recordMissingBackupAsset(items, 'two'); recordMissingBackupAsset(items, 'one', '位置 0');
    expect(items.size).toBe(2);
    expect(items.get('one')).toEqual({ id: 'one', locations: ['位置 0', '位置 1', '位置 2', '位置 3', '位置 4'], moreLocations: true });
    const files = new Map<string, string | Uint8Array>();
    writeMissingBackupAssets({ file: (name, data) => { files.set(name, data); } }, [...items.values()]);
    expect(files.get('缺失素材清单.txt')).toContain('2 份');
    expect(files.get('缺失素材清单.txt')).toContain('此导出路径未记录具体位置');
    expect(JSON.parse(String(files.get('diagnostics/missing-assets.json'))).items).toHaveLength(2);
});

it('handles unknown field names without reading inherited object properties', () => {
    expect(backupAssetField('avatar')).toBe('头像');
    expect(backupAssetField('constructor')).toBe('constructor');
    expect(backupAssetField('__proto__')).toBe('__proto__');
});

it('marks damaged files apart from missing ones in the list file and on screen', () => {
    const items: BackupMissingAsset[] = [{ id: 'img_missing', locations: [] }, { id: 'img_damaged', locations: [], reason: 'damaged' }];
    const files = new Map<string, string | Uint8Array>();
    writeMissingBackupAssets({ file: (name, data) => { files.set(name, data); } }, items);
    const text = String(files.get('缺失素材清单.txt'));
    expect(text).toContain('素材：img_damaged（文件损坏）');
    expect(text).toContain('素材：img_missing\n');
    expect(JSON.parse(String(files.get('diagnostics/missing-assets.json'))).items[1].reason).toBe('damaged');
    const html = renderToStaticMarkup(createElement(BackupMissingAssetsNotice, { items }));
    expect(html).toContain('img_damaged</span>（文件损坏）');
    expect(html).not.toContain('img_missing</span>（文件损坏）');
});

it('shows the restore notice once after start when a list was stored, and clears the stored list as it appears', async () => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    const mount = async (blocked: boolean) => {
        const host = document.createElement('div'); document.body.append(host);
        const root = createRoot(host);
        await act(async () => root.render(createElement(Notice, { blocked })));
        return { host, root, rerender: (next: boolean) => act(async () => root.render(createElement(Notice, { blocked: next }))) };
    };

    localStorage.removeItem(RESTORE_DAMAGED_ASSETS_KEY);
    const empty = await mount(false);
    expect(empty.host.querySelector('[role="dialog"]')).toBeNull();
    await act(async () => empty.root.unmount());

    const items: BackupMissingAsset[] = Array.from({ length: 3 }, (_, i) => ({ id: `img_${i}`, locations: [], reason: 'damaged' }));
    saveRestoreDamagedAssets(items);
    // 别的启动提示还开着时先不弹，清单也还留着。
    const view = await mount(true);
    expect(view.host.querySelector('[role="dialog"]')).toBeNull();
    expect(localStorage.getItem(RESTORE_DAMAGED_ASSETS_KEY)).not.toBeNull();
    await view.rerender(false);
    const dialog = view.host.querySelector('[role="dialog"]')!;
    expect(dialog.textContent).toContain('恢复完成');
    expect(dialog.textContent).toContain('有 3 份图片与素材已损坏，已跳过');
    expect(dialog.textContent).toContain('img_0（文件损坏）');
    expect(localStorage.getItem(RESTORE_DAMAGED_ASSETS_KEY)).toBeNull();
    await act(async () => Array.from(dialog.querySelectorAll('button')).find(node => node.textContent === '知道了')!.click());
    expect(view.host.querySelector('[role="dialog"]')).toBeNull();
    await act(async () => view.root.unmount());

    // 下一次启动不再弹。
    const next = await mount(false);
    expect(next.host.querySelector('[role="dialog"]')).toBeNull();
    await act(async () => next.root.unmount());
});

it('says which kinds of files a restore skipped and whether the local copies were kept', () => {
    const damaged = (id: string, detail: Partial<BackupMissingAsset> = {}): BackupMissingAsset => ({ id, locations: [], reason: 'damaged', ...detail });
    const show = (items: BackupMissingAsset[], total = items.length) => {
        saveRestoreDamagedAssets(items);
        const saved = readRestoreDamagedAssets()!;
        localStorage.removeItem(RESTORE_DAMAGED_ASSETS_KEY);
        return renderToStaticMarkup(createElement(BackupMissingAssetsNotice, { items: saved.items, total, context: 'restore' })).replace(/<[^>]+>/g, '');
    };
    const song = show([damaged('acestep_1', { kind: 'audio', kept: true })]);
    expect(song).toContain('有 1 份歌曲与录音已损坏，已跳过；其余数据已恢复。本机原有的内容已保留。');
    expect(song).toContain('acestep_1（文件损坏，已保留本机原有内容）');
    expect(show([damaged('collaboration:1', { kind: 'attachment' })])).toContain('有 1 份协同附件已损坏，已跳过；其余数据已恢复。这些文件无法从此备份恢复。');
    const mixed = show([damaged('img_1'), damaged('acestep_1', { kind: 'audio', kept: true }), damaged('collaboration:1', { kind: 'attachment' })]);
    expect(mixed).toContain('有 3 份文件已损坏，已跳过（图片与素材 1 份、歌曲与录音 1 份、协同附件 1 份）');
    expect(mixed).toContain('其中 1 份保留了本机原有的内容，其余无法从此备份恢复');
    for (const text of [song, mixed]) expect(text).not.toContain('显示为空');
    expect(song).not.toContain('图片');
    // 清单只留了一部分时不列各类份数。
    expect(show([damaged('img_1')], 300)).toContain('有 300 份文件已损坏，已跳过；');
});

it('tells how many characters and users of a media archive had no match on this device', async () => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    const show = async () => {
        const host = document.createElement('div'); document.body.append(host);
        const root = createRoot(host);
        await act(async () => root.render(createElement(Notice, { blocked: false })));
        const text = host.querySelector('[role="dialog"]')?.textContent ?? null;
        await act(async () => root.unmount());
        return text;
    };
    saveRestoreDamagedAssets([], localStorage, [], { characters: 0, users: 0 });
    expect(await show()).toBeNull();
    saveRestoreDamagedAssets([], localStorage, [], { characters: 3, users: 0 });
    const characters = await show();
    expect(characters).toContain('有 3 个角色与本机角色不对应，相关图片未恢复');
    expect(characters).not.toContain('个用户');
    expect(characters).toContain('请使用同一时间导出的文字备份与媒体备份');
    saveRestoreDamagedAssets([], localStorage, [], { characters: 0, users: 2 });
    const users = await show();
    expect(users).toContain('有 2 个用户不在本机，已跳过');
    expect(users).not.toContain('请使用'); // 只有用户被跳过时没有要用户补做的事
    saveRestoreDamagedAssets([], localStorage, [], { characters: 2, users: 1 });
    expect(await show()).toContain('有 1 个用户不在本机，已跳过');
    expect(localStorage.getItem(RESTORE_DAMAGED_ASSETS_KEY)).toBeNull();
});

it('lists the kinds of settings whose keys were not filled in', () => {
    saveRestoreDamagedAssets([], localStorage, [], undefined, ['模型接口', '云端备份']);
    const text = renderToStaticMarkup(createElement(Notice, { blocked: false }));
    localStorage.removeItem(RESTORE_DAMAGED_ASSETS_KEY);
    expect(text).toContain('部分服务的地址与本机不同，密钥未填入，请重新填写。');
    expect(text).toContain('涉及的设置：模型接口、云端备份。');
});

it('names the custom apps a restore left out because this version is too old', async () => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    saveRestoreDamagedAssets([], localStorage, ['邮件', '记账本']);
    const host = document.createElement('div'); document.body.append(host);
    const root = createRoot(host);
    await act(async () => root.render(createElement(Notice, { blocked: false })));
    const text = host.querySelector('[role="dialog"]')!.textContent;
    expect(text).toContain('有 2 个自定义 App 未恢复');
    expect(text).toContain('邮件、记账本');
    expect(text).not.toContain('已损坏');
    expect(localStorage.getItem(RESTORE_DAMAGED_ASSETS_KEY)).toBeNull();
    await act(async () => root.unmount());
});
