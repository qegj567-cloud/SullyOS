import React from 'react';
import { Check } from '@phosphor-icons/react';

/** 「几家里选一家」列表行前面的圆点：选中时主题色实底加对勾。角色语音引擎和语音转文字两张列表共用。 */
export default function ChoiceMark({ checked, className = '' }: { checked: boolean; className?: string }) {
  return (
    <span aria-hidden="true" className={`grid size-5 shrink-0 place-items-center rounded-full border ${checked ? 'border-primary-fill bg-primary-fill text-on-primary' : 'border-slate-300 bg-white'} ${className}`}>
      {checked && <Check size={13} weight="bold" />}
    </span>
  );
}
