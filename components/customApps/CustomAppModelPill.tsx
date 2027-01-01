// 自定义 App 调模型的确认胶囊，对话、识图、语音合成共用，标明是哪一种。设计见 docs/custom-apps.md「调模型」「识图与语音合成」。
// 挂在 PhoneShell，是 App 容器的兄弟节点，隔离框够不着。不挡操作：外层不接点击、不加遮罩，不算弹窗。
// 名字和用途来自不可信的包：各自截断、放进和按钮区分得开的格子里，长用途不能把按钮挤走或冒充界面文字。
// 三种胶囊都有「拒绝」「这次打开期间都同意」「同意本次」。对话的胶囊上故意没有「不再询问」：长期授权只能在应用管理里打开，手滑点不出来。
// 识图和语音合成只在过审的 App 上多一个「不再提醒」（按用途记，语音合成再按角色），应用管理里可以收回；没过审的没有。
// 一次请几位角色各调一次时（sully.model.confirm）合成一颗，列出每一位和总次数。
// 它单独放在按钮行下面、做成文字按钮：四个并排在窄屏上挤不下，而且永久的那一项不该和一次性的几项挨着、一样醒目。
// 写入确认「让 AI 判断」期间的那颗小胶囊也画在这里：两颗同时在时上下叠着，调模型的在上（它有 60 秒的时限）。
// 点它只是把确认框展开回来，判断照常跑；展开着时这颗不画。
// 调模型失败的原因也写在这里，App 自己只收到短码、说不清原因；留到用户关掉、App 再次调模型或关掉为止。
// 拒绝一次写入后的「已拒绝 · 举报」也在这里，几秒后自己消失；举报面板由运行页打开，不在确认框里多加一步。
// 全局的「查看报错」胶囊（StatusBar）也在这一处，它亮着时这里整组往下让一格（--sully-error-pill-space，由 StatusBar 设）。
import React from 'react';
import { useOS } from '../../context/OSContext';
import { X } from '@phosphor-icons/react';
import { answerCustomAppPrompt, dismissCustomAppModelFailure, openCustomAppWriteReport, setCustomAppWriteJudgeExpanded, useCustomAppPrompts, type PendingCustomAppPrompt } from '../../utils/customApps/prompts';
import type { CustomAppModelKind } from '../../utils/customApps/types';
import { modelPurposeKind } from '../../utils/customApps/types';
import CustomAppIcon from './CustomAppIcon';

/** 胶囊上的类型标记。 */
export const MODEL_KIND_TEXT: Record<CustomAppModelKind, string> = { chat: '对话', vision: '识图', speech: '语音合成' };

type ModelPrompt = PendingCustomAppPrompt & { prompt: { kind: 'model' } };

const button = 'flex-1 rounded-xl px-2 py-2 text-xs font-bold leading-tight active:scale-95 transition-transform';

const CustomAppModelPill: React.FC = () => {
  const { characters } = useOS();
  const { prompts, rejectedWrite, modelFailure } = useCustomAppPrompts();
  const current = prompts.find((item): item is ModelPrompt => item.prompt.kind === 'model');
  // 同一时间最多一个判断在跑
  const judging = prompts.find((item) => item.judge?.state === 'running' && !item.judge.expanded);
  if (!current && !judging && !rejectedWrite && !modelFailure) return null;

  return (
    <div className="absolute left-0 w-full flex flex-col items-center gap-2 px-4 z-[66] pointer-events-none"
      style={{ top: 'calc(max(1.75rem, calc(var(--chrome-top, 1.5rem) + 0.25rem)) + var(--sully-error-pill-space, 0px))' }}>
      {current && <ModelConfirm current={current} characters={characters} />}
      {modelFailure && (
        <div role="alert" className="pointer-events-auto flex w-full max-w-sm items-start gap-2 rounded-2xl bg-white py-1 pl-3 pr-1 shadow-[0_8px_30px_rgba(0,0,0,0.25)] border border-slate-100 animate-fade-in">
          <CustomAppIcon name={modelFailure.app.name} icon={modelFailure.app.icon} className="mt-2.5 w-5 h-5 rounded-md text-[10px]" />
          <div className="min-w-0 flex-1 py-2.5 text-xs leading-5 text-slate-600">
            <p className="flex min-w-0 font-semibold text-slate-800">
              <span className="min-w-0 truncate">{modelFailure.app.name}</span>
              <span className="shrink-0">：{MODEL_KIND_TEXT[modelFailure.modelKind]}未完成</span>
            </p>
            <p className="break-words">{modelFailure.failure.title}。{modelFailure.failure.action}</p>
          </div>
          <button onClick={dismissCustomAppModelFailure} aria-label="关闭提示" className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-slate-500 active:scale-90 transition-transform"><X size={16} weight="bold" /></button>
        </div>
      )}
      {judging && (
        <button onClick={() => setCustomAppWriteJudgeExpanded(judging, true)} aria-label={`「${judging.app.name}」AI 判断中，点按展开`}
          data-pill="app" className="pointer-events-auto flex max-w-full items-center gap-2 rounded-full bg-white px-3 py-2 shadow-[0_8px_30px_rgba(0,0,0,0.25)] border border-slate-100 active:scale-95 transition-transform animate-fade-in sully-pill">
          <CustomAppIcon name={judging.app.name} icon={judging.app.icon} className="w-5 h-5 rounded-md text-[10px]" />
          <span className="min-w-0 truncate text-xs font-semibold text-slate-800 sully-pill-title">{judging.app.name}</span>
          <span className="w-3 h-3 shrink-0 rounded-full border-2 border-primary/30 border-t-primary animate-spin sully-pill-icon" />
          <span className="shrink-0 text-xs text-slate-500 sully-pill-note">AI 判断中</span>
        </button>
      )}
      {rejectedWrite && (
        <div className="pointer-events-auto flex max-w-full items-center gap-2 rounded-full bg-white px-3 py-2 shadow-[0_8px_30px_rgba(0,0,0,0.25)] border border-slate-100 animate-fade-in">
          <CustomAppIcon name={rejectedWrite.app.name} icon={rejectedWrite.app.icon} className="w-5 h-5 rounded-md text-[10px]" />
          <span className="min-w-0 truncate text-xs font-semibold text-slate-800">{rejectedWrite.app.name}</span>
          <span className="shrink-0 text-xs text-slate-500">已拒绝 ·</span>
          <button onClick={() => openCustomAppWriteReport(rejectedWrite)} className="relative before:absolute before:-inset-x-2 before:-inset-y-2.5 before:content-[''] shrink-0 text-xs font-bold text-primary-text active:opacity-60">举报</button>
        </div>
      )}
    </div>
  );
};

