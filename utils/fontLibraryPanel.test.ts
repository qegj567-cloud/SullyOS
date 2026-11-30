// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { beforeEach, expect, it, vi } from 'vitest';
import FontLibraryPanel from '../components/appearance/FontLibraryPanel';
import { trackEvent } from './analytics';
import { deleteSavedFont, listSavedFonts } from './fontLibrary';
import { DEFAULT_SUBTITLE_SETTINGS, readSubtitleSettings, saveSubtitleSettings } from './chatTranslationStyle';

vi.mock('./analytics', () => ({ trackEvent: vi.fn() }));
vi.mock('./fontLibrary', async importOriginal => ({
    ...(await importOriginal<typeof import('./fontLibrary')>()),
    listSavedFonts: vi.fn(),
    deleteSavedFont: vi.fn(),
}));

const FONT = { id: 'font_library_' + 'a'.repeat(64), name: '私人字体名', bytes: 15 * 1024 * 1024 };
const OTHER = { id: 'font_library_' + 'b'.repeat(64), name: '另一个', bytes: 1024 };
beforeEach(() => {
    localStorage.clear();
    vi.mocked(trackEvent).mockClear();
    vi.mocked(listSavedFonts).mockResolvedValue([FONT, OTHER]);
    vi.mocked(deleteSavedFont).mockResolvedValue();
});

it('deletes only after confirmation, resets the settings that used the font and reports fixed values only', async () => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    saveSubtitleSettings('role', { ...DEFAULT_SUBTITLE_SETTINGS, font: 'custom', fontId: FONT.id });
    const host = document.createElement('div');
    const root = createRoot(host);
    const requestConfirm = vi.fn().mockResolvedValueOnce(false).mockResolvedValue(true);
    const onCurrentDeleted = vi.fn().mockResolvedValue(undefined);
    try {
        await act(async () => root.render(React.createElement(FontLibraryPanel, {
            currentFont: FONT.id, presets: [], characters: [{ id: 'role', name: '小鱼' }], refreshKey: 0,
            onUse: vi.fn(), onCurrentDeleted, requestConfirm, addToast: vi.fn(),
        })));
        expect(host.textContent).toContain('2 个');
        expect(host.textContent).toContain('外观在用');
        const remove = () => host.querySelector<HTMLButtonElement>(`button[aria-label="删除字体 ${FONT.name}"]`)!;

        await act(async () => remove().click());
        expect(deleteSavedFont).not.toHaveBeenCalled();

        await act(async () => remove().click());
        const message = requestConfirm.mock.calls[1][0];
        expect(JSON.stringify(message.message.props)).toContain('小鱼');
        expect(deleteSavedFont).toHaveBeenCalledWith(FONT.id);
        expect(onCurrentDeleted).toHaveBeenCalled();
        expect(readSubtitleSettings('role')).toEqual({ ...DEFAULT_SUBTITLE_SETTINGS });
        expect(vi.mocked(trackEvent).mock.calls).toEqual([
            ['查看已导入字体', { 入口: '外观', 字体数: '2-3', 总大小: '10-50MB' }],
            ['管理已导入字体', { 操作: '删除', 结果: '取消', 引用: '有' }],
            ['管理已导入字体', { 操作: '删除', 结果: '成功', 引用: '有' }],
        ]);
        expect(JSON.stringify(vi.mocked(trackEvent).mock.calls)).not.toContain(FONT.name);
    } finally {
        await act(async () => root.unmount());
    }
});

it('reports a failed delete with a fixed reason and leaves the settings alone', async () => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    saveSubtitleSettings('role', { ...DEFAULT_SUBTITLE_SETTINGS, font: 'custom', fontId: FONT.id });
    vi.mocked(deleteSavedFont).mockRejectedValueOnce(new DOMException('private detail', 'QuotaExceededError'));
    const host = document.createElement('div');
    const root = createRoot(host);
    const onCurrentDeleted = vi.fn();
    try {
        await act(async () => root.render(React.createElement(FontLibraryPanel, {
            currentFont: FONT.id, presets: [], characters: [], refreshKey: 0, entry: 'storage',
            onUse: vi.fn(), onCurrentDeleted, requestConfirm: vi.fn().mockResolvedValue(true), addToast: vi.fn(),
        })));
        await act(async () => host.querySelector<HTMLButtonElement>(`button[aria-label="删除字体 ${FONT.name}"]`)!.click());
        expect(onCurrentDeleted).not.toHaveBeenCalled();
        expect(readSubtitleSettings('role').fontId).toBe(FONT.id);
        expect(vi.mocked(trackEvent).mock.calls).toEqual([
            ['查看已导入字体', { 入口: '存储用量', 字体数: '2-3', 总大小: '10-50MB' }],
            ['管理已导入字体', { 操作: '删除', 结果: '失败', 原因: '空间不足', 引用: '有' }],
        ]);
    } finally {
        await act(async () => root.unmount());
    }
});
