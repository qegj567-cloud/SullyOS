
import React from 'react';
import { FloatingSettingsContext } from '../../utils/settingsNavigation';
import { useLocalBackHandler } from '../../hooks/useLocalBackHandler';
import { useModalOpenMarker } from '../../utils/modalOpenMarker';

// 内容区底部还有没露出来的内容时，用这一截渐隐提示还能往下滚
const MORE_BELOW_MASK = 'linear-gradient(to bottom, #000 calc(100% - 2rem), transparent)';

interface ModalProps {
    isOpen: boolean;
    title: string;
    onClose: () => void;
    children: React.ReactNode;
    footer?: React.ReactNode;
    className?: string;
    scrollFade?: boolean;
}

const Modal: React.FC<ModalProps> = ({ isOpen, title, onClose, children, footer, className = '', scrollFade = true }) => {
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
    if (!isOpen) return null;

    return (
        <div role="dialog" aria-modal="true" className={`fixed inset-0 z-[100] flex items-center justify-center p-6 animate-fade-in ${className}`} style={{ paddingTop: 'calc(var(--safe-top, 0px) + 1rem)', paddingBottom: 'calc(var(--safe-bottom, 0px) + 1rem)', maxHeight: 'var(--visual-viewport-height, 100dvh)' }}>
            <div className="absolute inset-0 bg-black/40" onClick={onClose} />
            <div className="relative w-full max-w-sm max-h-full flex flex-col min-h-0 bg-white text-slate-800 rounded-3xl shadow-2xl border border-white/20 overflow-hidden animate-slide-up">
                <div className="px-5 pt-5 pb-2 shrink-0">
                    <h3 className="text-lg font-bold text-slate-800 text-center">{title}</h3>
                </div>
                <div
                    ref={bodyRef}
                    onScroll={scrollFade ? updateMoreBelow : undefined}
                    className="px-5 py-3 min-h-0 max-h-[60vh] overflow-y-auto overscroll-contain no-scrollbar"
                    style={scrollFade && moreBelow ? { maskImage: MORE_BELOW_MASK, WebkitMaskImage: MORE_BELOW_MASK } : undefined}
                >
                    {/* 包一层给 ResizeObserver 盯内容高度，内容变长时渐隐跟着出现 */}
                    <div>{children}</div>
                </div>
                {footer ? (
                    <div className="px-5 pb-5 flex gap-3 shrink-0">
                        {footer}
                    </div>
                ) : (
                    <div className="px-5 pb-5 shrink-0">
                        <button 
                            onClick={onClose}
                            className="w-full py-3 bg-slate-100 text-slate-500 font-bold rounded-2xl active:scale-95 transition-transform"
                        >
                            关闭
                        </button>
                    </div>
                )}
            </div>
        </div>
    );
};

export default Modal;
