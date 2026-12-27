import React from 'react';

/**
 * 私聊转账和群聊红包共用的金额框：带标签和 ¥ 前缀，单位全站写「¥」。
 * 用 inputMode="decimal" 的文本框代替 type="number"，手机弹数字键盘、也不露浏览器自带的上下箭头。
 */
export default function TransferAmountInput({ value, onChange, label = '金额', autoFocus }: {
    value: string;
    onChange: (value: string) => void;
    label?: string;
    autoFocus?: boolean;
}) {
    return (
        <label className="block">
            <span className="mb-1.5 block text-xs font-bold text-slate-500 sully-chat-dialog-label">{label}</span>
            <span className="flex items-center gap-2 rounded-2xl bg-slate-100 px-5 py-3.5 sully-chat-dialog-input-wrap">
                <span className="text-lg font-bold text-slate-400 sully-chat-dialog-icon">¥</span>
                <input
                    type="text"
                    inputMode="decimal"
                    value={value}
                    onChange={e => onChange(e.target.value.replace(/[^\d.]/g, '').replace(/(\..*)\./g, '$1'))}
                    placeholder="0.00"
                    autoFocus={autoFocus}
                    className="min-w-0 flex-1 bg-transparent text-2xl font-bold text-slate-800 placeholder:text-slate-300 outline-none sully-chat-dialog-input"
                />
            </span>
        </label>
    );
}
