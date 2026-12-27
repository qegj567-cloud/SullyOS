import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useOS } from '../../context/OSContext';
import { AppID } from '../../types';
import { trackEvent } from '../../utils/analytics';
import { useElementPickSession } from '../../utils/elementPickSession';
import { compileSystemCss, loadedRulesError } from '../../utils/systemCustomCss';
import { checkSystemStyle, isDesktopUsable, isLockScreenUsable, isModalOpen } from '../../utils/systemStyleCheck';
import { keepSystemStyle, rejectSystemStyle, rememberRevertedStyle, systemCssText, useSystemStyleState } from '../../utils/systemStyleState';
import { OVERLAY_BAR_STYLE, useOverlayHost } from './overlayHost';

/**
 * 守护样式，跟在系统样式后面。只保证看得见、点得到，不锁位置、大小和配色：
 * - 锁屏：每次冷启动先进锁屏，点它才能解锁。只守 display、visibility、pointer-events，透明度留给用户；被缩小或移走由自检发现。
 * - 确认弹窗、按钮区和两种按钮：设置里的还原、模型服务商同意卡（不能点背景或按返回关闭）都靠它。
 *   装饰用的伪元素不接收点按，否则忘写 pointer-events:none 就会盖住按钮。倒计时、处理中的按钮照常变淡。
 *   卡片入场时的淡入会被 opacity 盖掉，只剩缩放：!important 压过动画，过渡又补不进正在播放动画的属性。
 * - 「查看报错」：排查问题的入口。
 * 锁屏和确认弹窗在保存样式时通常看不到，藏掉了也不会马上发现。
 */
const GUARD_RULES = '.sully-lockscreen{display:block!important;visibility:visible!important;pointer-events:auto!important}'
    + '.sully-confirm,.sully-statusbar-error{display:flex!important}.sully-confirm-actions{display:grid!important}.sully-confirm-action,.sully-confirm-cancel{display:block!important;position:relative!important;z-index:1!important}'
    + '.sully-confirm,.sully-confirm-actions,.sully-confirm-action,.sully-confirm-cancel,.sully-statusbar-error{visibility:visible!important;pointer-events:auto!important}'
    + '.sully-confirm,.sully-confirm-actions,.sully-confirm-action:not(:disabled),.sully-confirm-cancel:not(:disabled),.sully-statusbar-error{opacity:1!important}'
    + '.sully-confirm::before,.sully-confirm::after,.sully-confirm ::before,.sully-confirm ::after{pointer-events:none!important}';
// 级联层里的 !important 压过层外的任何 !important，不看选择器权重；系统样式里不允许 @layer。层外再写一份给不支持 @layer 的旧浏览器。
export const SYSTEM_STYLE_GUARD_CSS = `${GUARD_RULES}@layer sully-system-guard{${GUARD_RULES}}`;

const CONFIRM_DELAY = 1000, SETTLE_DELAY = 5000, RETRY_DELAY = 1000, RETRY_MAX = 15_000, RETRY_LIMIT = 24;
/**
 * 桌面或锁屏在前台时，检查系统样式有没有把它弄得无法使用。usable 为 null 时不检查。
 * - 得不出结论（桌面还在加载、更新公告或教程挡着）时隔一会儿再查，间隔逐次拉长，约五分钟后停止。
 * - 查到两次无法使用才算：样式可能带进场动画。不要求连着两次，停用再测会让动画从头播放，中间那次可能刚好可用。
 * - 连着两次可用才停，中间隔几秒：动画也可能把界面移走。
 */
function useBroken(style: { readonly current: HTMLStyleElement | null }, css: string, usable: (() => boolean | null) | null): boolean {
    const [broken, setBroken] = useState(false);
    useEffect(() => {
        setBroken(false);
        if (!usable) return;
        let timer: ReturnType<typeof setTimeout> | undefined, fine = false, failures = 0, retries = 0;
        const check = () => {
            const sheet = style.current?.sheet, waiting = isModalOpen();
            const result = sheet && !waiting ? checkSystemStyle(sheet, usable) : 'unknown';
            const settled = fine;
            fine = result === 'ok';
            if (fine) { if (!settled) timer = setTimeout(check, SETTLE_DELAY); }
            else if (result === 'broken') {
                if (!failures++) { timer = setTimeout(check, CONFIRM_DELAY); return; }
                console.warn('[systemStyle] 系统样式导致桌面或锁屏无法显示、无法点按');
                setBroken(true);
            } else if (waiting || retries++ < RETRY_LIMIT) timer = setTimeout(check, Math.min(RETRY_MAX, RETRY_DELAY * 1.5 ** retries));
        };
        let frame = requestAnimationFrame(() => { frame = requestAnimationFrame(check); });
        return () => { cancelAnimationFrame(frame); clearTimeout(timer); };
    }, [style, css, usable]);
    return broken;
}

