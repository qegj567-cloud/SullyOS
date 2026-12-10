// 盖在运行页隔离框上的确认：挑角色、授权、碰到调模型的保险上限。调模型的确认是顶部胶囊，不在这里。
// 设计见 docs/custom-apps.md「开放接口」「调模型」。画在主应用这一层，App 够不着。
// App 的名字和图标来自不可信的包：名字单独放在头部一行、截断显示，不拼进问句里，免得超长名字伪装成界面文字。
import React from 'react';
import { useOS } from '../../context/OSContext';
import { useLocalBackHandler } from '../../hooks/useLocalBackHandler';
import { useModalOpenMarker } from '../../utils/modalOpenMarker';
import { answerCustomAppPrompt, useCustomAppPrompts, type CustomAppPrompt, type PendingCustomAppPrompt } from '../../utils/customApps/prompts';
import type { CustomAppGrantRequest } from '../../utils/customApps/hostApi';
import TokenImg from '../os/TokenImg';
import CustomAppIcon, { customAppInitial } from './CustomAppIcon';

/** 角色头像；没有头像时用名字首字。 */
export const CharacterAvatar: React.FC<{ name: string; avatar?: string; className: string }> = ({ name, avatar, className }) => avatar
  ? <TokenImg value={avatar} alt="" className={`${className} object-cover shrink-0`} />
  : <div className={`${className} bg-slate-200 text-slate-600 font-bold flex items-center justify-center shrink-0`}>{customAppInitial(name)}</div>;

type PromptOf<K extends CustomAppPrompt['kind']> = PendingCustomAppPrompt & { prompt: { kind: K } };
type LayerPrompt = PromptOf<'pick' | 'grant' | 'over-limit'>;

const button = 'flex-1 py-2.5 rounded-xl text-sm font-bold active:scale-95 transition-transform';
const secondary = `${button} bg-slate-100 text-slate-600`;
const primary = `${button} bg-primary text-white`;

const OVER_LIMIT_TEXT = {
  rate: '一分钟内调了很多次模型，要继续吗？',
  daily: '今天已经调了很多次模型，要继续吗？',
} as const;

const CustomAppPromptLayer: React.FC<{ appId: string; unreviewed: boolean }> = ({ appId, unreviewed }) => {
  const { characters } = useOS();
  const { prompts } = useCustomAppPrompts();
  const current = prompts.find((item): item is LayerPrompt => item.app.id === appId && item.prompt.kind !== 'model');

  // 返回键等于取消 / 拒绝。层级低于源码页、日志页和菜单（30），它们盖在这层上面。
  const dismiss = () => {
    if (!current) return false;
    if (current.prompt.kind === 'pick') answerCustomAppPrompt(current as PromptOf<'pick'>, null);
    else if (current.prompt.kind === 'grant') answerCustomAppPrompt(current as PromptOf<'grant'>, false);
    else answerCustomAppPrompt(current as PromptOf<'over-limit'>, false);
    return true;
  };
  useLocalBackHandler(dismiss, 25, !!current);
  useModalOpenMarker(!!current);

  if (!current) return null;
  const { app, prompt } = current;
  const characterName = (id: string) => characters.find((item) => item.id === id)?.name ?? '已删除的角色';
  const grantText = (request: CustomAppGrantRequest) => request.permission === 'user.profile'
    ? '想读取你的名字和人设'
    : request.permission === 'chat.read'
      ? `想读取你和「${characterName(request.characterId)}」最近的聊天`
      : `想查询「${characterName(request.characterId)}」的记忆`;
  const BUNDLE_TEXT = { 'chat.read': '最近的聊天', 'memory.recall': '记忆' } as const;

  let body: React.ReactNode;
  let actions: React.ReactNode;
  if (prompt.kind === 'pick') {
    const answer = (id: string | null) => answerCustomAppPrompt(current as PromptOf<'pick'>, id);
    body = (
      <>
        <p className="text-base font-bold text-slate-800">想要一个角色</p>
        <p className="mt-1 text-xs text-slate-500">
          选中的角色的名字、头像和设定{prompt.bundle.length > 0 && `，连同${prompt.bundle.map((item) => BUNDLE_TEXT[item]).join('和')}，`}会交给它
        </p>
        <div className="mt-3 max-h-[45vh] overflow-y-auto -mx-1 space-y-1">
          {characters.length === 0
            ? <p className="py-6 text-center text-sm text-slate-400">还没有角色</p>
            : characters.map((character) => (
              <button
                key={character.id}
                onClick={() => answer(character.id)}
                className="w-full flex items-center gap-3 rounded-xl px-2 py-2 text-left active:bg-slate-100"
              >
                <CharacterAvatar name={character.name} avatar={character.avatar} className="w-9 h-9 rounded-full text-sm" />
                <span className="min-w-0 flex-1 truncate text-sm text-slate-700">{character.name}</span>
              </button>
            ))}
        </div>
      </>
    );
    actions = <button onClick={() => answer(null)} className={secondary}>{prompt.required ? '拒绝' : '取消'}</button>;
  } else if (prompt.kind === 'grant') {
    const answer = (allow: boolean) => answerCustomAppPrompt(current as PromptOf<'grant'>, allow);
    body = <p className="text-base font-bold text-slate-800 break-words">{grantText(prompt.request)}</p>;
    actions = (
      <>
        <button onClick={() => answer(false)} className={secondary}>拒绝</button>
        <button onClick={() => answer(true)} className={primary}>允许</button>
      </>
    );
  } else {
    const answer = (go: boolean) => answerCustomAppPrompt(current as PromptOf<'over-limit'>, go);
    body = (
      <>
        <p className="text-base font-bold text-slate-800">{OVER_LIMIT_TEXT[prompt.limit]}</p>
        <p className="mt-1 text-xs text-slate-500">继续的话会接着消耗你的 API 额度</p>
      </>
    );
    actions = (
      <>
        <button onClick={() => answer(false)} className={secondary}>停下</button>
        <button onClick={() => answer(true)} className={primary}>继续</button>
      </>
    );
  }

  return (
    <div className="absolute inset-0 z-[25] flex items-center justify-center p-6 bg-black/40">
      <div role="dialog" aria-modal="true" className="w-full max-w-xs rounded-2xl bg-white p-5 shadow-2xl">
        <div className="mb-3 flex items-center gap-2">
          <CustomAppIcon name={app.name} icon={app.icon} className="w-7 h-7 rounded-lg text-sm" />
          <span className="min-w-0 truncate text-sm font-semibold text-slate-600">{app.name}</span>
          {unreviewed && prompt.kind === 'grant' && (
            <span className="shrink-0 rounded-full bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-700">未经审核</span>
          )}
          {/* 包里标成必需的：启动前问，拒绝或取消就退出 App */}
          {prompt.kind !== 'over-limit' && prompt.required && (
            <span className="shrink-0 rounded-full bg-slate-100 px-1.5 py-0.5 text-[10px] font-bold text-slate-600">必需</span>
          )}
        </div>
        {body}
        <div className="mt-4 flex gap-3">{actions}</div>
      </div>
    </div>
  );
};

export default CustomAppPromptLayer;
