
import React from 'react';
import { FloatingSettingsContext } from '../../utils/settingsNavigation';
import { useLocalBackHandler } from '../../hooks/useLocalBackHandler';
import { useModalOpenMarker } from '../../utils/modalOpenMarker';
import { isSoftKeyboardOpen, onSoftKeyboardChange } from '../../utils/iosStandalone';
import type { ChatDialogId } from '../../utils/chatWhitebox';

// 内容区底部还有没露出来的内容时，用这一截渐隐提示还能往下滚
const MORE_BELOW_MASK = 'linear-gradient(to bottom, #000 calc(100% - 2rem), transparent)';

// 弹窗底部按钮的主 / 危险 / 次要三层，footer 里直接套用
export const MODAL_PRIMARY_BUTTON_CLASS = 'w-full min-h-[48px] px-4 rounded-2xl bg-primary-fill text-on-primary hover:bg-primary-fill-focus text-sm font-bold flex items-center justify-center gap-2 active:scale-[0.98] transition-transform disabled:opacity-40 disabled:active:scale-100';
export const MODAL_DANGER_BUTTON_CLASS = 'w-full min-h-[48px] px-4 rounded-2xl bg-red-600 text-white hover:bg-red-700 text-sm font-bold flex items-center justify-center gap-2 active:scale-[0.98] transition-transform disabled:opacity-40 disabled:active:scale-100';
export const MODAL_SECONDARY_BUTTON_CLASS = 'w-full min-h-[48px] px-4 rounded-2xl bg-slate-100 text-slate-600 hover:bg-slate-200 text-sm font-bold flex items-center justify-center gap-2 active:scale-[0.98] transition-transform disabled:opacity-40 disabled:active:scale-100';
// 和保存并排的删除、或不是这个弹窗主要目的的清空：浅红，不抢主按钮
export const MODAL_DANGER_SOFT_BUTTON_CLASS = 'w-full min-h-[48px] px-4 rounded-2xl bg-red-50 text-red-700 hover:bg-red-100 text-sm font-bold flex items-center justify-center gap-2 active:scale-[0.98] transition-transform disabled:opacity-40 disabled:active:scale-100';

interface ModalProps {
    isOpen: boolean;
    title: string;
    onClose: () => void;
    children: React.ReactNode;
    footer?: React.ReactNode;
    className?: string;
    scrollFade?: boolean;
    /** 聊天里的弹窗传自己的标识，各部件带上供白框定位的类名；别的应用不传，白框样式不在那里加载 */
    chatDialog?: ChatDialogId;
    /** 深色主题的应用用：深色底、贴着屏幕底部弹出，其余行为相同。底部按钮自行配色 */
    darkSheet?: boolean;
}