const BAR_STYLE = `${OVERLAY_BAR_STYLE}
  .bar { gap:8px; padding:6px 6px 6px 14px; max-width:calc(100vw - 16px); }
  .bar button { flex:none; }
`;
/** 确认条在 Shadow DOM 里，不受系统样式影响。没有 onKeep 时只能还原。 */
function SystemStyleBar({ text, broken, onKeep, onRevert }: { text: string; broken: boolean; onKeep?: () => void; onRevert: () => void }) {
    const host = useOverlayHost('region', '系统样式');
    if (!host?.shadowRoot) return null;
    return createPortal(<>
        <style>{BAR_STYLE}</style>
        <div className="bar home">
            <span role="status">{text}</span>
            <button type="button" className={broken ? 'primary' : undefined} onClick={onRevert}>还原</button>
            {onKeep && <button type="button" className={broken ? undefined : 'primary'} onClick={onKeep}>{broken ? '仍然保留' : '保留'}</button>}
        </div>
    </>, host.shadowRoot);
}

export default function SystemStyleLayer() {
    const { theme, updateTheme, addToast, activeApp, isLocked } = useOS();
    const source = systemCssText(theme.systemCustomCss);
    const { css, error } = useMemo(() => compileSystemCss(source), [source]);
    const { previous, kept, rejected } = useSystemStyleState(source);
    const style = useRef<HTMLStyleElement>(null);
    const active = !!css && !rejected;
    useEffect(() => {
        if (!error) return;
        console.warn('[systemStyle] 系统样式未通过校验，未应用', error);
        rejectSystemStyle(source, 'invalid');
    }, [error, source]);
    // 绘制之前复核浏览器实际读到的规则，不合格就整段撤掉
    useLayoutEffect(() => {
        if (!active) return;
        const sheet = style.current?.sheet;
        const problem = sheet ? loadedRulesError(sheet.cssRules) : '无法读取样式规则';
        if (problem) { console.warn('[systemStyle] 系统样式未通过复核，已撤下', problem); rejectSystemStyle(source, 'loaded'); }
    }, [active, css, source]);

    const failing = useBroken(style, css, !active ? null : isLocked ? isLockScreenUsable : activeApp === AppID.Launcher ? isDesktopUsable : null);
    // 锁屏点不到就进不去，留着没有意义，所以不给「仍然保留」，也不管之前有没有选过保留
    const broken = failing && (isLocked || !kept);
    const picking = useElementPickSession()?.phase === 'picking';
    if (!active) return null;

    const revert = async () => {
        trackEvent('还原系统样式', { 桌面异常: !broken ? '否' : isLocked ? '锁屏' : '是' });
        try { await updateTheme({ systemCustomCss: previous || undefined }); }
        catch (reason) { console.error('[systemStyle] 还原系统样式失败', reason); addToast('系统样式还原失败，请重试', 'error'); return; }
        rememberRevertedStyle(source);
    };
    const keep = () => {
        try { keepSystemStyle(source, broken); }
        catch (reason) { console.error('[systemStyle] 记录保留系统样式失败', reason); addToast('保存失败，请重试', 'error'); return; }
        // 只计自检提醒后的保留，和「桌面异常：是」的还原对照，看自检有没有误报
        if (broken) trackEvent('仍然保留系统样式');
    };
    return <>
        <style ref={style}>{css}</style>
        <style>{SYSTEM_STYLE_GUARD_CSS}</style>
        {(previous !== null || broken) && !picking && <SystemStyleBar
            text={broken ? `系统样式可能导致${isLocked ? '锁屏' : '桌面'}无法显示` : '系统样式已应用'}
            broken={broken} onKeep={broken && isLocked ? undefined : keep} onRevert={() => void revert()} />}
    </>;
}
