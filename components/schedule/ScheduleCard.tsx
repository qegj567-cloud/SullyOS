
import React, { useState, useRef } from 'react';
import { DailySchedule, ScheduleSlot, CharacterProfile, OSTheme } from '../../types';
import { getCurrentScheduleSlotIndex, getScheduleWallClock } from '../../utils/scheduleTime';
import { useTickingNow } from '../../hooks/useTickingNow';
import { resolveCharTimeZone, tzShortLabel } from '../../utils/timezone';
import { useOS } from '../../context/OSContext';
import { resolveScheduleCardPalette, type ScheduleCardPalette } from '../../utils/scheduleAppearance';
import ScheduleAppearanceButton, { ScheduleCustomCssStyle } from './ScheduleAppearanceButton';
import TokenImg from '../os/TokenImg';
import ScheduleTheaterButton from './ScheduleTheaterButton';
import {homePositionLabel} from '../../utils/homeSchedule';

import { putImageBlob } from '../../utils/blobRef';
import { imageFailure } from '../../hooks/useImagePicker';
import { processImageToBlob } from '../../utils/file';
import { useConfirmDialog } from '../../hooks/useConfirmDialog';
import { tapArea } from '../chat/tapArea';

interface ScheduleCardProps {
    schedule: DailySchedule | null;
    character: CharacterProfile | null;
    contentColor?: string;
    compact?: boolean; // widget mode (no editing)
    /** 添加普通时段；返回是否已保存，未保存时表单保持打开。 */
    onAdd?: (slot: ScheduleSlot) => Promise<boolean>;
    onEdit?: (index: number, slot: ScheduleSlot) => void;
    onDelete?: (index: number) => void;
    onReroll?: () => void;
    onCoverImageChange?: (imageRef: string) => void | Promise<void>;
    onPlayTheater?: (index: number) => void; // 点某个「已过去/正在进行」时段的播放按钮 → 小剧场
    isGenerating?: boolean;
    /** 暂时不能改也不能重新生成（日程生成中、角色回复中），由使用方判断；查看和小剧场不受影响。 */
    locked?: boolean;
    /** 嵌在浅色面板里（小小窝「生活碎片」抽屉）：深色配色换成同色相的浅色，头像以圆形完整显示。别处不传，保持原样。 */
    lightSurface?: boolean;
}

// 嵌入浅色面板时用的浅色配色：沿用系统主题色相，只把底换浅、字换深
const lightSurfacePalette = (hue: number): ScheduleCardPalette => ({
    preset: 'original',
    background: `linear-gradient(145deg, hsl(${hue}, 45%, 98%), hsl(${hue}, 35%, 94%))`,
    base: `hsl(${hue}, 35%, 94%)`,
    text: '#334155',
    accent: `hsl(${hue}, 55%, 45%)`,
    accentSoft: `hsla(${hue}, 60%, 55%, 0.14)`,
    line: 'rgba(51,65,85,0.12)',
    isOriginal: true,
});

const formatDate = (now: Date): string => {
    const days = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'];
    const months = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
    return `${months[now.getMonth()]} ${now.getDate()} · ${days[now.getDay()]}`;
};

const formatClock = (now: Date): string =>
    `${now.getHours().toString().padStart(2, '0')}:${now.getMinutes().toString().padStart(2, '0')}`;

