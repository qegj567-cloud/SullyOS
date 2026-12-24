import {requestBeautyLibrary} from '../../utils/beautyNavigation';
import {AppID} from '../../types';
import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
    ArrowCounterClockwise,
    Check,
    Copy,
    GearSix,
    X,
} from '@phosphor-icons/react';
import type { ScheduleCardAppearance } from '../../types';
import { useOS } from '../../context/OSContext';
import {
    SCHEDULE_CARD_PRESETS,
    SCHEDULE_CSS_SCOPE_HINT,
    SCHEDULE_CSS_SCOPE_REGEX,
    resolveScheduleCardPalette,
} from '../../utils/scheduleAppearance';
import {
    runCssRenderabilityCheck,
    validateScopedCss,
} from '../../utils/scopedCss';
import { ElementPickOrigin, usePickDraft, usePickReopen } from '../../utils/elementPickSession';
import CssCodeEditor from '../chat/CssCodeEditor';
import BeautyConfirmDialog from '../share/BeautyConfirmDialog';

const CSS_TEMPLATES = [
    {
        name: '柔光玻璃',
        code: `.sully-schedule-root{
  backdrop-filter:blur(18px) saturate(1.25)!important;
  box-shadow:0 18px 50px rgba(43,25,68,.22),inset 0 1px 0 rgba(255,255,255,.22)!important;
}
.sully-schedule-item-current{
  box-shadow:inset 0 0 0 1px color-mix(in srgb,var(--schedule-accent) 30%,transparent)!important;
}`,
    },
    {
        name: '纸胶带',
        code: `.sully-schedule-root{border-radius:18px!important;box-shadow:0 12px 28px rgba(86,62,42,.16)!important;}
.sully-schedule-header::after{
  content:"";position:absolute;top:-7px;left:50%;width:72px;height:18px;
  transform:translateX(-50%) rotate(-2deg);background:rgba(255,244,197,.68);
  box-shadow:0 2px 4px rgba(91,72,51,.08);
}
.sully-schedule-activity{font-family:"Songti SC",serif!important;letter-spacing:.04em!important;}`,
    },
    {
        name: '夜光边框',
        code: `.sully-schedule-root{
  border:1px solid color-mix(in srgb,var(--schedule-accent) 58%,transparent)!important;
  box-shadow:0 0 28px color-mix(in srgb,var(--schedule-accent) 24%,transparent),inset 0 0 20px rgba(255,255,255,.035)!important;
}
.sully-schedule-time,.sully-schedule-activity{
  text-shadow:0 0 10px color-mix(in srgb,var(--schedule-accent) 38%,transparent)!important;
}`,
    },
];

const AI_PROMPT = `你是 CSS 设计师，请为 SullyOS·糯米机 的日程卡片写一段自定义 CSS。
只能使用以 .sully-schedule-* 开头的选择器；每条规则单独编写，不要使用嵌套规则、& 选择器和 @import；覆盖内联样式时使用 !important。

可用钩子：
- .sully-schedule-root：所有日程卡根节点
- .sully-schedule-card：完整日程卡
- .sully-schedule-widget：桌面日程卡
- .sully-schedule-header：卡片头部
- .sully-schedule-cover：角色看板图
- .sully-schedule-list：日程列表
- .sully-schedule-item：单条日程
- .sully-schedule-item-current：当前日程
- .sully-schedule-time：时间
- .sully-schedule-activity：活动标题
- .sully-schedule-description：活动描述
- .sully-schedule-timeline：底部时间线
- .sully-schedule-settings：右上角设置按钮

可以使用这些变量：
--schedule-bg、--schedule-text、--schedule-accent、--schedule-accent-soft、--schedule-base、--schedule-line。

请直接输出完整 CSS，不要写解释。我想要的风格是：______`;

