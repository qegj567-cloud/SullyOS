// 自定义 App 的源码页：只读显示 manifest 和 app.js 原文。运行页菜单和应用管理共用。
// 代码可能有几 MB，放进原生只读 textarea，不逐行渲染成节点。
import React from 'react';
import { ArrowLeft } from '@phosphor-icons/react';
import { useLocalBackHandler } from '../../hooks/useLocalBackHandler';
import type { InstalledCustomApp } from '../../utils/customApps/types';

const CustomAppSource: React.FC<{ app: InstalledCustomApp; onClose: () => void }> = ({ app, onClose }) => {
  useLocalBackHandler(() => { onClose(); return true; }, 30);

  return (
    <div className="absolute inset-0 z-30 flex flex-col bg-slate-50">
      <div className="bg-white border-b border-slate-100 shrink-0" style={{ paddingTop: 'var(--chrome-top)' }}>
        <div className="h-14 flex items-center gap-2 px-4">
          <button onClick={onClose} aria-label="返回" className="p-2 -ml-2 rounded-full hover:bg-black/5 active:scale-90 transition-transform">
            <ArrowLeft size={22} weight="bold" className="text-slate-600" />
          </button>
          <h1 className="min-w-0 truncate text-lg font-semibold text-slate-800">源码 · {app.manifest.name}</h1>
        </div>
      </div>
      <div className="flex-1 min-h-0 flex flex-col gap-3 p-4">
        <section className="shrink-0">
          <h2 className="mb-1 text-xs font-bold text-slate-500">manifest.json</h2>
          <pre className="max-h-40 overflow-auto rounded-xl bg-white border border-slate-100 p-3 font-mono text-[11px] leading-relaxed text-slate-700 select-text whitespace-pre-wrap break-all">
            {JSON.stringify(app.manifest, null, 2)}
          </pre>
        </section>
        <section className="flex-1 min-h-0 flex flex-col">
          <h2 className="mb-1 text-xs font-bold text-slate-500">app.js</h2>
          <textarea
            readOnly
            value={app.code}
            spellCheck={false}
            wrap="off"
            aria-label="app.js 源码"
            className="flex-1 min-h-0 w-full resize-none rounded-xl bg-white border border-slate-100 p-3 font-mono text-[11px] leading-relaxed text-slate-700 outline-none"
          />
        </section>
      </div>
    </div>
  );
};

export default CustomAppSource;
