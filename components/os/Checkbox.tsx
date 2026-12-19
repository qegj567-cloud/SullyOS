import React from 'react';

export interface CheckboxProps {
    checked: boolean;
    /** 半选：列表里部分子项被选中时的父级勾选框，画一道横线 */
    indeterminate?: boolean;
    /** 不传时只画方块（aria-hidden），给本身就是可点按钮的列表行当选中标记，避免按钮套按钮 */
    onChange?: (next: boolean, event: React.MouseEvent<HTMLButtonElement>) => void;
    /** 传了就整行可点 */
    label?: React.ReactNode;
    disabled?: boolean;
    'aria-label'?: string;
    className?: string;
}

const CheckboxBox: React.FC<{ checked: boolean; indeterminate?: boolean }> = ({ checked, indeterminate }) => (
    <span aria-hidden="true" className={`w-4 h-4 shrink-0 rounded-[5px] border-[1.5px] flex items-center justify-center transition-colors ${checked || indeterminate ? 'bg-primary-fill border-primary-fill text-on-primary' : 'bg-white border-[#7c8a9e]'}`}>
        {indeterminate && !checked && <span className="w-2 h-[2px] rounded-full bg-current" />}
        {checked && (
            <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={3.5} stroke="currentColor" className="w-3 h-3">
                <path strokeLinecap="round" strokeLinejoin="round" d="m4.5 12.75 6 6 9-13.5" />
            </svg>
        )}
    </span>
);

/** 全站多选勾选框，选中态跟随主题色。 */
const Checkbox: React.FC<CheckboxProps> = ({ checked, indeterminate, onChange, label, disabled, className = '', ...aria }) => {
    if (!onChange) return <span className={`inline-flex ${className}`}><CheckboxBox checked={checked} indeterminate={indeterminate} /></span>;
    return (
        <button
            type="button"
            role="checkbox"
            aria-checked={indeterminate && !checked ? 'mixed' : checked}
            aria-label={aria['aria-label']}
            disabled={disabled}
            onClick={event => onChange(!checked, event)}
            className={`inline-flex items-center gap-2 text-left touch-manipulation disabled:opacity-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/30 rounded-md ${className}`}
        >
            <CheckboxBox checked={checked} indeterminate={indeterminate} />
            {/* 标签字号和颜色跟随所在位置继承：深色页面（首次启动确认页）也在用 */}
            {label != null && <span className="min-w-0">{label}</span>}
        </button>
    );
};

export default Checkbox;
