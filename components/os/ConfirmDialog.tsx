
import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useLocalBackHandler } from '../../hooks/useLocalBackHandler';
import { useModalOpenMarker } from '../../utils/modalOpenMarker';

export type ConfirmVariant = 'danger' | 'warning' | 'info';

export const confirmButtonClass = (variant: ConfirmVariant) => {
    const color = variant === 'danger'
        ? 'bg-red-600 hover:bg-red-700 text-white'
        : variant === 'warning'
            ? 'bg-orange-700 hover:bg-orange-800 text-white'
            // info 是通用确认，跟随主题色（docs/ui-conventions.md「颜色」）
            : 'bg-primary-fill hover:bg-primary-fill-focus text-on-primary';
    return `sully-confirm-action min-h-[44px] px-4 whitespace-nowrap rounded-xl text-sm font-bold transition-transform active:scale-95 disabled:opacity-50 disabled:active:scale-100 ${color}`;
};

export const CONFIRM_CANCEL_BUTTON_CLASS = 'sully-confirm-cancel min-h-[44px] px-4 whitespace-nowrap rounded-xl bg-slate-100 hover:bg-slate-200 text-sm font-bold text-slate-600 transition-colors disabled:opacity-50';

const ICON_TONE: Record<ConfirmVariant, string> = {
    danger: 'bg-red-50 text-red-600',
    warning: 'bg-orange-50 text-orange-700',
    info: 'bg-primary-light text-primary-text',
};

const ICON_PATH: Record<ConfirmVariant, string> = {
    danger: 'M12 9v3.75m-9.303 3.376c-.866 1.5.217 3.374 1.948 3.374h14.71c1.73 0 2.813-1.874 1.948-3.374L13.949 3.378c-.866-1.5-3.032-1.5-3.898 0L2.697 16.126ZM12 15.75h.007v.008H12v-.008Z',
    warning: 'M9.879 7.519c1.171-1.025 3.071-1.025 4.242 0 1.172 1.025 1.172 2.687 0 3.712-.203.179-.43.326-.67.442-.745.361-1.45.999-1.45 1.827v.75M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Zm-9 5.25h.008v.008H12v-.008Z',
    info: 'M11.25 11.25l.041-.02a.75.75 0 011.063.852l-.708 2.836a.75.75 0 001.063.853l.041-.021M21 12a9 9 0 11-18 0 9 9 0 0118 0zm-9-3.75h.008v.008H12V8.25z',
};

const ConfirmIcon: React.FC<{ variant: ConfirmVariant }> = ({ variant }) => (
    <div className={`w-12 h-12 short:w-10 short:h-10 short-kb:hidden mx-auto mb-3.5 short:mb-2 rounded-full flex items-center justify-center shrink-0 ${ICON_TONE[variant]}`}>
        <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor" className="w-6 h-6" aria-hidden="true">
            <path strokeLinecap="round" strokeLinejoin="round" d={ICON_PATH[variant]} />
        </svg>
    </div>
);

/**
 * 确认框的卡片本体：居中的圆形图标、标题和说明，底下一排等宽按钮（取消在左、确认在右，只传一颗时占满一行）。
 * stacked 给三颗按钮用：竖屏放不下一排，改成上下叠放、确认在最上面；横屏仍是一排。
 * ConfirmDialog、BeautyConfirmDialog 和其他自带遮罩的确认框共用这一份。
 */
export const ConfirmDialogCard: React.FC<{
    title: React.ReactNode;
    variant: ConfirmVariant;
    children: React.ReactNode;
    actions: React.ReactNode;
    stacked?: boolean;
}> = ({ title, variant, children, actions, stacked = false }) => (
    // 限高 + 正文内滚：长提醒在小屏上也看得到底部按钮。横屏弹着键盘时只剩一百多像素，去掉图标、收紧留白，让标题露出来。
    <div className="sully-confirm sully-system-ui relative bg-white text-slate-800 rounded-3xl shadow-2xl w-full max-w-[300px] short:max-w-[440px] max-h-full flex flex-col overflow-hidden px-5 pt-6 pb-5 short:pt-5 short:pb-4 short-kb:py-1.5 text-center animate-pop-in transform transition-all">
        <div className="min-h-0 overflow-y-auto">
            <ConfirmIcon variant={variant} />
            <h3 className="sully-confirm-title text-lg font-bold text-slate-800 leading-6 mb-1.5">{title}</h3>
            <div className="sully-confirm-desc text-sm text-slate-500 leading-relaxed">{children}</div>
        </div>
        {/* 按钮等宽并排；个别长文案在半宽里放不下时在按钮内折行，不撑出卡片 */}
        <div className={`sully-confirm-actions shrink-0 mt-5 short:mt-4 short-kb:mt-1.5 grid ${stacked ? 'gap-2 short:grid-flow-col short:auto-cols-fr short:gap-2.5' : 'grid-flow-col auto-cols-fr gap-2.5'} [&>button]:whitespace-normal`}>
            {actions}
        </div>
    </div>
);

