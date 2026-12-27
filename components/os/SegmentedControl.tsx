import React from 'react';

export interface SegmentedOption<T extends string | number> {
    value: T;
    label: React.ReactNode;
    disabled?: boolean;
}

interface SegmentedControlProps<T extends string | number> {
    options: readonly SegmentedOption<T>[];
    value: T;
    onChange: (value: T) => void;
    'aria-label'?: string;
    className?: string;
    /** 加在每个选项上，聊天弹窗用来挂供白框定位的类名 */
    optionClassName?: string;
    disabled?: boolean;
}

/**
 * 两三个短选项里选一个：灰色轨道铺满整行，选项等分，选中块用主题色实底。
 * 选项带说明文字、或者多到一行放不下时，用选项卡片或下拉，不用它。
 */
function SegmentedControl<T extends string | number>({ options, value, onChange, className = '', optionClassName, disabled, ...aria }: SegmentedControlProps<T>) {
    return (
        <div role="radiogroup" aria-label={aria['aria-label']} className={`flex bg-slate-50 border border-slate-200 rounded-xl p-1 gap-1 ${className}`}>
            {options.map(option => {
                const selected = option.value === value;
                return (
                    <button
                        key={String(option.value)}
                        type="button"
                        role="radio"
                        aria-checked={selected}
                        data-selected={(optionClassName && selected) || undefined}
                        disabled={disabled || option.disabled}
                        onClick={() => { if (!selected) onChange(option.value); }}
                        className={`flex-1 min-w-0 min-h-[36px] px-2 rounded-lg text-[13px] font-semibold transition-colors touch-manipulation disabled:opacity-40 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary-text ${selected ? 'bg-primary-fill text-on-primary shadow-sm' : 'text-slate-600 hover:bg-white/70'}${optionClassName ? ` ${optionClassName}` : ''}`}
                    >
                        {option.label}
                    </button>
                );
            })}
        </div>
    );
}

export default SegmentedControl;
