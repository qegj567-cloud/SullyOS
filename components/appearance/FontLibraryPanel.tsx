import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Check, Trash } from '@phosphor-icons/react';
import type { AppearancePreset } from '../../types';
import type { ConfirmRequestOptions } from '../../hooks/useConfirmDialog';
import { collectFontUsage, deleteSavedFont, isSavedFontId, listSavedFonts, type FontUsage, type SavedFont } from '../../utils/fontLibrary';
import { DEFAULT_SUBTITLE_SETTINGS, exportSubtitleSettings, saveSubtitleSettings } from '../../utils/chatTranslationStyle';
import { formatBytes } from '../../utils/format';
import { trackEvent } from '../../utils/analytics';
import { fontBytesBucket, fontCountBucket, fontFailureReason } from '../../utils/fontLibraryAnalytics';

/**
 * 外观「全局字体」里的已导入字体列表：看每个字体多大、被谁用着，切换使用或删除。
 * 外观上传和字幕导入共用这一个字体库，删除时把引用它的设置退回默认（见 docs/font-library.md）。
 */
const FontLibraryPanel: React.FC<{
    currentFont?: string;
    presets: AppearancePreset[];
    characters: ReadonlyArray<{ id: string; name: string }>;
    /** 外观页上传成功后加一，触发重新读取列表。 */
    refreshKey: number;
    onUse: (fontId: string) => Promise<void>;
    onCurrentDeleted: () => Promise<void>;
    requestConfirm: (req: ConfirmRequestOptions) => Promise<boolean>;
    addToast: (message: string, type?: 'success' | 'error' | 'info') => void;
    /** 这次打开外观是从哪来的：设置「使用情况」页里存储用量面板的「管理」会带 'storage'。只用于统计。 */
    entry?: 'appearance' | 'storage';
}> = ({ currentFont, presets, characters, refreshKey, onUse, onCurrentDeleted, requestConfirm, addToast, entry = 'appearance' }) => {
    const [fonts, setFonts] = useState<SavedFont[] | null>(null);
    const [busyId, setBusyId] = useState<string | null>(null);
    // 入口可能在列表读完前才由快捷跳转改过来，读完时取最新值；每次挂载只报一次「查看」。
    const entryRef = useRef(entry); entryRef.current = entry;
    const viewReported = useRef(false);

    const reload = useCallback(async () => {
        try {
            const list = await listSavedFonts();
            setFonts(list);
            if (!viewReported.current) {
                viewReported.current = true;
                trackEvent('查看已导入字体', {
                    入口: entryRef.current === 'storage' ? '存储用量' : '外观',
                    字体数: fontCountBucket(list.length),
                    总大小: fontBytesBucket(list.reduce((sum, font) => sum + (font.bytes || 0), 0)),
                });
            }
        }
        catch { setFonts([]); addToast('已导入字体读取失败，请稍后重试', 'error'); }
    }, [addToast]);
    useEffect(() => { void reload(); }, [reload, refreshKey]);

    const usageOf = (id: string): FontUsage => collectFontUsage(id, { themeFont: currentFont, presets, subtitles: exportSubtitleSettings() });
    const nameOf = (charId: string) => characters.find(character => character.id === charId)?.name || '已删除的角色';

    const handleUse = async (font: SavedFont) => {
        setBusyId(font.id);
        try {
            await onUse(font.id);
            trackEvent('管理已导入字体', { 操作: '应用', 结果: '成功' });
            addToast(`已换成「${font.name}」`, 'success');
        } catch (error) {
            trackEvent('管理已导入字体', { 操作: '应用', 结果: '失败', 原因: fontFailureReason(error) });
            addToast('字体切换失败，请重试', 'error');
        }
        finally { setBusyId(null); }
    };

    const handleDelete = async (font: SavedFont) => {
        const usage = usageOf(font.id);
        const referenced = usage.appearance || usage.subtitleCharIds.length > 0 || usage.presetNames.length > 0 ? '有' : '无';
        const effects = [
            usage.appearance ? '外观正在使用该字体，删除后将恢复为默认字体。' : '',
            usage.subtitleCharIds.length ? `${usage.subtitleCharIds.map(nameOf).join('、')}的外挂字幕正在使用该字体，删除后将恢复为圆体。` : '',
            usage.presetNames.length ? `外观预设「${usage.presetNames.join('」「')}」包含该字体，之后应用这些预设时将使用默认字体。` : '',
        ].filter(Boolean);
        const ok = await requestConfirm({
            title: `删除字体「${font.name}」？`,
            message: <>
                <p>字体文件将从本机删除，之后的备份不再包含该字体。如需再次使用，请重新上传。</p>
                {effects.map(text => <p key={text} className="mt-2">{text}</p>)}
            </>,
            confirmText: '删除',
            variant: 'danger',
        });
        if (!ok) { trackEvent('管理已导入字体', { 操作: '删除', 结果: '取消', 引用: referenced }); return; }
        setBusyId(font.id);
        try {
            // 先删文件再改引用：删除失败时什么都没变；改引用失败也只是指向一个不存在的字体，显示时自动回落默认。
            try { await deleteSavedFont(font.id); }
            catch (error) {
                trackEvent('管理已导入字体', { 操作: '删除', 结果: '失败', 原因: fontFailureReason(error), 引用: referenced });
                addToast('删除失败，字体仍然保留', 'error');
                return;
            }
            trackEvent('管理已导入字体', { 操作: '删除', 结果: '成功', 引用: referenced });
            try {
                const subtitles = exportSubtitleSettings();
                for (const charId of usage.subtitleCharIds) {
                    const { fontId: _drop, ...rest } = subtitles[charId] || DEFAULT_SUBTITLE_SETTINGS;
                    saveSubtitleSettings(charId, { ...rest, font: DEFAULT_SUBTITLE_SETTINGS.font });
                }
                if (usage.appearance) await onCurrentDeleted();
                addToast(`已删除「${font.name}」`, 'success');
            } catch {
                addToast(`已删除「${font.name}」，但部分设置未能恢复默认，显示时将自动使用默认字体`, 'info');
            }
        }
        finally { setBusyId(null); void reload(); }
    };

    if (!fonts) return null;
    const currentMissing = isSavedFontId(currentFont) && !fonts.some(font => font.id === currentFont);
    const totalBytes = fonts.reduce((sum, font) => sum + (font.bytes || 0), 0);
    return (
        <div className="mt-3">
            {currentMissing && (
                <p className="text-xs text-amber-700 bg-amber-50 rounded-lg px-3 py-2 mb-2">
                    本机缺少当前外观字体的文件（例如仅恢复了纯文字备份），目前使用默认字体。重新上传字体或导入包含媒体的备份即可恢复。
                </p>
            )}
            {fonts.length > 0 && (
                <>
                    <div className="flex items-baseline justify-between text-xs text-slate-500 mb-1.5 px-1">
                        <span>已导入的字体</span>
                        <span className="tabular-nums text-slate-500">{fonts.length} 个{totalBytes ? ` · ${formatBytes(totalBytes)}` : ''}</span>
                    </div>
                    <ul className="divide-y divide-slate-100 border-t border-slate-100">
                        {fonts.map(font => {
                            const usage = usageOf(font.id);
                            const tags = [
                                usage.appearance ? '外观在用' : '',
                                usage.subtitleCharIds.length ? `${usage.subtitleCharIds.length} 个角色的字幕` : '',
                                usage.presetNames.length ? `${usage.presetNames.length} 套预设` : '',
                            ].filter(Boolean);
                            const busy = busyId === font.id;
                            return (
                                <li key={font.id} className="flex items-center gap-2 px-1 py-2">
                                    <div className="min-w-0 flex-1">
                                        <div className="text-xs font-medium text-slate-700 truncate">{font.name}</div>
                                        <div className="text-[11px] text-slate-500 truncate">{[formatBytes(font.bytes), ...tags].filter(Boolean).join(' · ')}</div>
                                    </div>
                                    {usage.appearance ? (
                                        <span className="flex items-center gap-1 text-[11px] text-primary-text font-bold px-2"><Check size={12} weight="bold" />使用中</span>
                                    ) : (
                                        <button type="button" disabled={busyId !== null} onClick={() => void handleUse(font)}
                                            className="text-xs font-bold text-slate-600 bg-slate-100 rounded-lg px-2.5 py-1 disabled:opacity-50">使用</button>
                                    )}
                                    <button type="button" disabled={busyId !== null} onClick={() => void handleDelete(font)} aria-label={`删除字体 ${font.name}`}
                                        className="relative before:absolute before:-inset-[7px] before:content-[''] p-1.5 text-red-600 rounded-lg hover:bg-red-50 disabled:opacity-50">
                                        {busy ? <span className="text-[11px]">…</span> : <Trash size={14} />}
                                    </button>
                                </li>
                            );
                        })}
                    </ul>
                </>
            )}
        </div>
    );
};

export default FontLibraryPanel;
