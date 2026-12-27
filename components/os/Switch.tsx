import React from 'react';

export interface SwitchProps {
    checked: boolean;
    /** 第二个参数给放在可点整行里的开关用，需要时自己 stopPropagation */
    onChange: (next: boolean, event: React.MouseEvent<HTMLButtonElement>) => void;
    size?: 'sm' | 'md';
    disabled?: boolean;
    'aria-label'?: string;
    'aria-describedby'?: string;
    id?: string;
    className?: string;
}

/** 全站滑动开关，打开态跟随主题色。伪元素把点按高度上下各扩 8px（44×40，小号 36×36）。 */
const Switch: React.FC<SwitchProps> = ({ checked, onChange, size = 'md', disabled, className = '', id, ...aria }) => {
    const trackCls = size === 'sm' ? 'w-9 h-5' : 'w-11 h-6';
    const knobCls = size === 'sm'
        ? `w-4 h-4 ${checked ? 'translate-x-4' : 'translate-x-0'}`
        : `w-5 h-5 ${checked ? 'translate-x-5' : 'translate-x-0'}`;
    return (
        <button
            type="button"
            role="switch"
            aria-checked={checked}
            id={id}
            aria-label={aria['aria-label']}
            aria-describedby={aria['aria-describedby']}
            disabled={disabled}
            onClick={event => onChange(!checked, event)}
            className={`relative before:absolute before:inset-x-0 before:-inset-y-2 before:content-[''] inline-flex shrink-0 items-center rounded-full p-0.5 transition-colors duration-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/30 disabled:opacity-50 ${trackCls} ${checked ? 'bg-primary' : 'bg-slate-200'} ${className}`}
        >
            <span className={`block rounded-full bg-white shadow-sm ring-1 ring-black/5 transition-transform duration-200 ${knobCls}`} />
        </button>
    );
};

export default Switch;
