// 自定义 App 调模型的确认胶囊。设计见 docs/custom-apps.md「调模型」。
// 挂在 PhoneShell，是 App 容器的兄弟节点，隔离框够不着。不挡操作：外层不接点击、不加遮罩，不算弹窗。
// 名字和用途来自不可信的包：各自截断、放进和按钮区分得开的格子里，长用途不能把按钮挤走或冒充界面文字。
// 胶囊上故意没有「不再询问」：长期授权只能在应用管理里打开，手滑点不出来。
import React from 'react';
import { useOS } from '../../context/OSContext';
import { answerCustomAppPrompt, useCustomAppPrompts, type PendingCustomAppPrompt } from '../../utils/customApps/prompts';
import CustomAppIcon from './CustomAppIcon';

type ModelPrompt = PendingCustomAppPrompt & { prompt: { kind: 'model' } };

const button = 'flex-1 rounded-xl px-2 py-2 text-xs font-bold leading-tight active:scale-95 transition-transform';

const CustomAppModelPill: React.FC = () => {
  const { characters } = useOS();
  const { prompts } = useCustomAppPrompts();
  const current = prompts.find((item): item is ModelPrompt => item.prompt.kind === 'model');
  if (!current) return null;

  const { app, prompt } = current;
  const characterName = prompt.characterId ? characters.find((item) => item.id === prompt.characterId)?.name : undefined;
  const answer = (value: 'once' | 'session' | 'deny') => answerCustomAppPrompt(current, value);

  return (
    <div className="absolute left-0 w-full flex justify-center px-4 z-[66] pointer-events-none"
      style={{ top: 'max(1.75rem, calc(var(--chrome-top, 1.5rem) + 0.25rem))' }}>
      <div role="alertdialog" aria-label={`「${app.name}」要调用模型`}
        className="pointer-events-auto w-full max-w-sm rounded-2xl bg-white p-3 shadow-[0_8px_30px_rgba(0,0,0,0.25)] border border-slate-100 animate-fade-in">
        <div className="flex items-center gap-2">
          <CustomAppIcon name={app.name} icon={app.icon} className="w-6 h-6 rounded-md text-xs" />
          <span className="min-w-0 truncate text-sm font-semibold text-slate-800">{app.name}</span>
          <span className="shrink-0 text-xs text-slate-500">要调用模型</span>
        </div>
        <p className="mt-2 rounded-lg bg-slate-100 px-2.5 py-1.5 text-xs text-slate-700 break-words line-clamp-3">{prompt.purpose.label}</p>
        {characterName && (
          <p className="mt-1.5 flex min-w-0 text-xs text-slate-500">
            <span className="shrink-0">以</span>
            <span className="min-w-0 truncate">「{characterName}</span>
            <span className="shrink-0">」的身份</span>
          </p>
        )}
        <div className="mt-2.5 flex gap-2">
          <button onClick={() => answer('deny')} className={`${button} bg-slate-100 text-slate-600`}>拒绝</button>
          <button onClick={() => answer('session')} className={`${button} bg-slate-100 text-slate-600`}>这次打开期间都同意</button>
          <button onClick={() => answer('once')} className={`${button} bg-primary text-white`}>同意这一次</button>
        </div>
      </div>
    </div>
  );
};

export default CustomAppModelPill;
