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
            usage.appearance ? '外观正在用它，删除后换回默认字体。' : '',
            usage.subtitleCharIds.length ? `${usage.subtitleCharIds.map(nameOf).join('、')}的外挂字幕在用它，删除后换回圆体。` : '',
            usage.presetNames.length ? `外观预设「${usage.presetNames.join('」「')}」带着这个字体，之后应用这些预设时会用默认字体。` : '',
        ].filter(Boolean);
        const ok = await requestConfirm({
            title: `删除字体「${font.name}」？`,
            message: <>
                <p>字体文件会从本机删除，之后的备份里也不再带它。想再用需要重新上传。</p>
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
                addToast(`已删除「${font.name}」，但有设置没能换回默认，显示时会自动用默认字体`, 'info');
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
                <p className="text-[11px] text-amber-600 bg-amber-50 rounded-lg px-3 py-2 mb-2">
                    当前外观字体的文件不在本机（比如只恢复了纯文字备份），现在用的是默认字体。重新上传，或者导入带媒体的备份就能恢复。
                </p>
            )}
            {fonts.length > 0 && (
                <>
                    <div className="flex items-baseline justify-between text-xs text-slate-500 mb-1.5 px-1">
                        <span>已导入的字体</span>
                        <span className="tabular-nums text-slate-400">{fonts.length} 个{totalBytes ? ` · ${formatBytes(totalBytes)}` : ''}</span>
                    </div>
                    <ul className="divide-y divide-slate-100 rounded-xl bg-slate-50 border border-slate-100">
                        {fonts.map(font => {
                            const usage = usageOf(font.id);
                            const tags = [
                                usage.appearance ? '外观在用' : '',
                                usage.subtitleCharIds.length ? `${usage.subtitleCharIds.length} 个角色的字幕` : '',
                                usage.presetNames.length ? `${usage.presetNames.length} 套预设` : '',
                            ].filter(Boolean);
                            const busy = busyId === font.id;
                            return (
                                <li key={font.id} className="flex items-center gap-2 px-3 py-2">
                                    <div className="min-w-0 flex-1">
                                        <div className="text-xs font-medium text-slate-700 truncate">{font.name}</div>
                                        <div className="text-[10px] text-slate-400 truncate">{[formatBytes(font.bytes), ...tags].filter(Boolean).join(' · ')}</div>
                                    </div>
                                    {usage.appearance ? (
                                        <span className="flex items-center gap-1 text-[11px] text-primary font-bold px-2"><Check size={12} weight="bold" />使用中</span>
                                    ) : (
                                        <button type="button" disabled={busyId !== null} onClick={() => void handleUse(font)}
                                            className="text-[11px] font-bold text-slate-600 bg-white border border-slate-200 rounded-lg px-2.5 py-1 disabled:opacity-50">使用</button>
                                    )}
                                    <button type="button" disabled={busyId !== null} onClick={() => void handleDelete(font)} aria-label={`删除字体 ${font.name}`}
                                        className="p-1.5 text-red-400 rounded-lg hover:bg-red-50 disabled:opacity-50">
                                        {busy ? <span className="text-[10px]">…</span> : <Trash size={14} />}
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
