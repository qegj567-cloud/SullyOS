import React from 'react';
import type { CharacterUserPersona } from '../../utils/userPersona';
import { FIELD_CLASS, FIELD_LABEL_CLASS } from '../os/fieldStyles';

const FIELDS = [
    { key: 'name', label: '名字 / 称呼', placeholder: '留空沿用档案里的名字' },
    { key: 'appearance', label: '外貌', placeholder: '在 TA 面前的样子' },
    { key: 'supplement', label: '补充设定', placeholder: '只对这个角色补充的设定' },
] as const;

export default function CharacterUserPersonaEditor({ value = {}, onChange }: { value?: CharacterUserPersona; onChange: (value: CharacterUserPersona) => void }) {
    const fieldClass = `${FIELD_CLASS} block`;
    return <section className="border-t border-slate-100 pt-4 mt-4">
        <h3 className="text-sm font-bold text-slate-700">额外信息</h3>
        <p className="text-xs text-slate-500 my-3">留空沿用个人档案。这里只补充同一个人的不同侧面，原有经历与关系继续保留；另一个身份请使用新用户空间。</p>
        {FIELDS.map(({ key, label, placeholder }) => <label key={key} className="block my-3"><span className={FIELD_LABEL_CLASS}>{label}</span>
            {/* 名字是单行内容，用单行输入框；外貌和补充设定可能写几行，用不可拉伸的多行框 */}
            {key === 'name'
                ? <input value={value[key] || ''} onChange={e => onChange({ ...value, [key]: e.target.value })} placeholder={placeholder} className={fieldClass} />
                : <textarea value={value[key] || ''} onChange={e => onChange({ ...value, [key]: e.target.value })} placeholder={placeholder} rows={3} className={`${fieldClass} resize-none`} />}
        </label>)}
        <p className="text-xs text-slate-500 mt-3">修改自动保存，仅对当前角色生效。</p>
    </section>;
}
