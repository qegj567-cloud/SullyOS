import React, { useState } from 'react';
import type { PixelAsset } from './types';
import Modal from '../../components/os/Modal';
import { useLocalBackHandler } from '../../hooks/useLocalBackHandler';

interface Props {
  asset: PixelAsset;
  onRename: (name: string) => void;
  onAddTag: (tag: string) => void;
  onRemoveTag: (tag: string) => void;
  onClose: () => void;
}

const LABEL_CLASS = 'mb-1.5 block text-[11px] font-bold text-slate-400';
const INPUT_CLASS = 'w-full min-w-0 min-h-[44px] rounded-xl bg-slate-900 px-3 text-sm text-slate-100 placeholder-slate-400 outline-none ring-1 ring-slate-600 focus:ring-amber-500';

// Safari 用回车确认拼音时 isComposing 可能已是 false，只剩 keyCode 229
const isEnter = (e: React.KeyboardEvent) => e.key === 'Enter' && !e.nativeEvent.isComposing && e.nativeEvent.keyCode !== 229;

/** 素材的编辑面板：改名、加标签、删标签。每一步随手保存，没有「保存」按钮；关闭时把没提交的输入一并存下。 */
const AssetEditSheet: React.FC<Props> = ({ asset, onRename, onAddTag, onRemoveTag, onClose }) => {
  const [name, setName] = useState(asset.name);
  const [tag, setTag] = useState('');

  const commitName = () => { if (name.trim()) onRename(name); else setName(asset.name); };
  const commitTag = () => { if (tag.trim()) onAddTag(tag); setTag(''); };
  // iOS 点按钮不会让输入框失焦，关闭时不能只靠 onBlur
  const close = () => { commitName(); commitTag(); onClose(); };
  useLocalBackHandler(() => { close(); return true; }, 40);

  return (
    <Modal isOpen darkSheet title="编辑素材" onClose={close}>
      <div className="space-y-4">
        <label className="block">
          <span className={LABEL_CLASS}>名称</span>
          <input value={name} onChange={e => setName(e.target.value)} onBlur={commitName}
            onKeyDown={e => { if (isEnter(e)) e.currentTarget.blur(); }} className={INPUT_CLASS} />
        </label>
        <div>
          <span className={LABEL_CLASS}>标签</span>
          {asset.tags.length > 0 && (
            <ul className="mb-3 flex flex-wrap gap-2">
              {asset.tags.map(t => (
                <li key={t} className="flex max-w-full items-center rounded-xl bg-slate-700 pl-3 text-sm text-slate-100">
                  <span className="min-w-0 break-words">{t}</span>
                  <button type="button" onClick={() => onRemoveTag(t)} aria-label={`删除标签${t}`}
                    className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-slate-300 hover:text-red-300 active:bg-slate-600">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.2} className="h-3.5 w-3.5" aria-hidden="true">
                      <path strokeLinecap="round" strokeLinejoin="round" d="M6 18 18 6M6 6l12 12" />
                    </svg>
                  </button>
                </li>
              ))}
            </ul>
          )}
          <div className="flex gap-2">
            {/* 失焦时不提交：键盘收起、标签增加会让下面的删除键移位，正要点的那一下会落到别的标签上 */}
            <input value={tag} onChange={e => setTag(e.target.value)} onKeyDown={e => { if (isEnter(e)) commitTag(); }}
              aria-label="新标签" placeholder="新标签" className={INPUT_CLASS} />
            <button type="button" onClick={commitTag} disabled={!tag.trim()}
              className="min-h-[44px] shrink-0 rounded-xl bg-amber-700 px-4 text-sm font-bold text-white active:scale-95 disabled:opacity-40">添加</button>
          </div>
        </div>
      </div>
    </Modal>
  );
};

export default AssetEditSheet;
