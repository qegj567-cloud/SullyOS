import { beforeEach, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import JSZip from 'jszip';
import { DB, openSpaceDB } from './db';
import { commitSpaceRows } from './userSpaceData';
import { saveUserSpaces } from './userSpaces';
import { exportUserSpaces, importUserSpaces } from './userSpaceBackup';
import { isActivityTextAsset } from './activityBackup';
import { appearanceFontCss, collectFontUsage, cssQuotedUrl, deleteSavedFont, isFontLibraryAsset, listSavedFonts, readSavedFont, rememberFontDataUrl, savedFontDataUrl, savedFontObjectUrl, toSavedFontRef } from './fontLibrary';
import { readSubtitleSettings, saveSubtitleSettings, DEFAULT_SUBTITLE_SETTINGS } from './chatTranslationStyle';
import { migrateAppearancePresetBlobRefs } from './blobRef';
import { categoryOfAssetKey } from './storageStats';
import { readLegacyFullData } from '../test/fixtures/legacyBackupWriter';
import { assembleV2Backup, exportActivityTextAsset, writeV2Backup } from '../test/fixtures/legacyBackupWriter';

const base64 = readFileSync(new URL('../assets/fonts/subtitle-rounded-bold.woff2', import.meta.url)).toString('base64');
const source = 'data:font/woff2;base64,' + base64;
const resetSpace = async () => commitSpaceRows(await openSpaceDB('default'), { assets: [] }, true);
const fileCount = async () => (await DB.listAssetKeys('font_library_')).filter(id => id !== 'font_library_index_v1').length;
beforeEach(async () => {
    localStorage.clear(); saveUserSpaces([{ id: 'default', name: '测试' }]);
    await resetSpace();
});

it('外观字体的地址拼进 CSS 时带不进别的规则，正常地址不变', () => {
    for (const url of [source, 'https://font.example/a.woff2?v=1&x=%20#f', 'blob:https://app.example/1-2']) expect(cssQuotedUrl(url)).toBe(url);
    expect(cssQuotedUrl("x')} html{display:none} .a{b:url('")).toBe('x%27%29} html{display:none} .a{b:url%28%27');
    expect(cssQuotedUrl('a\\\n"')).toBe('a%5C%0A%22');
    expect(cssQuotedUrl(["x')}"] as any)).toBe('x%27%29}');
    expect(appearanceFontCss("x')} html{display:none} .a{b:url('")).toContain("src: url('x%27%29} html{display:none} .a{b:url%28%27');");
    expect(readFileSync('context/OSContext.tsx', 'utf8')).toContain('style.textContent = appearanceFontCss(fontData);');
});

it('deduplicates the same imported file and persists only its ID in subtitle preferences', async () => {
    const [a, b] = await Promise.all([rememberFontDataUrl(source, '我的字体'), rememberFontDataUrl(source, '重命名文件')]);
    expect(a.id).toBe(b.id); expect(await listSavedFonts()).toHaveLength(1);
    saveSubtitleSettings('role', { ...DEFAULT_SUBTITLE_SETTINGS, font: 'custom', fontId: a.id });
    expect(localStorage.getItem('chat_translate_subtitle_role')).not.toContain(base64.slice(0, 50));
    expect((await readSavedFont(a.id))?.base64).toBe(base64);
    expect(a.bytes).toBe(Buffer.from(base64, 'base64').byteLength);
});

it('restores font bytes and selection through a multi-space full ZIP', async () => {
    const font = await rememberFontDataUrl(source, '我的字体');
    saveSubtitleSettings('role', { ...DEFAULT_SUBTITLE_SETTINGS, font: 'custom', fontId: font.id });
    const zip = await JSZip.loadAsync(await (await exportUserSpaces('full', 'current')).arrayBuffer());
    localStorage.clear(); await resetSpace();
    await importUserSpaces(zip);
    expect(readSubtitleSettings('role').fontId).toBe(font.id);
    expect((await readSavedFont(font.id))?.base64).toBe(base64);
    expect(await listSavedFonts()).toEqual([font]);
});

// 回归守卫：字体曾被当成「活动文字」塞进纯文字备份，经常换字体的用户文字包被撑到上百 MB。
it('keeps font files out of multi-space text ZIPs and brings them back with the media ZIP', async () => {
    const font = await rememberFontDataUrl(source, '我的字体');
    saveSubtitleSettings('role', { ...DEFAULT_SUBTITLE_SETTINGS, font: 'custom', fontId: font.id });
    const textZip = await JSZip.loadAsync(await (await exportUserSpaces('text_only', 'current')).arrayBuffer());
    const textPayload = (await Promise.all(Object.values(textZip.files).filter(f => !f.dir).map(f => f.async('string')))).join('\n');
    expect(textPayload).not.toContain(base64.slice(0, 200));
    const mediaZip = await JSZip.loadAsync(await (await exportUserSpaces('media_only', 'current')).arrayBuffer());

    localStorage.clear(); await resetSpace();
    await importUserSpaces(textZip);
    // 文字包只带设置：字体编号还在，文件要等媒体包。
    expect(readSubtitleSettings('role').fontId).toBe(font.id);
    expect(await readSavedFont(font.id)).toBeNull();
    await importUserSpaces(mediaZip);
    expect((await readSavedFont(font.id))?.base64).toBe(base64);
    expect(await listSavedFonts()).toEqual([font]);
});

it('single-user text backup leaves fonts out and does not touch fonts already on this device', async () => {
    const font = await rememberFontDataUrl(source, '我的字体');
    expect(isActivityTextAsset(font.id)).toBe(false);
    const exported = await readLegacyFullData();
    const activityTextAssets = exported.assets!.map(exportActivityTextAsset).filter(Boolean);
    expect(activityTextAssets.some(asset => isFontLibraryAsset(asset!.id))).toBe(false);
    const zip = new JSZip();
    const manifest = await writeV2Backup(zip as any, { activityTextAssets }, { mode: 'text_only' });
    await DB.importFullData(await assembleV2Backup(await JSZip.loadAsync(await zip.generateAsync({ type: 'uint8array' })) as any, manifest) as any);
    expect((await readSavedFont(font.id))?.base64).toBe(base64);
});

it('still restores fonts from old text backups that carried them in the activity text section', async () => {
    const font = await rememberFontDataUrl(source, '我的字体');
    const legacyRows = (await readLegacyFullData()).assets!.filter(asset => isFontLibraryAsset(asset.id)) as { id: string; data: string }[];
    await resetSpace();
    const zip = new JSZip();
    const manifest = await writeV2Backup(zip as any, { activityTextAssets: legacyRows }, { mode: 'text_only' });
    await DB.importFullData(await assembleV2Backup(await JSZip.loadAsync(await zip.generateAsync({ type: 'uint8array' })) as any, manifest) as any);
    expect((await readSavedFont(font.id))?.base64).toBe(base64);
    expect((await listSavedFonts()).map(row => row.id)).toEqual([font.id]);
});

it('deletes the file and its index entry together', async () => {
    const font = await rememberFontDataUrl(source, '我的字体');
    await deleteSavedFont(font.id);
    expect(await readSavedFont(font.id)).toBeNull();
    expect(await listSavedFonts()).toEqual([]);
    expect(await fileCount()).toBe(0);
});

it('rebuilds the list from the files actually on this device when the index is stale', async () => {
    const font = await rememberFontDataUrl(source, '我的字体');
    // 媒体包恢复会把备份里的旧索引原样盖过来：这里模拟索引漏了一个文件、又多了一个已经不存在的条目。
    const ghost = 'font_library_' + 'f'.repeat(64);
    await DB.saveAsset('font_library_index_v1', JSON.stringify([{ id: ghost, name: '早就删了' }]));
    expect(await listSavedFonts()).toEqual([font]);
    expect(JSON.parse((await DB.getAsset('font_library_index_v1'))!)).toEqual([font]);
});

it('invalid source never overwrites the existing font library', async () => {
    const font = await rememberFontDataUrl(source, '我的字体');
    await expect(rememberFontDataUrl('https://example.invalid/font.woff2', 'bad')).rejects.toThrow();
    expect(await listSavedFonts()).toEqual([font]);
});

it('reports every place that still uses a font', async () => {
    const font = await rememberFontDataUrl(source, '我的字体');
    const usage = collectFontUsage(font.id, {
        themeFont: font.id,
        presets: [{ name: '春日', theme: { customFont: font.id } }, { name: '无字体', theme: {} }],
        subtitles: { a: { font: 'custom', fontId: font.id }, b: { font: 'rounded', fontId: font.id }, c: { font: 'custom' } },
    });
    expect(usage).toEqual({ appearance: true, presetNames: ['春日'], subtitleCharIds: ['a'] });
});

it('stores appearance fonts as library IDs and inlines them again for single-file sharing', async () => {
    const id = await toSavedFontRef(source, '外观字体');
    expect(id).toMatch(/^font_library_[a-f0-9]{64}$/);
    expect(await toSavedFontRef('https://example.com/a.woff2', 'x')).toBe('https://example.com/a.woff2');
    expect(await savedFontDataUrl(id!)).toBe(source);

    const preset = await migrateAppearancePresetBlobRefs({ id: 'ap_1', name: '春日', createdAt: 1, theme: { customFont: source } } as any);
    expect(preset.theme.customFont).toBe(id);
    expect(await fileCount()).toBe(1);
});

it('lists the font library as its own storage row', () => {
    expect(categoryOfAssetKey('font_library_' + 'a'.repeat(64))).toBe('fonts');
    expect(categoryOfAssetKey('font_library_index_v1')).toBe('fonts');
});

it.each(['single', 'spaces'] as const)('restores appearance font bytes from a %s media ZIP and keeps local fonts selectable', async format => {
    const font = await rememberFontDataUrl(source, '媒体包字体');
    localStorage.setItem('os_theme', JSON.stringify({ customFont: font.id }));

    let restore: () => Promise<unknown>;
    if (format === 'spaces') {
        const zip = await JSZip.loadAsync(await (await exportUserSpaces('media_only', 'all')).arrayBuffer());
        restore = () => importUserSpaces(zip);
    } else {
        const { assets } = await readLegacyFullData();
        const writer = new JSZip();
        const manifest = await writeV2Backup(writer, { assets, collaborationBackupMode: 'media_only' }, { mode: 'media_only' });
        const zip = await JSZip.loadAsync(await writer.generateAsync({ type: 'uint8array' }));
        restore = async () => DB.importFullData(await assembleV2Backup(zip, manifest) as any);
    }
    await commitSpaceRows(await openSpaceDB('default'), { assets: [] }, true);
    const local = await rememberFontDataUrl('data:font/woff2;base64,AQID', '本机已有字体');
    await restore();
    await restore();
    expect(await listSavedFonts()).toEqual(expect.arrayContaining([font, local]));
    expect(await listSavedFonts()).toHaveLength(2);
    const id = JSON.parse(localStorage.getItem('os_theme')!).customFont;
    const url = await savedFontObjectUrl(id);
    expect(url).toMatch(/^blob:/);
    try {
        expect(Buffer.from(await (await fetch(url!)).arrayBuffer()).toString('base64')).toBe(base64);
    } finally {
        URL.revokeObjectURL(url!);
    }
});