function defaultDraft(current?: ScheduleCardAppearance): ScheduleCardAppearance {
    return {
        preset: current?.preset || 'original',
        background: current?.background || '#21192b',
        textColor: current?.textColor || '#f8f3ff',
        accentColor: current?.accentColor || '#c9a7ff',
        customCss: current?.customCss || '',
        desktopGlass: current?.desktopGlass ?? false,
    };
}

export const ScheduleCustomCssStyle: React.FC = () => {
    const { theme } = useOS();
    const css = theme.scheduleCardAppearance?.customCss || '';
    const validation = useMemo(
        () => validateScopedCss(css, SCHEDULE_CSS_SCOPE_REGEX, SCHEDULE_CSS_SCOPE_HINT),
        [css],
    );
    if (!css.trim() || !validation.isValid) return null;
    return <style>{css}</style>;
};

const SchedulePanel: React.FC<{ onClose: () => void }> = ({ onClose }) => {
    const { theme, updateTheme, addToast,openApp } = useOS();
    const picked = usePickDraft('schedule-appearance', (): ScheduleCardAppearance => draft);
    const [draft, setDraft] = useState<ScheduleCardAppearance>(() =>
        picked ?? defaultDraft(theme.scheduleCardAppearance)
    );
    const [copied, setCopied] = useState(false);
    const [confirmReset, setConfirmReset] = useState(false);

    useEffect(() => {
        const previous = document.body.style.overflow;
        document.body.style.overflow = 'hidden';
        return () => { document.body.style.overflow = previous; };
    }, []);

    const validation = useMemo(
        () => validateScopedCss(
            draft.customCss || '',
            SCHEDULE_CSS_SCOPE_REGEX,
            SCHEDULE_CSS_SCOPE_HINT,
        ),
        [draft.customCss],
    );
    const preview = resolveScheduleCardPalette(draft, theme.hue, '#ffffff');

    const save = async () => {
        const renderability = runCssRenderabilityCheck(draft.customCss || '', validation);
        if (!renderability.ok) {
            addToast(renderability.message, 'error');
            return;
        }
        await updateTheme({ scheduleCardAppearance: { ...draft } });
        addToast('日程卡片样式已同步', 'success');
        onClose();
    };

    const reset = async () => {
        await updateTheme({ scheduleCardAppearance: undefined });
        addToast('已还原原版日程卡片', 'success');
        onClose();
    };

    const copyPrompt = async () => {
        try {
            await navigator.clipboard.writeText(AI_PROMPT);
            setCopied(true);
            window.setTimeout(() => setCopied(false), 1400);
        } catch {
            addToast('复制失败，请手动选择文本', 'error');
        }
    };

    return createPortal(<>
        <div
            className="fixed inset-0 z-[1900] flex items-end justify-center bg-black/45 backdrop-blur-sm"
            onMouseDown={event => {
                if (event.target === event.currentTarget) onClose();
            }}
            onClick={event => event.stopPropagation()}
        >
            <div
                className="w-full max-w-[620px] max-h-[88vh] short-kb:max-h-full overflow-y-auto rounded-t-[28px] bg-[#fbfafc] text-slate-800 shadow-2xl"
                style={{ paddingBottom: 'max(24px, env(safe-area-inset-bottom))' }}
                onMouseDown={event => event.stopPropagation()}
            >
                <div className="sticky short-kb:static top-0 z-10 flex items-center justify-between gap-3 px-5 py-4 bg-[#fbfafc]/95 backdrop-blur border-b border-slate-200/70">
                    <div>
                        <div className="text-[10px] font-bold tracking-[.2em] uppercase text-violet-400">Schedule skin</div>
                        <h2 className="text-base font-black mt-0.5">日程卡片美化</h2><button className="relative before:absolute before:-inset-x-2 before:-inset-y-2.5 before:content-[''] text-xs text-violet-600 mt-2" onClick={()=>{onClose();requestBeautyLibrary('schedule');openApp(AppID.Appearance);}}>前往外观 App 收藏与分享 ›</button>
                    </div>
                    <button
                        className="relative before:absolute before:-inset-1 before:content-[''] w-9 h-9 rounded-full grid place-items-center bg-slate-100 text-slate-500"
                        onClick={() => onClose()}
                        aria-label="关闭日程卡片设置"
                    >
                        <X size={17} />
                    </button>
                </div>

                <div className="p-5 space-y-7">
                    <section>
                        <div className="mb-3">
                            <h3 className="text-sm font-bold">配色</h3>
                            <p className="text-xs text-slate-500 mt-1">桌面、房间和聊天中的日程卡会同步变化。</p>
                        </div>
                        <div className="grid grid-cols-2 gap-2.5">
                            {SCHEDULE_CARD_PRESETS.map(preset => {
                                const selected = (draft.preset || 'original') === preset.id;
                                const palette = resolveScheduleCardPalette(
                                    { ...draft, preset: preset.id },
                                    theme.hue,
                                    '#ffffff',
                                );
                                return (
                                    <button
                                        key={preset.id}
                                        className={`relative overflow-hidden rounded-2xl p-3 text-left min-h-[82px] transition-transform active:scale-[.98] ${
                                            selected ? 'ring-2 ring-violet-400 ring-offset-2' : ''
                                        }`}
                                        style={{ background: palette.background, color: palette.text }}
                                        onClick={() => setDraft(current => ({ ...current, preset: preset.id }))}
                                    >
                                        <span className="block text-sm font-black" style={{ color: palette.accent }}>{preset.name}</span>
                                        <span className="block text-xs mt-1 opacity-80">{preset.description}</span>
                                        <span className="absolute right-3 bottom-3 flex gap-1">
                                            <i className="w-3 h-3 rounded-full border border-black/10" style={{ background: palette.text }} />
                                            <i className="w-3 h-3 rounded-full border border-black/10" style={{ background: palette.accent }} />
                                        </span>
                                        {selected && <Check size={15} weight="bold" className="absolute right-3 top-3" />}
                                    </button>
                                );
                            })}
                            <button
                                className={`rounded-2xl min-h-[82px] p-3 text-left border-2 border-dashed ${
                                    draft.preset === 'custom'
                                        ? 'border-violet-400 bg-violet-50'
                                        : 'border-slate-200 bg-white'
                                }`}
                                onClick={() => setDraft(current => ({ ...current, preset: 'custom' }))}
                            >
                                <span className="block text-sm font-black text-slate-700">自定义配色</span>
                                <span className="block text-xs text-slate-600 mt-1">背景 · 文字 · 强调色</span>
                            </button>
                        </div>
                    </section>

                    {(draft.preset || 'original') !== 'original' && (
                        <label className="flex items-center justify-between gap-4 rounded-2xl border border-slate-200 bg-white p-4 cursor-pointer">
                            <span>
                                <span className="block text-sm font-bold">桌面使用毛玻璃底</span>
                                <span className="block text-xs text-slate-500 mt-1">桌面小组件透出壁纸，文字跟随桌面字色；点开后以及在房间、聊天中仍使用此配色。</span>
                            </span>
                            <input
                                type="checkbox"
                                role="switch"
                                checked={!!draft.desktopGlass}
                                onChange={event => setDraft(current => ({ ...current, desktopGlass: event.target.checked }))}
                                className="peer sr-only"
                            />
                            <span className="relative shrink-0 w-11 h-6 rounded-full bg-slate-200 transition-colors peer-checked:bg-violet-500 peer-focus-visible:ring-2 peer-focus-visible:ring-violet-300 after:absolute after:top-0.5 after:left-0.5 after:w-5 after:h-5 after:rounded-full after:bg-white after:shadow after:transition-transform peer-checked:after:translate-x-5" />
                        </label>
                    )}

                    {draft.preset === 'custom' && (
                        <section className="rounded-2xl border border-slate-200 bg-white p-4">
                            <div
                                className="h-20 rounded-xl mb-4 p-3 flex flex-col justify-between"
                                style={{ background: preview.background, color: preview.text }}
                            >
                                <span className="text-[9px] uppercase tracking-[.2em] opacity-55">Daily schedule</span>
                                <b style={{ color: preview.accent }}>08:30 · 今天的日程</b>
                            </div>
                            <div className="grid grid-cols-3 gap-3">
                                {([
                                    ['background', '背景', draft.background || '#21192b'],
                                    ['textColor', '文字', draft.textColor || '#f8f3ff'],
                                    ['accentColor', '强调', draft.accentColor || '#c9a7ff'],
                                ] as const).map(([key, label, value]) => (
                                    <label key={key} className="text-[11px] text-slate-500">
                                        <span className="block mb-1.5">{label}</span>
                                        <span className="flex items-center gap-1 rounded-xl border border-slate-200 p-1.5">
                                            <input
                                                type="color"
                                                value={value}
                                                onChange={event => setDraft(current => ({
                                                    ...current,
                                                    [key]: event.target.value,
                                                }))}
                                                className="w-7 h-7 rounded border-0 bg-transparent p-0"
                                            />
                                            <span className="font-mono text-[10px]">{value}</span>
                                        </span>
                                    </label>
                                ))}
                            </div>
                        </section>
                    )}

                    <section>
                        <div className="flex items-start justify-between gap-3 mb-3">
                            <div>
                                <h3 className="text-sm font-bold">自定义 CSS</h3>
                                <p className="text-xs text-slate-500 mt-1">与白框美化类似，仅作用于日程卡。</p>
                            </div>
                            <button
                                onClick={copyPrompt}
                                className="shrink-0 flex items-center gap-1.5 px-3 py-2 rounded-xl bg-violet-50 text-violet-600 text-xs font-bold"
                            >
                                {copied ? <Check size={13} /> : <Copy size={13} />}
                                {copied ? '已复制' : '复制 AI 提示词'}
                            </button>
                        </div>
                        <div className="flex gap-2 overflow-x-auto no-scrollbar mb-3">
                            {CSS_TEMPLATES.map(template => (
                                <button
                                    key={template.name}
                                    className="shrink-0 px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs font-bold text-slate-600"
                                    onClick={() => setDraft(current => ({ ...current, customCss: template.code }))}
                                >
                                    {template.name}
                                </button>
                            ))}
                            <button
                                className="min-h-[40px] shrink-0 px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs font-bold text-slate-500"
                                onClick={() => setDraft(current => ({ ...current, customCss: '' }))}
                            >
                                清空 CSS
                            </button>
                        </div>
                        <CssCodeEditor
                            pick={{ editor: 'schedule', field: 'schedule-css' }}
                            title="日程卡 CSS"
                            validationErrors={validation.isValid ? undefined : validation.errors.slice(0, 1)}
                            value={draft.customCss || ''}
                            onChange={customCss => setDraft(current => ({ ...current, customCss }))}
                            rows={11}
                            spellCheck={false}
                            className="w-full resize-y rounded-2xl border border-slate-200 bg-[#17141d] p-4 font-mono text-[11px] leading-5 text-violet-100 outline-none focus:border-violet-400"
                            placeholder=".sully-schedule-root {&#10;  border-radius: 20px !important;&#10;}"
                        />
                        {!validation.isValid && (
                            <div className="mt-2 rounded-xl bg-rose-50 px-3 py-2 text-xs leading-5 text-rose-700">
                                {validation.errors[0]}
                            </div>
                        )}
                        <details className="mt-3 text-xs text-slate-500">
                            <summary className="py-2 cursor-pointer font-bold">查看可用 CSS 钩子</summary>
                            <p className="mt-2 leading-5">
                                root、card、widget、header、cover、list、item、item-current、time、
                                activity、description、timeline、settings，均以 <code>.sully-schedule-</code> 开头。
                                内联颜色需要用 <code>!important</code> 覆盖。
                            </p>
                        </details>
                    </section>
                </div>

                <div className="sticky short-kb:static bottom-0 flex gap-2 px-5 pt-3 pb-1 bg-[#fbfafc]/95 backdrop-blur border-t border-slate-200/70">
                    <button
                        className="h-12 px-4 rounded-2xl bg-slate-100 text-slate-500 font-bold text-xs flex items-center gap-2"
                        onClick={() => setConfirmReset(true)}
                    >
                        <ArrowCounterClockwise size={15} />
                        还原
                    </button>
                    <button
                        className="h-12 flex-1 rounded-2xl bg-slate-900 text-white font-bold text-sm disabled:opacity-40"
                        disabled={!validation.isValid}
                        onClick={save}
                    >
                        保存并同步
                    </button>
                </div>
            </div>
        </div>
            {confirmReset && (
                <BeautyConfirmDialog
                    title="还原日程卡片默认样式？"
                    confirm="还原"
                    danger
                    onClose={() => setConfirmReset(false)}
                    onConfirm={reset}
                >
                    <p>将恢复为原版日程卡片配色并清除自定义 CSS，当前未保存的修改也会丢弃。</p>
                </BeautyConfirmDialog>
            )}
        </>,
        document.body,
    );
};

