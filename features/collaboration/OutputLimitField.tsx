import React, { useEffect, useRef, useState } from 'react';

/** 「单次最大输出」。输完再提交：失去焦点、按回车或面板关闭时写一次，不是正整数就退回原来的值。 */
const OutputLimitField: React.FC<{ value?: number; onCommit: (value: number | undefined) => void }> = ({ value, onCommit }) => {
  const [text, setText] = useState(String(value ?? ''));
  useEffect(() => { setText(String(value ?? '')); }, [value]);
  const commit = () => {
    const raw = text.trim();
    const count = Number(raw);
    if (raw && !(Number.isSafeInteger(count) && count > 0)) { setText(String(value ?? '')); return; }
    const next = raw ? count : undefined;
    if (next !== value) onCommit(next);
  };
  // 系统返回键直接关掉面板时不会触发失去焦点
  const commitRef = useRef(commit);
  commitRef.current = commit;
  useEffect(() => () => commitRef.current(), []);
  return (
    <label className="block">
      <span className="block text-xs font-semibold text-slate-700">单次最大输出</span>
      <input
        type="number"
        inputMode="numeric"
        min={1}
        step={1}
        value={text}
        placeholder="留空使用默认值"
        onChange={event => setText(event.target.value)}
        onBlur={commit}
        onKeyDown={event => { if (event.key === 'Enter') event.currentTarget.blur(); }}
        className="mt-2 w-full rounded-2xl border border-slate-200 bg-white px-4 py-3 text-sm text-slate-800 outline-none focus:border-slate-400"
      />
      <span className="mt-2 block text-xs leading-relaxed text-slate-500">以 Token 计，两种协同模式共用，与聊天的「最大生成 Token」互不影响；不足 8000 时按 8000 发送。</span>
    </label>
  );
};

export default OutputLimitField;
