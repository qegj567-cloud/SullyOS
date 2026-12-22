import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useOS } from '../../context/OSContext';
import { AppID } from '../../types';
import { trackEvent } from '../../utils/analytics';
import { useElementPickSession } from '../../utils/elementPickSession';
import { compileSystemCss, loadedRulesError } from '../../utils/systemCustomCss';
import { isDesktopBrokenBy, isModalOpen } from '../../utils/systemStyleCheck';
import { keepSystemStyle, systemCssText, useSystemStyleState } from '../../utils/systemStyleState';
import { OVERLAY_BAR_STYLE, useOverlayHost } from './overlayHost';

/**
 * 守护样式，跟在系统样式后面。只保证看得见、点得到，不锁位置、大小和配色：
 * - 锁屏：每次冷启动先进锁屏，点它才能解锁。只守 display、visibility、pointer-events，透明度留给用户。
 * - 确认弹窗和两种按钮：设置里的还原、模型服务商同意卡（不能点背景或按返回关闭）都靠它。
 * - 「查看报错」：排查问题的入口。
 * 锁屏和确认弹窗在保存样式时通常看不到，藏掉了也不会马上发现。
 */
const GUARD_RULES = '.sully-lockscreen{display:block!important;visibility:visible!important;pointer-events:auto!important}'
    + '.sully-confirm,.sully-statusbar-error{display:flex!important}.sully-confirm-action,.sully-confirm-cancel{display:block!important}'
    + '.sully-confirm,.sully-confirm-action,.sully-confirm-cancel,.sully-statusbar-error{visibility:visible!important;opacity:1!important;pointer-events:auto!important}';
// 级联层里的 !important 压过层外的任何 !important，不看选择器权重；系统样式里不允许 @layer。层外再写一份给不支持 @layer 的旧浏览器。
export const SYSTEM_STYLE_GUARD_CSS = `${GUARD_RULES}@layer sully-system-guard{${GUARD_RULES}}`;

const CONFIRM_DELAY = 1000, MODAL_RETRY = 1500;
/** 桌面在前台时检查一次系统样式有没有把它弄得无法使用。隔一会儿再查一遍才算数：样式可能带进场动画。 */
function useDesktopBroken(style: { readonly current: HTMLStyleElement | null }, css: string, onDesktop: boolean): boolean {
    const [broken, setBroken] = useState(false);
    useEffect(() => {
        setBroken(false);
        if (!onDesktop) return;
        let timer: ReturnType<typeof setTimeout> | undefined, failed = false;
        const check = () => {
            if (isModalOpen()) { timer = setTimeout(check, MODAL_RETRY); return; }
            const sheet = style.current?.sheet;
            if (!sheet || !isDesktopBrokenBy(sheet)) return;
            if (failed) { console.warn('[systemStyle] 系统样式导致桌面无法显示或点按'); setBroken(true); return; }
            failed = true;
            timer = setTimeout(check, CONFIRM_DELAY);
        };
        let frame = requestAnimationFrame(() => { frame = requestAnimationFrame(check); });
        return () => { cancelAnimationFrame(frame); clearTimeout(timer); };
    }, [style, css, onDesktop]);
    return broken;
}

const BAR_STYLE = `${OVERLAY_BAR_STYLE}
  .bar { gap:8px; padding:6px 6px 6px 14px; max-width:calc(100vw - 16px); }
  .bar button { flex:none; }
`;
/** 确认条在 Shadow DOM 里，不受系统样式影响。 */
function SystemStyleBar({ broken, onKeep, onRevert }: { broken: boolean; onKeep: () => void; onRevert: () => void }) {
    const host = useOverlayHost('region', '系统样式');
    if (!host?.shadowRoot) return null;
    return createPortal(<>
        <style>{BAR_STYLE}</style>
        <div className="bar home">
            <span role="status">{broken ? '系统样式可能导致桌面无法显示' : '系统样式已应用'}</span>
            <button type="button" className={broken ? 'primary' : undefined} onClick={onRevert}>还原</button>
            <button type="button" className={broken ? undefined : 'primary'} onClick={onKeep}>{broken ? '仍然保留' : '保留'}</button>
        </div>
    </>, host.shadowRoot);
}

export default function SystemStyleLayer() {
    const { theme, updateTheme, addToast, activeApp, isLocked } = useOS();
    const source = systemCssText(theme.systemCustomCss);
    const { css, error } = useMemo(() => compileSystemCss(source), [source]);
    const [rejected, setRejected] = useState<string | null>(null);
    const style = useRef<HTMLStyleElement>(null);
    const active = !!css && rejected !== css;
    useEffect(() => { if (error) console.warn('[systemStyle] 系统样式未通过校验，未应用', error); }, [error]);
    // 绘制之前复核浏览器实际读到的规则，不合格就整段撤掉
    useLayoutEffect(() => {
        if (!active) return;
        const sheet = style.current?.sheet;
        const problem = sheet ? loadedRulesError(sheet.cssRules) : '无法读取样式规则';
        if (problem) { console.warn('[systemStyle] 系统样式未通过复核，已撤下', problem); setRejected(css); }
    }, [active, css]);

    const { previous, kept } = useSystemStyleState(source);
    const broken = useDesktopBroken(style, css, active && !isLocked && activeApp === AppID.Launcher) && !kept;
    const picking = useElementPickSession()?.phase === 'picking';
    if (!active) return null;

    const revert = async () => {
        trackEvent('还原系统样式', { 桌面异常: broken ? '是' : '否' });
        try { await updateTheme({ systemCustomCss: previous || undefined }); }
        catch (reason) { console.error('[systemStyle] 还原系统样式失败', reason); addToast('系统样式还原失败，请重试', 'error'); }
    };
    const keep = () => {
        // 只计自检提醒后的保留，和「桌面异常：是」的还原对照，看自检有没有误报
        if (broken) trackEvent('仍然保留系统样式');
        keepSystemStyle(source, broken);
    };
    return <>
        <style ref={style}>{css}</style>
        <style>{SYSTEM_STYLE_GUARD_CSS}</style>
        {(previous !== null || broken) && !picking && <SystemStyleBar broken={broken} onKeep={keep} onRevert={() => void revert()} />}
    </>;
}
