import React from 'react';

export interface BackButtonProps {
    onClick: (event: React.MouseEvent<HTMLButtonElement>) => void;
    className?: string;
    /** 默认「返回」 */
    'aria-label'?: string;
    /** solid：半透明白底圆形，给 3D、地图这类背景不可控的沉浸页保证看得见 */
    variant?: 'plain' | 'solid';
}

/** 全站左上角返回键。plain 颜色继承 currentColor。 */
const BackButton: React.FC<BackButtonProps> = ({ onClick, className = '', variant = 'plain', 'aria-label': ariaLabel = '返回' }) => (
    <button
        type="button"
        onClick={onClick}
        aria-label={ariaLabel}
        className={`${variant === 'solid' ? 'p-2 rounded-full bg-white/75 text-slate-700 shadow-sm backdrop-blur-sm' : 'p-2 -ml-2 rounded-full hover:bg-black/5'} active:scale-90 transition-transform ${className}`}
    >
        <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor" className="w-6 h-6">
            <path strokeLinecap="round" strokeLinejoin="round" d="M15.75 19.5 8.25 12l7.5-7.5" />
        </svg>
    </button>
);

export default BackButton;
