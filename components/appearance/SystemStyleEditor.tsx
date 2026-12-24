import React, { useMemo, useState } from 'react';
import { CaretDown } from '@phosphor-icons/react';
import { useOS } from '../../context/OSContext';
import { useConfirmDialog } from '../../hooks/useConfirmDialog';
import { useLocalBackHandler } from '../../hooks/useLocalBackHandler';
import { trackEvent } from '../../utils/analytics';
import { usePickDraft } from '../../utils/elementPickSession';
import { runCssRenderabilityCheck } from '../../utils/scopedCss';
import { SYSTEM_SELECTOR_GROUPS, describeSystemClass } from '../../utils/systemBeautyNames';
import { compileSystemCss, loadedRulesError, SYSTEM_CSS_PROMPT } from '../../utils/systemCustomCss';
import { isSystemStylePending, markSystemStylePending, systemCssText, useSystemStyleState } from '../../utils/systemStyleState';
import CssCodeEditor from '../chat/CssCodeEditor';
import BackButton from '../os/BackButton';
import { CALLOUT_DANGER_CLASS, CARD_CLASS, COLLAPSE_ROW_CLASS, FIELD_HELP_CLASS } from '../os/fieldStyles';

/** 浏览器按自己的规则解析后是否仍合格。旧浏览器没有 replaceSync，留给挂到页面后的复核。 */
function loadedProblem(css: string): string | null {
    if (typeof CSSStyleSheet === 'undefined' || typeof CSSStyleSheet.prototype.replaceSync !== 'function') return null;
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(css);
    return loadedRulesError(sheet.cssRules);
}