export const ScheduleCardView: React.FC<ScheduleCardProps & {theme:OSTheme;previewNow?:Date}> = ({
    theme,previewNow,
    schedule,
    character,
    contentColor: inheritedContentColor = '#ffffff',
    compact = false,
    onAdd,
    onEdit,
    onDelete,
    onReroll,
    onCoverImageChange,
    onPlayTheater,
    isGenerating = false,
    locked = false,
    lightSurface = false,
}) => {
    const { requestConfirm, confirmDialog } = useConfirmDialog({ portal: true });
    const [editingIdx, setEditingIdx] = useState<number | 'new' | null>(null);
    const [saving, setSaving] = useState(false);
    const [editTime, setEditTime] = useState('');
    const [editActivity, setEditActivity] = useState('');
    const [editDesc, setEditDesc] = useState('');
    const [editEmoji, setEditEmoji] = useState('');
    const [editHomePosition, setEditHomePosition] = useState<string | null>(null);
    const coverInputRef = useRef<HTMLInputElement>(null);
    const [coverUploadError, setCoverUploadError] = useState('');

    // 长按菜单状态：记录哪一条日程被长按触发 action sheet（修改 / 删除）
    const [actionIdx, setActionIdx] = useState<number | null>(null);
    const longPressTimerRef = useRef<number | null>(null);
    const longPressTriggeredRef = useRef(false);
    const LONG_PRESS_MS = 500;

    const startLongPress = (idx: number) => {
        longPressTriggeredRef.current = false;
        if (longPressTimerRef.current) window.clearTimeout(longPressTimerRef.current);
        longPressTimerRef.current = window.setTimeout(() => {
            longPressTriggeredRef.current = true;
            setActionIdx(idx);
        }, LONG_PRESS_MS);
    };

    const cancelLongPress = () => {
        if (longPressTimerRef.current) {
            window.clearTimeout(longPressTimerRef.current);
            longPressTimerRef.current = null;
        }
    };

    const tickingNow = useTickingNow(previewNow);
    const wallClock = getScheduleWallClock(character, tickingNow);
    const currentIdx = schedule ? getCurrentScheduleSlotIndex(schedule.slots, character, tickingNow) : -1;
    // 角色设了自己的时区时，上面那个钟走的是 ta 那边的时间——标出地名，
    // 免得用户拿它当自己的手机时间读。
    const charTzName = (() => {
        const tz = resolveCharTimeZone(character);
        return tz ? tzShortLabel(tz) : '';
    })();
    const charAvatar = character?.avatar;
    const charName = character?.name || '角色';
    const coverImage = schedule?.coverImage;

    const startEdit = (idx: number | 'new', slot: ScheduleSlot) => {
        setEditingIdx(idx);
        setEditTime(slot.startTime);
        setEditActivity(slot.activity);
        setEditDesc(slot.description || '');
        setEditHomePosition(null);
        setEditEmoji(slot.emoji || '');
    };

    const saveEdit = async () => {
        const slot: ScheduleSlot = {
            startTime: editTime,
            activity: editActivity,
            description: editDesc || undefined,
            emoji: editEmoji || undefined,
            ...(editHomePosition !== null && {
                homePosition: editHomePosition === '__away' ? {kind: 'away'} : character?.home3D?.rooms.some(room => room.id === editHomePosition) ? {kind: 'home', roomId: editHomePosition} : undefined,
                location: editHomePosition === '__away' ? '外出' : character?.home3D?.rooms.find(room => room.id === editHomePosition)?.name,
            }),
        };
        if (editingIdx === 'new') {
            setSaving(true);
            const added = await onAdd?.(slot);
            setSaving(false);
            if (!added) return;
        } else if (editingIdx !== null) {
            onEdit?.(editingIdx, slot);
        }
        setEditingIdx(null);
    };

    const handleCoverUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        if (!file || !onCoverImageChange) return;
        e.target.value = '';
        setCoverUploadError('');
        try {
            // Store original pixels once; each day's schedule keeps a durable token.
            await onCoverImageChange(await putImageBlob(await processImageToBlob(file, { skipCompression: true })));
        } catch (error) {
            setCoverUploadError(imageFailure('日程头图', error, file));
        }
    };

    const chosenPalette = resolveScheduleCardPalette(
        theme.scheduleCardAppearance,
        theme.hue || 260,
        inheritedContentColor,
    );
    const isDarkChosenPalette = (() => {
        if (chosenPalette.preset === 'cream' || chosenPalette.preset === 'sakura' || chosenPalette.preset === 'mint') return false;
        if (chosenPalette.preset === 'original' || chosenPalette.preset === 'twilight' || chosenPalette.preset === 'midnight') return true;
        const m = /^#([0-9a-f]{6})$/i.exec(chosenPalette.text.trim());
        if (!m) return true;
        const v = Number.parseInt(m[1], 16);
        return (0.299 * ((v >> 16) & 255) + 0.587 * ((v >> 8) & 255) + 0.114 * (v & 255)) > 140;
    })();
    // 用户本来就选了浅色配色时照用；深色配色嵌进浅色面板太突兀，换成浅色版
    const useLightSurface = lightSurface && isDarkChosenPalette;
    const palette = useLightSurface ? lightSurfacePalette(theme.hue || 260) : chosenPalette;
    const isDarkScheduleSurface = !useLightSurface && isDarkChosenPalette;
    const contentColor = palette.text;
    const accentHsl = palette.accent;
    const accentBg = palette.accentSoft;
    const cardBg = palette.base;
    const scheduleVars = {
        '--schedule-bg': palette.background,
        '--schedule-text': palette.text,
        '--schedule-accent': palette.accent,
        '--schedule-accent-soft': palette.accentSoft,
        '--schedule-base': palette.base,
        '--schedule-line': palette.line,
    } as React.CSSProperties;

    // 只有时光契约的固定约定、或时段删光了的，也算还没有今天的日程
    const generated = !!schedule?.generatedAt && schedule.slots.length > 0;

    /** 修改时段与添加时段共用的表单；添加时没有 slot。 */
    const renderSlotForm = (slot?: ScheduleSlot) => (
        <div className="sully-schedule-item p-3 rounded-xl border" style={{ background: accentBg, borderColor: palette.line }}>
            <div className="flex gap-2 mb-2">
                <input
                    type="time"
                    value={editTime}
                    onChange={e => setEditTime(e.target.value)}
                    style={{ background: cardBg, color: palette.text, borderColor: palette.line, colorScheme: isDarkScheduleSurface ? 'dark' : 'light' }}
                    className="rounded-lg px-2 py-1 text-xs font-mono w-24 border focus:outline-none"
                />
                <input
                    value={editEmoji}
                    onChange={e => setEditEmoji(e.target.value)}
                    placeholder="emoji"
                    style={{ background: cardBg, color: palette.text, borderColor: palette.line }}
                    className="rounded-lg px-2 py-1 text-xs w-14 border focus:outline-none text-center placeholder:text-current placeholder:opacity-45"
                />
            </div>
            <input
                value={editActivity}
                onChange={e => setEditActivity(e.target.value)}
                placeholder="活动"
                style={{ background: cardBg, color: palette.text, borderColor: palette.line }}
                className="w-full rounded-lg px-2 py-1 text-sm font-bold mb-1 border focus:outline-none placeholder:text-current placeholder:opacity-45"
            />
            <input
                value={editDesc}
                onChange={e => setEditDesc(e.target.value)}
                placeholder="描述 (可选)"
                style={{ background: cardBg, color: palette.text, borderColor: palette.line }}
                className="w-full rounded-lg px-2 py-1 text-xs border focus:outline-none opacity-80 placeholder:text-current placeholder:opacity-45"
            />
            {!!character?.home3D?.rooms.length && <select aria-label="日程所在房间" value={editHomePosition ?? (slot?.homePosition?.kind === 'away' ? '__away' : slot?.homePosition?.roomId || '')} onChange={event => setEditHomePosition(event.target.value)} style={{ background: cardBg, color: palette.text, borderColor: palette.line, colorScheme: isDarkScheduleSurface ? 'dark' : 'light' }} className={`w-full rounded-lg border px-2 py-2 text-xs mt-2 focus:outline-none ${isDarkScheduleSurface ? '[&_option]:bg-[#161428] [&_option]:text-white' : '[&_option]:bg-white [&_option]:text-slate-800'}`}><option value="">位置待补全</option><option value="__away">外出</option>{character.home3D.rooms.map(room => <option key={room.id} value={room.id}>{room.name}</option>)}</select>}
            <div className="flex gap-2 mt-2">
                <button onClick={saveEdit} disabled={saving || locked || !editTime || !editActivity.trim()} style={{ background: cardBg, color: palette.text, borderColor: palette.line }} className="text-[10px] font-bold px-3 py-1 rounded-lg border hover:opacity-90 disabled:opacity-40 transition-opacity">{tapArea('-ml-[17px] -mr-[37px] w-[54px] min-w-[54px]')}保存</button>
                <button onClick={() => setEditingIdx(null)} style={{ background: cardBg, color: palette.text, borderColor: palette.line }} className="text-[10px] font-bold px-3 py-1 rounded-lg border opacity-75 hover:opacity-100 transition-opacity">{tapArea('-ml-[17px] -mr-[37px] w-[54px] min-w-[54px]')}取消</button>
            </div>
        </div>
    );

    return (
        <div
            className="sully-schedule-root sully-schedule-card relative rounded-3xl overflow-hidden shadow-2xl"
            style={{
                ...scheduleVars,
                background: palette.background,
                color: contentColor,
                border: `1px solid ${palette.line}`,
                // 圆角照样裁切，但不算滚动容器，长按菜单才能吸附到外层滚动区；不支持的旧系统沿用 overflow-hidden
                overflow: 'clip',
            }}
        >

            {/* Header */}
            <div className="sully-schedule-header relative px-5 pt-5 pb-3 flex items-start justify-between">
                <div>
                    <div className="flex items-center gap-2 mb-1">
                        <span className="text-[10px] font-bold tracking-[0.2em] uppercase opacity-50">Daily</span>
                        <div className="h-px flex-1 opacity-20" style={{ background: contentColor }}></div>
                    </div>
                    <h2 className="text-2xl font-black tracking-tight" style={{ color: accentHsl }}>Schedule</h2>
                    {/* 时段行写的是「这件事几点开始」，这里补一个真正的当前时间，
                        否则只能拿 NOW 那行的数字当钟读 */}
                    <div className="flex items-baseline gap-1.5 mt-0.5">
                        <span className="text-lg font-black font-mono leading-none tabular-nums" style={{ color: accentHsl }}>
                            {formatClock(wallClock)}
                        </span>
                        <span className="text-[10px] font-bold opacity-40">
                            {charTzName ? `${charName}当地` : '现在'}
                        </span>
                    </div>
                </div>
                <div className="flex flex-col items-end gap-1">
                    <div className="flex items-center gap-1.5">
                        <span
                            className="text-[10px] font-bold px-2 py-0.5 rounded-full border"
                            style={{ background: accentBg, borderColor: palette.line }}
                        >
                            {formatDate(wallClock)}
                        </span>
                        {/* 浅色嵌入时卡片不跟随所选配色，在这里换配色看不到效果；入口留在聊天和桌面的日程卡上 */}
                        {!previewNow&&!useLightSurface&&<ScheduleAppearanceButton />}
                    </div>
                    {charTzName && (
                        <span className="text-[9px] font-bold opacity-40 tracking-wide">
                            {charTzName}
                        </span>
                    )}
                    {!compact && onReroll && generated && (
                        <button
                            onClick={async () => {
                                if (schedule?.slots?.length) {
                                    const confirmed = await requestConfirm({
                                        title: '重新生成今日日程？',
                                        message: `当前的 ${schedule.slots.length} 条日程安排将被覆盖。`,
                                        confirmText: '重新生成',
                                        variant: 'warning',
                                    });
                                    if (!confirmed) return;
                                }
                                onReroll();
                            }}
                            disabled={isGenerating || locked}
                            className="text-[10px] font-bold px-2 py-0.5 rounded-full border transition-all active:scale-95 disabled:opacity-30"
                            style={{ background: accentBg, borderColor: palette.line }}
                        >
                            {tapArea('-ml-[17px] -mr-[69px] w-[86px] min-w-[86px]', 'h-[37px] -mt-[15px] -mb-[22px]')}{isGenerating ? '生成中...' : '↻ 重新生成'}
                        </button>
                    )}
                </div>
            </div>

            {coverUploadError && <p role="alert" className="px-4 py-2 text-xs text-red-500">{coverUploadError}</p>}
            {/* Content: Character Image Banner on top, Schedule List below */}
            <div className="flex flex-col">
                {/* Character Image Banner */}
                <div className="sully-schedule-cover relative w-full h-32 overflow-hidden flex-shrink-0">
                    {lightSurface && !coverImage && charAvatar ? (
                        // 没设看板图、拿头像顶上时，横幅会把头像裁得只剩一角；嵌入时改成完整的圆形头像
                        <div className="absolute inset-0 z-[15] flex items-center justify-center">
                            <TokenImg value={charAvatar} alt="" className="w-20 h-20 rounded-full object-cover border-2 shadow-sm" style={{ borderColor: palette.line }} />
                        </div>
                    ) : (coverImage || charAvatar) ? (
                        <TokenImg
                            value={coverImage || charAvatar}
                            alt=""
                            className="absolute inset-0 w-full h-full object-cover opacity-70"
                            style={{ objectPosition: 'center 30%' }}
                        />
                    ) : (
                        <div className="absolute inset-0 opacity-10" style={{ background: `linear-gradient(135deg, ${accentHsl}, transparent)` }}></div>
                    )}

                    {/* Bottom gradient for blending into schedule */}
                    <div className="absolute inset-0 z-10" style={{ background: `linear-gradient(to bottom, transparent 30%, ${cardBg})` }}></div>

                    {/* Character name label */}
                    <div className="absolute bottom-2 right-3 z-20">
                        <span className="text-[10px] font-bold opacity-50 tracking-widest uppercase">
                            {charName}
                        </span>
                    </div>

                    {/* Cover image upload (non-compact) */}
                    {!compact && !!schedule?.generatedAt && onCoverImageChange && (
                        <button
                            onClick={() => coverInputRef.current?.click()}
                            className="absolute top-2 right-2 z-20 w-6 h-6 rounded-full bg-black/40 flex items-center justify-center text-white/60 hover:text-white/90 transition-colors text-[10px]"
                            title="更换看板图"
                        >
                            ✎{tapArea('-ml-6 -mr-4 w-10 min-w-10')}
                        </button>
                    )}
                    <input ref={coverInputRef} type="file" accept="image/*" className="hidden" onChange={handleCoverUpload} />
                </div>

                {/* Schedule List */}
                <div className="sully-schedule-list px-5 pb-5 pt-1 space-y-1 min-w-0">
                    {isGenerating && !schedule ? (
                        <div className="py-12 text-center">
                            <div className="inline-block w-6 h-6 border-2 rounded-full animate-spin mb-3" style={{ borderColor: palette.line, borderTopColor: accentHsl }}></div>
                            <p className="text-xs opacity-40">正在生成日程...</p>
                        </div>
                    ) : schedule && schedule.slots.length > 0 ? (
                        schedule.slots.map((slot, idx) => {
                            const isCurrent = idx === currentIdx;
                            const isPast = currentIdx >= 0 && idx < currentIdx;
                            const isFuture = !isPast && !isCurrent; // 还没到的时段：按钮灰着，点了给提示
                            const isEditing = editingIdx === idx && !slot.contractSourceId;

                            if (isEditing && !compact) {
                                return <React.Fragment key={idx}>{renderSlotForm(slot)}</React.Fragment>;
                            }

                            const editable = !compact && !!onEdit && !locked && !slot.contractSourceId;
                            const pressHandlers = editable ? {
                                onPointerDown: (e: React.PointerEvent) => {
                                    // 只对主指针（鼠标左键 / 触屏首指）起反应，忽略右键
                                    if (e.button !== undefined && e.button !== 0) return;
                                    startLongPress(idx);
                                },
                                onPointerUp: () => cancelLongPress(),
                                onPointerLeave: () => cancelLongPress(),
                                onPointerCancel: () => cancelLongPress(),
                                onClick: () => {
                                    // 长按已触发时不再执行 tap-to-edit，避免抬手时误进入编辑
                                    if (longPressTriggeredRef.current) {
                                        longPressTriggeredRef.current = false;
                                        return;
                                    }
                                    startEdit(idx, slot);
                                },
                                // 屏蔽原生长按右键菜单，避免与自定义长按冲突
                                onContextMenu: (e: React.MouseEvent) => e.preventDefault(),
                            } : {};
                            return (
                                <div
                                    key={idx}
                                    className={`sully-schedule-item ${isCurrent ? 'sully-schedule-item-current' : ''} relative flex items-start gap-3 py-2 px-3 rounded-xl transition-all ${
                                        isCurrent ? 'border' : 'border border-transparent'
                                    } ${editable ? 'cursor-pointer hover:bg-white/5 select-none' : ''}`}
                                    style={isCurrent ? { background: accentBg, borderColor: palette.line } : {}}
                                    {...pressHandlers}
                                >
                                    {/* Time */}
                                    <div className="flex flex-col items-center w-12 flex-shrink-0">
                                        <span className={`sully-schedule-time text-xs font-mono font-bold ${isPast ? 'opacity-30' : isCurrent ? 'opacity-100' : 'opacity-60'}`}>
                                            {slot.startTime}
                                        </span>
                                        {isCurrent && (
                                            <span className="text-[8px] font-bold px-1.5 py-0.5 rounded-full mt-0.5 animate-pulse" style={{ background: accentHsl, color: cardBg }}>
                                                NOW
                                            </span>
                                        )}
                                    </div>

                                    {/* Timeline dot + line */}
                                    <div className="sully-schedule-timeline flex flex-col items-center pt-1.5 flex-shrink-0">
                                        <div
                                            className={`w-2.5 h-2.5 rounded-full border-2 ${isPast ? 'opacity-30' : ''}`}
                                            style={{
                                                borderColor: isCurrent ? accentHsl : palette.line,
                                                background: isCurrent ? accentHsl : (isPast ? palette.line : 'transparent'),
                                            }}
                                        />
                                        {idx < schedule.slots.length - 1 && (
                                            <div className={`w-px flex-1 min-h-[16px] ${isPast ? 'opacity-15' : 'opacity-20'}`} style={{ background: contentColor }}></div>
                                        )}
                                    </div>

                                    {/* Content */}
                                    <div className={`flex-1 min-w-0 ${isPast ? 'opacity-30' : ''}`}>
                                        <div className="flex items-center gap-1.5">
                                            {slot.emoji && <span className="text-sm flex-shrink-0">{slot.emoji}</span>}
                                            <span className="sully-schedule-activity text-sm font-bold">{slot.activity}</span>
                                        </div>
                                        {slot.contractSourceId && <p className="text-[11px] opacity-70 mt-1">固定约定 · 在时光契约中编辑</p>}
                                        {slot.homePosition && <p className="text-[11px] opacity-60 mt-1">{homePositionLabel(slot, character)}</p>}
                                        {slot.description && (
                                            <p className="sully-schedule-description text-[11px] opacity-50 mt-0.5 leading-tight">{slot.description}</p>
                                        )}
                                    </div>

                                    {/* 小剧场播放按钮：全程都在，已过去/正在进行的可点（▶ 生成 / ↻ 重看）；
                                        还没到的时段灰着，点了冒个「还没到这个时间哦」的小提示。 */}
                                    {!compact && !slot.contractSourceId && onPlayTheater && (
                                        <ScheduleTheaterButton slot={slot} future={isFuture} onPress={cancelLongPress}
                                            onPlay={() => { longPressTriggeredRef.current = false; onPlayTheater(idx); }} />
                                    )}
                                </div>
                            );
                        })
                    ) : (
                        <p className="pt-10 pb-3 text-center text-xs opacity-60">暂无日程</p>
                    )}
                    {!compact && onReroll && !isGenerating && !generated && (
                        <div className="py-3 text-center">
                            <button
                                type="button"
                                onClick={onReroll}
                                className="min-h-[44px] px-5 rounded-full border text-[13px] font-bold transition-transform active:scale-95"
                                style={{ background: accentBg, borderColor: palette.line }}
                            >
                                生成今日日程
                            </button>
                        </div>
                    )}

                    {/* 还没有今天的日程时不能添加：只存一条手动时段会被当成当天已有日程，不再自动生成 */}
                    {!compact && onAdd && generated && (editingIdx === 'new' ? renderSlotForm() : (
                        <div className="py-3 text-center">
                            <button
                                type="button"
                                onClick={() => startEdit('new', { startTime: formatClock(wallClock), activity: '' })}
                                disabled={locked}
                                className="min-h-[44px] px-5 rounded-full border text-[13px] font-bold transition-transform active:scale-95 disabled:opacity-40"
                                style={{ background: accentBg, borderColor: palette.line }}
                            >
                                添加时段
                            </button>
                        </div>
                    ))}

                    {/* OFFLINE footer */}
                    {schedule && schedule.slots.length > 0 && (
                        <div className="pt-2 pl-3">
                            <span className="text-[10px] font-bold tracking-widest opacity-20">OFFLINE</span>
                            <p className="text-[10px] opacity-15">就寝</p>
                        </div>
                    )}
                </div>

            </div>

            {/* 长按菜单：修改 / 删除。日程卡可能比弹窗高，菜单吸附在看得见的那一段里 */}
            {actionIdx !== null && !locked && schedule && schedule.slots[actionIdx] && (
                <div
                    data-chat-dialog="schedule-item" className="absolute inset-0 z-30 flex items-end sm:items-center justify-center bg-black/40 backdrop-blur-sm sully-chat-dialog-backdrop"
                    onClick={() => setActionIdx(null)}
                >
                    <div
                        data-chat-dialog="schedule-item" className="sticky top-2 bottom-8 w-full sm:w-64 bg-white text-slate-800 rounded-t-2xl rounded-b-2xl sm:rounded-2xl shadow-2xl overflow-hidden sully-chat-dialog"
                        onClick={(e) => e.stopPropagation()}
                    >
                        <div className="px-4 py-3 border-b border-slate-100 sully-chat-dialog-header">
                            <p className="text-xs text-slate-500 sully-chat-dialog-label">日程项</p>
                            <p className="text-sm font-bold text-slate-700 truncate sully-chat-dialog-title">
                                {schedule.slots[actionIdx].startTime} · {schedule.slots[actionIdx].activity}
                            </p>
                        </div>
                        <button
                            data-chat-dialog-item="edit" className="w-full py-3 text-sm font-bold text-slate-700 hover:bg-slate-50 transition-colors sully-chat-dialog-item"
                            onClick={() => {
                                const i = actionIdx;
                                setActionIdx(null);
                                if (i !== null && schedule) startEdit(i, schedule.slots[i]);
                            }}
                        >
                            修改
                        </button>
                        <button
                            data-chat-dialog-item="delete" className="w-full py-3 text-sm font-bold text-red-500 border-t border-slate-100 hover:bg-red-50 transition-colors sully-chat-dialog-item"
                            onClick={async () => {
                                const i = actionIdx;
                                setActionIdx(null);
                                if (i !== null && onDelete) {
                                    const targetSlot = schedule.slots[i];
                                    const confirmed = await requestConfirm({
                                        title: '删除此日程？',
                                        message: targetSlot
                                            ? `确定删除「${targetSlot.startTime} · ${targetSlot.activity}」吗？`
                                            : '确定删除此日程安排吗？',
                                        confirmText: '删除',
                                        variant: 'danger',
                                    });
                                    if (confirmed) onDelete(i);
                                }
                            }}
                        >
                            删除
                        </button>
                        <button
                            className="w-full py-3 text-sm text-slate-500 border-t border-slate-100 hover:bg-slate-50 transition-colors sully-chat-dialog-secondary"
                            onClick={() => setActionIdx(null)}
                        >
                            取消
                        </button>
                    </div>
                </div>
            )}

            {/* Decorative elements */}
            <div className="absolute top-3 left-3 opacity-10 pointer-events-none">
                <svg width="20" height="20" viewBox="0 0 20 20" fill={contentColor}>
                    <path d="M10 0l2.5 7.5H20l-6 4.5 2.5 7.5L10 15l-6.5 4.5L6 12 0 7.5h7.5z"/>
                </svg>
            </div>
            <div className="absolute bottom-2 left-5 opacity-5 pointer-events-none text-[8px] font-mono tracking-widest">
                DESIGN: NOI
            </div>
            {confirmDialog}
        </div>
    );
};

const ScheduleCard:React.FC<ScheduleCardProps> = props => {const {theme}=useOS();return <><ScheduleCustomCssStyle/><ScheduleCardView {...props} theme={theme}/></>;};
export default ScheduleCard;