const ModelConfirm: React.FC<{ current: ModelPrompt; characters: { id: string; name: string }[] }> = ({ current, characters }) => {
  const { app, prompt } = current;
  const nameOf = (id: string) => characters.find((item) => item.id === id)?.name;
  const characterName = prompt.characterId ? nameOf(prompt.characterId) : undefined;
  const answer = (value: 'once' | 'session' | 'always' | 'deny') => answerCustomAppPrompt(current, value);
  const kind = modelPurposeKind(prompt.purpose);

  return (
    <div role="alertdialog" aria-label={`「${app.name}」请求调用模型`}
      className="pointer-events-auto w-full max-w-sm rounded-2xl bg-white p-3 shadow-[0_8px_30px_rgba(0,0,0,0.25)] border border-slate-100 animate-fade-in">
      <div className="flex items-center gap-2">
        <CustomAppIcon name={app.name} icon={app.icon} className="w-6 h-6 rounded-md text-xs" />
        <span className="min-w-0 truncate text-sm font-semibold text-slate-800">{app.name}</span>
        <span className="shrink-0 text-xs text-slate-500">请求调用模型</span>
        <span className="shrink-0 rounded-full bg-primary/10 px-1.5 py-0.5 text-[11px] font-bold text-primary-text">{MODEL_KIND_TEXT[kind]}</span>
      </div>
      <p className="mt-2 rounded-lg bg-slate-100 px-2.5 py-1.5 text-xs text-slate-700 break-words line-clamp-3">{prompt.purpose.label}</p>
      {/* 一批的名字要全部列出来：同意的就是这几位各一次。名字过长时各自截断，不能把次数挤走 */}
      {prompt.batch && (
        <div className="mt-1.5 text-xs text-slate-500">
          <p className="flex max-h-24 flex-wrap overflow-y-auto">
            <span>以</span>
            {prompt.batch.map((id) => (
              <span key={id} className="inline-flex max-w-full"><span className="max-w-[7em] truncate">「{nameOf(id)}</span><span>」</span></span>
            ))}
            <span>的身份</span>
          </p>
          <p className="mt-0.5">各调用一次，共 {prompt.batch.length} 次</p>
        </div>
      )}
      {characterName && (
        <p className="mt-1.5 flex min-w-0 text-xs text-slate-500">
          <span className="shrink-0">以</span>
          <span className="min-w-0 truncate">「{characterName}</span>
          <span className="shrink-0">」{kind === 'speech' ? '的声音' : '的身份'}</span>
        </p>
      )}
      <div className="mt-2.5 flex gap-2">
        <button onClick={() => answer('deny')} className={`${button} bg-slate-100 text-slate-600`}>拒绝</button>
        <button onClick={() => answer('session')} className={`${button} bg-slate-100 text-slate-600`}>这次打开期间都同意</button>
        <button onClick={() => answer('once')} className={`${button} bg-primary-fill text-on-primary`}>{prompt.batch ? `同意 ${prompt.batch.length} 次` : '同意本次'}</button>
      </div>
      {kind !== 'chat' && prompt.canSkip && (
        <div className="mt-1.5 flex justify-end">
          <button onClick={() => answer('always')} className="px-1 py-1 text-xs font-bold text-primary-text active:opacity-60">不再提醒</button>
        </div>
      )}
    </div>
  );
};

export default CustomAppModelPill;