interface ConfirmDialogProps {
    isOpen: boolean;
    title: string;
    message: React.ReactNode;
    confirmText?: string;
    cancelText?: string;
    /** 第二个可选的做法。返回键和点遮罩仍是取消，不等于选了它。 */
    alternativeText?: string;
    onAlternative?: () => void;
    variant?: ConfirmVariant;
    /** 打开后确认按钮要等这么多秒才能点，用于必须读完的提醒 */
    confirmDelaySeconds?: number;
    /** 是否挂载到 document.body，用于在带 transform 的弹窗或抽屉内突破裁切 */
    portal?: boolean;
    /** 弹窗层级，默认 10000（高于活动浮层与各类全屏抽屉） */
    zIndex?: number;
    onConfirm: () => void;
    onCancel: () => void;
}

const ConfirmDialog: React.FC<ConfirmDialogProps> = ({
    isOpen,
    title,
    message,
    confirmText = '确认',
    cancelText = '取消',
    alternativeText,
    onAlternative,
    variant = 'info',
    confirmDelaySeconds = 0,
    portal = false,
    zIndex = 10000,
    onConfirm,
    onCancel
}) => {
    const [remaining, setRemaining] = useState(confirmDelaySeconds);
    const topLayerRef = useRef<HTMLDialogElement | null>(null);
    const onCancelRef = useRef(onCancel);
    onCancelRef.current = onCancel;
    const needsTopLayer = Boolean(
        portal && isOpen && typeof document !== 'undefined'
        && document.querySelector('dialog[open]:not([data-sully-confirm-top-layer])'),
    );
    // 每次打开都从头倒数；用 layout effect 赶在绘制前重置，免得上次的 0 让按钮闪一帧可点
    useLayoutEffect(() => {
        setRemaining(isOpen ? confirmDelaySeconds : 0);
    }, [isOpen, confirmDelaySeconds]);
    useLayoutEffect(() => {
        const el = topLayerRef.current;
        if (!el || !isOpen || !needsTopLayer) return;
        if (!el.open) {
            if (typeof el.showModal === 'function') {
                try { el.showModal(); } catch { el.setAttribute('open', ''); }
            } else {
                el.setAttribute('open', '');
            }
        }
        return () => {
            try {
                if (el.open && typeof el.close === 'function') el.close();
                else el.removeAttribute('open');
            } catch {}
        };
    }, [isOpen, needsTopLayer]);
    useEffect(() => {
        if (!isOpen || remaining <= 0) return;
        const timer = setTimeout(() => setRemaining((value) => value - 1), 1000);
        return () => clearTimeout(timer);
    }, [isOpen, remaining]);
    useEffect(() => {
        if (!isOpen) return;
        const handleKeyDown = (e: KeyboardEvent) => {
            if (e.key !== 'Escape') return;
            e.preventDefault();
            e.stopPropagation();
            onCancelRef.current();
        };
        window.addEventListener('keydown', handleKeyDown, true);
        return () => window.removeEventListener('keydown', handleKeyDown, true);
    }, [isOpen]);
    useLocalBackHandler(() => {
        onCancel();
        return true;
    }, 120, isOpen);
    useModalOpenMarker(isOpen);

    if (!isOpen) return null;
    const locked = remaining > 0;

    const dialogNode = (
        <div
            role="dialog"
            aria-modal="true"
            onClick={(e) => e.stopPropagation()}
            onMouseDown={(e) => e.stopPropagation()}
            onPointerDown={(e) => e.stopPropagation()}
            className="fixed inset-0 z-[100] flex items-center justify-center p-4 short:pb-[max(1rem,var(--safe-bottom,0px))] short-kb:p-1.5 animate-fade-in"
            style={{ zIndex }}
        >
            <div className="absolute inset-0 bg-black/40 transition-opacity" onClick={onCancel}></div>
            <ConfirmDialogCard
                title={title}
                variant={variant}
                stacked={!!alternativeText}
                actions={<>
                    {/* cancelText 传空串时只留确认键，用于点掉即消失的提醒 */}
                    {cancelText && <button onClick={onCancel} className={`${CONFIRM_CANCEL_BUTTON_CLASS} ${alternativeText ? 'order-last short:order-none' : ''}`}>{cancelText}</button>}
                    {alternativeText && <button onClick={onAlternative} className={CONFIRM_CANCEL_BUTTON_CLASS}>{alternativeText}</button>}
                    <button onClick={onConfirm} disabled={locked} className={`${confirmButtonClass(variant)} ${alternativeText ? 'order-first short:order-none' : ''}`}>
                        {locked ? `${confirmText}（${remaining}）` : confirmText}
                    </button>
                </>}
            >
                {message}
            </ConfirmDialogCard>
        </div>
    );

    if (portal && typeof document !== 'undefined' && document.body) {
        if (needsTopLayer) {
            return createPortal(
                <dialog
                    ref={topLayerRef}
                    data-sully-confirm-top-layer="true"
                    role="presentation"
                    onCancel={(e) => { e.preventDefault(); onCancel(); }}
                    onClick={(e) => e.stopPropagation()}
                    style={{
                        margin: 0,
                        padding: 0,
                        border: 0,
                        background: 'transparent',
                        maxWidth: 'none',
                        maxHeight: 'none',
                        width: '100vw',
                        height: '100dvh',
                        inset: 0,
                        overflow: 'visible',
                    }}
                >
                    <style>{'dialog[data-sully-confirm-top-layer]::backdrop{background:transparent;}'}</style>
                    {dialogNode}
                </dialog>,
                document.body,
            );
        }
        return createPortal(dialogNode, document.body);
    }
    return dialogNode;
};

export default ConfirmDialog;