/**
 * 面板全站只有一份，挂在 PhoneShell 里，不跟着设置键走：日程卡出现在桌面组件、聊天弹窗和小屋里，
 * 「选择元素」回来时那张卡片多半已经不在了，面板跟着卡片的话就打不开。值是打开它的 App，切到别的 App 时收起。
 */
let openPanel: (app: AppID) => void = () => {};

export const ScheduleAppearanceHost: React.FC = () => {
    const { activeApp, addToast } = useOS();
    const [openIn, setOpenIn] = useState<AppID | null>(null);
    const open = openIn === activeApp;
    const round = usePickReopen(activeApp, () => true, origin => setOpenIn(origin.appId), 'schedule');
    useEffect(() => { openPanel = setOpenIn; return () => { openPanel = () => {}; }; }, []);
    useEffect(() => () => setOpenIn(null), [activeApp]);
    const close = () => setOpenIn(null);
    if (!open) return null;
    return (
        <ElementPickOrigin.Provider key={`pick:${round}`} value={{ appId: activeApp, place: 'schedule', close, onError: message => addToast(message, 'error') }}>
            <SchedulePanel onClose={close} />
        </ElementPickOrigin.Provider>
    );
};

const ScheduleAppearanceButton: React.FC<{ compact?: boolean }> = ({ compact = false }) => {
    const { activeApp } = useOS();
    // 外面的 label 把空白边的点击转给按钮，点按区域变大而按钮本身不变；停住冒泡，免得同时触发外层卡片或日程行
    return (
        <label className="grid p-1.5 -m-1.5 cursor-pointer" onPointerDown={event => event.stopPropagation()} onClick={event => event.stopPropagation()}>
            <button
                type="button"
                className={`sully-schedule-settings grid place-items-center rounded-full border transition-all active:scale-90 ${
                    compact ? 'w-7 h-7' : 'w-8 h-8'
                }`}
                style={{
                    color: 'var(--schedule-text)',
                    background: 'color-mix(in srgb, var(--schedule-text) 10%, transparent)',
                    borderColor: 'var(--schedule-line)',
                }}
                onPointerDown={event => {
                    event.preventDefault();
                    event.stopPropagation();
                }}
                onClick={event => {
                    event.preventDefault();
                    event.stopPropagation();
                    openPanel(activeApp);
                }}
                aria-label="日程卡片设置"
                title="日程卡片设置"
            >
                <GearSix size={compact ? 13 : 15} weight="bold" />
            </button>
        </label>
    );
};

export default ScheduleAppearanceButton;