/** 外观 →「系统样式」。保存后立即生效，由 SystemStyleLayer 的确认条决定保留还是还原。见 docs/system-style.md。 */
export default function SystemStyleEditor({ onBack }: { onBack: () => void }) {
    const { theme, updateTheme, addToast } = useOS();
    const saved = systemCssText(theme.systemCustomCss);
    const picked = usePickDraft('system-style', (): string => draft);
    const [draft, setDraft] = useState(picked ?? saved);
    const [namesOpen, setNamesOpen] = useState(false);
    const { requestConfirm, confirmDialog } = useConfirmDialog();
    const { reverted } = useSystemStyleState(saved);
    const { css, error } = useMemo(() => compileSystemCss(draft), [draft]);

    const leave = async () => {
        if (draft === saved || await requestConfirm({ title: '放弃未保存的修改？', message: '系统样式的修改尚未保存。', confirmText: '放弃' })) onBack();
    };
    useLocalBackHandler(() => { void leave(); return true; }, 20);

    const apply = async (next: string | undefined) => {
        let undo = () => {};
        try {
            undo = markSystemStylePending(saved, next);
            await updateTheme({ systemCustomCss: next });
        } catch (reason) {
            console.error('[systemStyle] 保存系统样式失败', reason);
            undo();
            addToast('系统样式保存失败，请重试', 'error');
            return false;
        }
        trackEvent('保存系统样式', { 结果: next ? '保存' : '清空' });
        return true;
    };
    const save = async () => {
        const check = runCssRenderabilityCheck(css, { isValid: true, errors: [], errorLines: [], importantCount: 0 });
        // 挂到页面时还会复核一次并撤下不合格的样式，保存时先查，免得存进去却不生效
        const problem = check.ok ? loadedProblem(css) : check.message;
        if (problem) { addToast(problem, 'error'); return; }
        const next = draft.trim() ? draft : undefined;
        // 需要确认的改动由确认条给出反馈；清空、改回确认过的样式没有确认条
        if (await apply(next) && !isSystemStylePending(systemCssText(next))) addToast(next ? '系统样式已保存' : '系统样式已清空', 'success');
    };
    const loadReverted = async () => {
        if (draft === saved || !draft.trim() || await requestConfirm({ title: '载入还原前的内容？', message: '当前未保存的修改将被覆盖。', confirmText: '载入' })) setDraft(reverted);
    };
    const clear = async () => {
        if (!await requestConfirm({ title: '清空系统样式？', message: '已保存的系统样式将被删除，系统界面恢复为默认外观。', confirmText: '清空' })) return;
        if (!await apply(undefined)) return;
        setDraft('');
        addToast('系统样式已清空', 'success');
    };
    const copyPrompt = async () => {
        try { await navigator.clipboard.writeText(SYSTEM_CSS_PROMPT); addToast('已复制，可发送给任意 AI', 'success'); }
        catch (reason) { console.warn('[systemStyle] 复制提示词失败', reason); addToast('复制失败，请重试', 'error'); }
    };

    return (
        <div className="min-h-full bg-slate-50">
            <div className="sully-side-bleed short-kb:!hidden sticky top-0 z-20 border-b border-slate-200 bg-white" style={{ paddingTop: 'var(--chrome-top)' }}>
                <div className="flex items-center gap-2 px-4 py-3">
                    <BackButton onClick={() => void leave()} className="text-slate-600" />
                    <h1 className="text-xl font-medium tracking-wide text-slate-700">系统样式</h1>
                </div>
            </div>
            <div className="space-y-4 p-5">
                <section className={`${CARD_CLASS} py-4`}>
                    <button type="button" onClick={() => void copyPrompt()} className="min-h-[44px] w-full rounded-2xl bg-slate-100 text-sm font-bold text-slate-600">复制 AI 提示词</button>
                    <CssCodeEditor
                        pick={{ editor: 'system', field: 'system-style' }}
                        title="系统样式"
                        aria-label="系统样式 CSS"
                        value={draft}
                        onChange={setDraft}
                        validationErrors={error ? [error] : undefined}
                        rows={12}
                        spellCheck={false}
                        className="w-full resize-y rounded-2xl border border-slate-200 bg-slate-900 p-3 font-mono text-xs leading-5 text-slate-100 outline-none focus:border-primary"
                        placeholder={'.sully-dock {\n  border-radius: 28px !important;\n}'}
                    />
                    {error && <div role="alert" className={`mt-2 ${CALLOUT_DANGER_CLASS}`}>{error}</div>}
                    <p className={FIELD_HELP_CLASS}>选择器须以系统界面名称开头。不支持外链资源、嵌套规则和兄弟选择器，动画名称须以 user- 开头。</p>
                    {!!reverted && reverted !== draft && <button type="button" onClick={() => void loadReverted()} className="mt-3 min-h-[44px] w-full rounded-2xl bg-slate-100 text-sm font-bold text-slate-600">载入还原前的内容</button>}
                    <div className="mt-3 flex gap-2">
                        {saved && <button type="button" onClick={() => void clear()} className="min-h-[44px] rounded-2xl bg-red-600 px-5 text-sm font-bold text-white">清空</button>}
                        <button type="button" disabled={!!error || draft === saved} onClick={() => void save()}
                            className="min-h-[44px] flex-1 rounded-2xl bg-primary-fill text-sm font-bold text-on-primary disabled:opacity-40">保存</button>
                    </div>
                </section>
                <section className={CARD_CLASS}>
                    <button type="button" aria-expanded={namesOpen} onClick={() => setNamesOpen(open => !open)} className={COLLAPSE_ROW_CLASS}>
                        可用名称
                        <CaretDown weight="bold" aria-hidden="true" className={`h-3.5 w-3.5 transition-transform ${namesOpen ? 'rotate-180' : ''}`} />
                    </button>
                    {namesOpen && <div className="space-y-4 pb-4 text-xs text-slate-600">
                        {SYSTEM_SELECTOR_GROUPS.map(group => <div key={group.label}>
                            <h2 className="font-semibold text-slate-700">{group.label}</h2>
                            <ul className="mt-1.5 space-y-1">
                                {group.selectors.map(selector => <li key={selector} className="flex flex-wrap items-baseline gap-x-2">
                                    <code className="break-all font-mono text-[11px] text-slate-800">{selector}</code><span>{describeSystemClass(selector)}</span>
                                </li>)}
                            </ul>
                        </div>)}
                    </div>}
                </section>
            </div>
            {confirmDialog}
        </div>
    );
}