const Modal: React.FC<ModalProps> = ({ isOpen, title, onClose, children, footer, className = '', scrollFade = true, chatDialog, darkSheet }) => {
    const floating = React.useContext(FloatingSettingsContext);
    useLocalBackHandler(() => { onClose(); return true; }, 40, isOpen && !!floating);
    useModalOpenMarker(isOpen);
    const bodyRef = React.useRef<HTMLDivElement>(null);
    const [moreBelow, setMoreBelow] = React.useState(false);
    const updateMoreBelow = React.useCallback(() => {
        const el = bodyRef.current;
        if (el) setMoreBelow(el.scrollHeight - el.scrollTop - el.clientHeight > 1);
    }, []);
    React.useLayoutEffect(() => {
        const el = bodyRef.current;
        if (!isOpen || !scrollFade || !el) return;
        updateMoreBelow();
        if (typeof ResizeObserver === 'undefined') return;
        const observer = new ResizeObserver(updateMoreBelow);
        observer.observe(el);
        if (el.firstElementChild) observer.observe(el.firstElementChild);
        return () => observer.disconnect();
    }, [isOpen, scrollFade, updateMoreBelow]);
    // 键盘弹出后弹窗才变矮，正在输入的框会被挤到可见范围外：等新高度排好版再滚回来
    React.useEffect(() => isOpen ? onSoftKeyboardChange(() => requestAnimationFrame(() => {
        const active = document.activeElement;
        if (isSoftKeyboardOpen() && bodyRef.current?.contains(active)) active?.scrollIntoView({ block: 'nearest' });
    })) : undefined, [isOpen]);
    if (!isOpen) return null;
    const named = (name: string) => chatDialog ? ` ${name}` : '';

    return (
        <div role="dialog" aria-modal="true" className={`fixed inset-0 z-[100] flex justify-center ${darkSheet ? 'items-end' : 'items-center p-6 pl-[max(1.5rem,var(--safe-left,0px))] pr-[max(1.5rem,var(--safe-right,0px))] animate-fade-in'} ${className}`} style={{ paddingTop: 'calc(var(--safe-top, 0px) + 1rem)', paddingBottom: darkSheet ? 0 : 'calc(var(--safe-bottom, 0px) + 1rem)', maxHeight: 'var(--visual-viewport-height, 100dvh)' }}>
            <div data-chat-dialog={chatDialog} className={`absolute inset-0 bg-black/40${named('sully-chat-dialog-backdrop')}`} onClick={onClose} />
            {/* 横着的手机：加宽换正文高度；再弹出键盘时放不下固定的头尾，整张卡片一起滚。
                这时的 overflow 带 !：作品给弹窗写了 overflow:hidden 时，仍要滚得到输入框和底部按钮。 */}
            <div data-chat-dialog={chatDialog} className={`relative w-full short:max-w-[560px] max-h-full flex flex-col min-h-0 short-kb:block short-kb:!overflow-y-auto p-5 short:p-4 shadow-2xl overflow-hidden ${darkSheet ? 'max-w-[640px] rounded-t-3xl bg-slate-800 text-slate-100 animate-slide-up' : 'max-w-[340px] rounded-3xl bg-white text-slate-800'}${named('sully-chat-dialog')}`}
                // 贴底时底边让开 home 条，底色仍铺到屏幕底
                style={darkSheet ? { paddingBottom: 'calc(var(--safe-bottom, 0px) + 1.25rem)' } : undefined}>
                <div className={`flex items-start justify-between gap-3 shrink-0${named('sully-chat-dialog-header')}`}>
                    <h3 className={`mt-1 min-w-0 text-lg font-bold ${darkSheet ? 'text-slate-100' : 'text-slate-800'}${named('sully-chat-dialog-title')}`}>{title}</h3>
                    {/* 右上角的叉是弹窗唯一的退出口；伪元素把可点范围扩到 44px */}
                    <button
                        type="button"
                        onClick={onClose}
                        aria-label="关闭"
                        className={`relative w-8 h-8 shrink-0 rounded-full ${darkSheet ? 'bg-slate-700 text-slate-300' : 'bg-slate-100 text-slate-600'} flex items-center justify-center before:absolute before:-inset-1.5 before:content-[''] focus:outline-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary${named('sully-chat-dialog-close')}`}
                    >
                        <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={2.2} stroke="currentColor" className="w-3.5 h-3.5" aria-hidden="true">
                            <path strokeLinecap="round" strokeLinejoin="round" d="M6 18 18 6M6 6l12 12" />
                        </svg>
                    </button>
                </div>
                <div
                    ref={bodyRef}
                    onScroll={scrollFade ? updateMoreBelow : undefined}
                    // 四周留几像素给输入框的描边和阴影：滚动区会裁掉贴边的描边
                    className={`mt-2 -mx-1.5 px-1.5 pt-1 pb-1.5 -mb-1.5 min-h-0 max-h-[60vh] short:max-h-none short-kb:!overflow-visible overflow-y-auto overscroll-contain no-scrollbar${named('sully-chat-dialog-body')}`}
                    style={scrollFade && moreBelow ? { maskImage: MORE_BELOW_MASK, WebkitMaskImage: MORE_BELOW_MASK } : undefined}
                >
                    {/* 包一层给 ResizeObserver 盯内容高度，内容变长时渐隐跟着出现 */}
                    <div>{children}</div>
                </div>
                {footer && <div className={`mt-4 flex gap-3 shrink-0${named('sully-chat-dialog-footer')}`}>{footer}</div>}
            </div>
        </div>
    );
};

export default Modal;
