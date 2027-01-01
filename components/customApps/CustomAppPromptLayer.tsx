// 盖在运行页隔离框上的确认：挑角色、选图片、授权、写入、联网、碰到调模型的保险上限。调模型的确认是顶部胶囊，不在这里。
// 选图弹窗里点「选择图片」才拉起系统的文件选择器：拉起它的是宿主页面里的一次真实点按，各平台都放行；这一步也就是用户的逐次同意。
// 设计见 docs/custom-apps.md「开放接口」「调模型」「写入」。画在主应用这一层，App 够不着。
// App 的名字和图标来自不可信的包：名字单独放在头部一行、截断显示，不拼进问句里，免得超长名字伪装成界面文字。
// 写入确认在「让 AI 判断」期间收成顶部胶囊（画在 CustomAppModelPill），这里不画、不拦返回键，App 照常能用。
// 点胶囊展开后确认框回来，判断照常跑：原来放结论的地方显示等待，返回键和「收起」都是收回胶囊，直接答复才中止判断。
// 用户点了「已拒绝 · 举报」胶囊后，举报面板也画在这一层；App 关掉时随运行页一起收掉。
import React, { useEffect, useRef, useState } from 'react';
import { useOS } from '../../context/OSContext';
import { useLocalBackHandler } from '../../hooks/useLocalBackHandler';
import { useModalOpenMarker } from '../../utils/modalOpenMarker';
import { answerCustomAppPrompt, backCustomAppPrompt, canJudgeCustomAppWrite, closeCustomAppWriteReport, setCustomAppWriteJudgeExpanded, startCustomAppWriteJudge, useCustomAppPrompts, type CustomAppPrompt, type PendingCustomAppPrompt } from '../../utils/customApps/prompts';
import { writeJudgeDisplayText } from '../../utils/customApps/writeJudge';
import { encodePickedImage } from '../../utils/customApps/imagePick';
import type { CustomAppModelKind } from '../../utils/customApps/types';
import { RESTORE_HELD_GRANTS, type CustomAppCharacterPermission, type CustomAppGrantRequest } from '../../utils/customApps/hostApi';
import { WRITE_TARGET_RULES } from '../../utils/customApps/writeTargets';
import Checkbox from '../os/Checkbox';
import { FIELD_CLASS } from '../os/fieldStyles';
import CustomAppHtmlPreview from './CustomAppHtmlPreview';
import CustomAppHeldGrants from './CustomAppHeldGrants';
import CustomAppIcon from './CustomAppIcon';
import CustomAppReportPanel from './CustomAppReportPanel';
import { CharacterAvatar } from './CustomAppGrantRows';

type PromptOf<K extends CustomAppPrompt['kind']> = PendingCustomAppPrompt & { prompt: { kind: K } };
type LayerPrompt = PromptOf<'pick' | 'pick-many' | 'image' | 'grant' | 'write' | 'network-secret' | 'network-host' | 'network-request' | 'over-limit'>;

const button = 'flex-1 py-2.5 rounded-xl text-sm font-bold active:scale-95 transition-transform';
const secondary = `${button} bg-slate-100 text-slate-600`;
const primary = `${button} bg-primary-fill text-on-primary`;

/** 碰到保险上限时的问句里，各调用类型的说法。 */
const OVER_LIMIT_ACTION: Record<CustomAppModelKind, string> = { chat: '多次调用模型', vision: '多次识图', speech: '多次合成语音' };
const OVER_LIMIT_WHEN = { rate: '一分钟内', daily: '今天已' } as const;
export const NETWORK_ALLOW_DELAY_MS = 500;

const CustomAppPromptLayer: React.FC<{ appId: string; unreviewed: boolean }> = ({ appId, unreviewed }) => {
  const { characters } = useOS();
  const { prompts, reportWrite } = useCustomAppPrompts();
  const current = prompts.find((item): item is LayerPrompt => item.app.id === appId && item.prompt.kind !== 'model');
  // 写入确认里「此入口不再询问」、联网确认里「这次打开期间都同意」的勾选。换了一个确认就回到不勾。
  const [noAsk, setNoAsk] = useState<{ id: number; checked: boolean }>({ id: 0, checked: false });
  const noAskChecked = noAsk.id === current?.id && noAsk.checked;
  // 一次挑几个角色时勾了谁（按勾的先后）、另外勾了哪几项授权。同样换一个确认就清空。
  const [many, setMany] = useState<{ id: number; ids: string[]; extra: CustomAppCharacterPermission[] }>({ id: 0, ids: [], extra: [] });
  // 联网缺密钥时用户填的值，只在这里待到点「确定」
  const [secret, setSecret] = useState<{ id: number; value: string }>({ id: 0, value: '' });
  const secretText = secret.id === current?.id ? secret.value : '';
  // 联网的「允许」在弹窗出现半秒后才能点：App 可以诱导用户连点，再让弹窗正好出现在落点上
  const [armedId, setArmedId] = useState(0);
  const currentId = current?.id;
  useEffect(() => {
    if (currentId === undefined) return;
    const timer = setTimeout(() => setArmedId(currentId), NETWORK_ALLOW_DELAY_MS);
    return () => clearTimeout(timer);
  }, [currentId]);
  const armed = armedId === currentId;
  // 选图：系统选择器由隐藏的文件框拉起；选好后在宿主这边重新编码，期间按钮不可点
  const fileInput = useRef<HTMLInputElement>(null);
  const [imageState, setImageState] = useState<{ id: number; state: 'working' | 'failed' }>({ id: 0, state: 'failed' });
  const imageWorking = imageState.id === current?.id && imageState.state === 'working';
  const imageFailed = imageState.id === current?.id && imageState.state === 'failed';
  const judge = current?.judge;
  const judging = judge?.state === 'running';
  // 判断中默认收成胶囊，展开了才画
  const open = !!current && (judge?.state !== 'running' || !!judge.expanded);

  // 返回键等于取消 / 拒绝；判断中展开着时是收起，判断照常跑。层级低于源码页、日志页和菜单（30），它们盖在这层上面。
  const dismiss = () => {
    if (!current) return false;
    backCustomAppPrompt(current);
    return true;
  };
  useLocalBackHandler(dismiss, 25, open);
  useModalOpenMarker(open);

  // 盖在确认框之上：举报期间又来了新的确认，关掉面板就能看到
  const report = reportWrite?.app.id === appId
    ? <CustomAppReportPanel key={`${reportWrite.run}:${reportWrite.purpose.id}`} appId={appId} write={reportWrite} onClose={closeCustomAppWriteReport} />
    : null;
  if (!current || !open) return report;
  const { app, prompt } = current;
  const characterName = (id: string) => characters.find((item) => item.id === id)?.name ?? '已删除的角色';
  const grantText = (request: CustomAppGrantRequest) => request.permission === 'user.profile'
    ? '请求读取你的名字和人设'
    : request.permission === 'chat.read'
      ? `请求读取你和「${characterName(request.characterId)}」最近的聊天`
      : request.permission === 'memory.recall'
        ? `请求读取「${characterName(request.characterId)}」的记忆`
        : `请求读取「${characterName(request.characterId)}」的纪念日`;
  const BUNDLE_TEXT = { 'chat.read': '最近的聊天', 'memory.recall': '记忆', 'calendar.read': '纪念日' } as const;
  /** 甲、乙和丙 */
  const listText = (items: string[]) => (items.length > 1 ? `${items.slice(0, -1).join('、')}和${items[items.length - 1]}` : items.join(''));
  const providedText = (bundle: CustomAppCharacterPermission[]) => (
    <p className="mt-1 text-xs text-slate-500">
      选中的角色的名字、头像、设定和挂载的世界书{bundle.length > 0 && `，连同${listText(bundle.map((item) => BUNDLE_TEXT[item]))}，`}将提供给此应用
    </p>
  );

  let body: React.ReactNode;
  let actions: React.ReactNode;
  if (prompt.kind === 'pick') {
    const answer = (id: string | null) => answerCustomAppPrompt(current as PromptOf<'pick'>, id);
    body = (
      <>
        <p className="text-base font-bold text-slate-800">请求选择角色</p>
        {providedText(prompt.bundle)}
        <div className="mt-3 max-h-[45vh] overflow-y-auto -mx-1 space-y-1">
          {characters.length === 0
            ? <p className="py-6 text-center text-sm text-slate-500">暂无角色</p>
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
  } else if (prompt.kind === 'pick-many') {
    const { ids, extra } = many.id === current.id ? many : { ids: [] as string[], extra: [] as CustomAppCharacterPermission[] };
    const toggle = <T,>(list: T[], item: T) => (list.includes(item) ? list.filter((other) => other !== item) : [...list, item]);
    const answer = (result: { ids: string[]; extra: CustomAppCharacterPermission[] } | null) => answerCustomAppPrompt(current as PromptOf<'pick-many'>, result);
    body = (
      <>
        <p className="text-base font-bold text-slate-800">请求选择多位角色</p>
        {providedText(prompt.bundle)}
        <div className="mt-3 max-h-[40vh] overflow-y-auto -mx-1 space-y-1">
          {characters.length === 0
            ? <p className="py-6 text-center text-sm text-slate-500">暂无角色</p>
            : characters.map((character) => (
              <button
                key={character.id}
                role="checkbox"
                aria-checked={ids.includes(character.id)}
                onClick={() => setMany({ id: current.id, ids: toggle(ids, character.id), extra })}
                className="w-full flex items-center gap-3 rounded-xl px-2 py-2 text-left active:bg-slate-100"
              >
                <CharacterAvatar name={character.name} avatar={character.avatar} className="w-9 h-9 rounded-full text-sm" />
                <span className="min-w-0 flex-1 truncate text-sm text-slate-700">{character.name}</span>
                <Checkbox checked={ids.includes(character.id)} />
              </button>
            ))}
        </div>
        {/* 默认不勾：没勾的照旧在用到时逐位询问 */}
        {prompt.offer.length > 0 && (
          <div className="mt-3 border-t border-slate-100 pt-1">
            {prompt.offer.map((item) => (
              <Checkbox
                key={item}
                checked={extra.includes(item)}
                onChange={() => setMany({ id: current.id, ids, extra: toggle(extra, item) })}
                label={<span className="text-xs text-slate-600">同时允许读取{BUNDLE_TEXT[item]}</span>}
                className="min-h-10 w-full"
              />
            ))}
          </div>
        )}
      </>
    );
    actions = (
      <>
        <button onClick={() => answer(null)} className={secondary}>取消</button>
        <button onClick={() => answer({ ids, extra })} disabled={ids.length === 0} className={`${primary} disabled:opacity-50`}>{ids.length > 0 ? `选择 ${ids.length} 位` : '选择'}</button>
      </>
    );
  } else if (prompt.kind === 'image') {
    const pending = current as PromptOf<'image'>;
    const onFile = (event: React.ChangeEvent<HTMLInputElement>) => {
      const file = event.target.files?.[0];
      // 同一个文件再选一次也要触发
      event.target.value = '';
      if (!file) return;
      setImageState({ id: pending.id, state: 'working' });
      void encodePickedImage(file).then((image) => {
        if (image) answerCustomAppPrompt(pending, image);
        else setImageState({ id: pending.id, state: 'failed' });
      });
    };
    body = (
      <>
        <p className="text-base font-bold text-slate-800">请求选择图片</p>
        {imageFailed && <p className="mt-1 text-xs text-amber-700">此图片无法使用，请更换图片</p>}
        <input ref={fileInput} type="file" accept="image/*" className="hidden" onChange={onFile} />
      </>
    );
    actions = (
      <>
        <button onClick={() => answerCustomAppPrompt(pending, null)} className={secondary}>取消</button>
        <button onClick={() => fileInput.current?.click()} disabled={imageWorking} className={`${primary} disabled:opacity-50`}>
          {imageWorking ? '处理中' : '选择图片'}
        </button>
      </>
    );
  } else if (prompt.kind === 'grant') {
    const answer = (allow: boolean) => answerCustomAppPrompt(current as PromptOf<'grant'>, allow);
    body = <p className="text-base font-bold text-slate-800 break-words">{grantText(prompt.request)}</p>;
    actions = (
      <>
        <button onClick={() => answer(false)} className={secondary}>拒绝</button>
        <button onClick={() => answer(true)} className={primary}>允许</button>
      </>
    );
  } else if (prompt.kind === 'write') {
    const answer = (result: 'allow' | 'always' | 'deny') => answerCustomAppPrompt(current as PromptOf<'write'>, result);
    // 「写到哪、以谁的名义」由宿主按入口登记的目标拼，不用包里的文案；内容原样当文本显示，不渲染。
    // HTML 卡片另有一块不联网的预览，下面照常是消毒后的源码原文，和写进去的是同一份。
    const rule = WRITE_TARGET_RULES[prompt.purpose.target];
    const many = prompt.items.length > 1;
    body = (
      <>
        <p className="text-base font-bold text-slate-800 break-words">{prompt.purpose.label}</p>
        {many && <p className="mt-1 text-xs text-slate-500">共 {prompt.items.length} 笔</p>}
        {judging && (
          <div className="mt-3 flex items-center gap-2 rounded-xl border border-primary/20 bg-primary/5 px-3 py-2.5">
            <span className="w-3 h-3 shrink-0 rounded-full border-2 border-primary/30 border-t-primary animate-spin" />
            <span className="flex-1 text-xs text-slate-600">AI 判断中</span>
            <button onClick={() => setCustomAppWriteJudgeExpanded(current, false)} className="relative before:absolute before:-inset-x-2 before:-inset-y-2.5 before:content-[''] shrink-0 text-xs font-bold text-primary-text active:opacity-60">收起</button>
          </div>
        )}
        {/* 模型的回答原样当文字显示，不渲染 */}
        {current.judge?.state === 'done' && (
          <div className="mt-3 rounded-xl border border-primary/20 bg-primary/5 p-3">
            <p className="text-xs font-bold text-primary-text">AI 判断，仅供参考</p>
            <pre className="mt-1 max-h-[22vh] overflow-y-auto whitespace-pre-wrap break-words font-sans text-xs text-slate-700 select-text">{writeJudgeDisplayText(current.judge.text)}</pre>
          </div>
        )}
        {current.judge?.state === 'failed' && <p className="mt-3 text-xs text-amber-700">{current.judge.truncated ? '判断失败：输出上限（max_tokens）太小' : ['判断失败', current.judge.failure?.title].filter(Boolean).join('：')}{current.judge.failure?.action && `。${current.judge.failure.action}`}</p>}
        {/* 一次写几笔时逐笔列全，按钮在最下面：要放行就得从每一笔旁边划过去 */}
        {prompt.items.map(({ characterId, text, card }, index) => (
          <div key={index} className={many ? 'mt-3 border-t border-slate-100 pt-3' : 'mt-1'}>
            {rule && (
              <p className="text-xs text-slate-500 break-words">
                {many && <span className="font-bold text-slate-700">{index + 1}. </span>}
                {rule.describe(prompt.purpose, characterId ? characterName(characterId) : '')}
              </p>
            )}
            {card && <div className="mt-3"><CustomAppHtmlPreview html={text} /></div>}
            <pre className={`${many ? 'mt-2' : 'mt-3'} ${card ? 'max-h-[20vh] font-mono text-xs' : `${many ? 'max-h-[24vh]' : 'max-h-[40vh]'} font-sans text-sm`} overflow-y-auto whitespace-pre-wrap break-words rounded-xl bg-slate-50 p-3 text-slate-700 select-text`}>{text}</pre>
            {card && card.textPreview && (
              <div className="mt-2 text-xs text-slate-500">
                <p>角色读到的文字</p>
                <pre className="mt-1 max-h-[14vh] overflow-y-auto whitespace-pre-wrap break-words rounded-xl bg-slate-50 p-3 font-sans text-xs text-slate-700 select-text">{card.textPreview}</pre>
              </div>
            )}
            {card && card.imageUrls.length > 0 && (
              <div className="mt-2 text-xs text-slate-500">
                <p>未加载的图片</p>
                <ul className="mt-0.5 max-h-20 overflow-y-auto space-y-0.5">
                  {card.imageUrls.map((url) => <li key={url} className="break-all font-mono text-[11px] text-slate-500">{url}</li>)}
                </ul>
              </div>
            )}
            {card && card.removed > 0 && <p className="mt-2 text-xs text-amber-700">已去掉 {card.removed} 处不允许的内容</p>}
          </div>
        ))}
        {/* 只有过审的 App 才给这一项；没过审的每次都问 */}
        {prompt.canSkip && (
          <Checkbox
            checked={noAskChecked}
            onChange={(checked) => setNoAsk({ id: current.id, checked })}
            label={<span className="text-xs text-slate-600">此入口不再询问</span>}
            className="mt-3"
          />
        )}
        {/* 不是一个决定，和「拒绝 / 允许」分开放 */}
        {canJudgeCustomAppWrite(current) && (
          <div className="mt-3 flex justify-end">
            <button onClick={() => startCustomAppWriteJudge(current)} className="rounded-full bg-primary/10 px-3 py-1.5 text-xs font-bold text-primary-text active:scale-95 transition-transform">
              让 AI 判断
            </button>
          </div>
        )}
      </>
    );
    actions = (
      <>
        <button onClick={() => answer('deny')} className={secondary}>拒绝</button>
        <button onClick={() => answer(noAskChecked ? 'always' : 'allow')} className={primary}>{many ? `允许 ${prompt.items.length} 笔` : '允许'}</button>
      </>
    );
  } else if (prompt.kind === 'network-secret') {
    const answer = (value: string | null) => {
      setSecret({ id: 0, value: '' });
      answerCustomAppPrompt(current as PromptOf<'network-secret'>, value);
    };
    // 「仅发送至哪」「由谁保管」由宿主按登记的主机写，发送前也按它核对
    body = (
      <>
        <p className="text-base font-bold text-slate-800 break-words">{prompt.secret.label}</p>
        <p className="mt-1 text-xs text-slate-500 break-all">仅发送至 {prompt.secret.host}</p>
        <p className="mt-0.5 text-xs text-slate-500">由糯米机保管，此应用无法读取</p>
        <input
          type="password"
          autoComplete="off"
          // 焦点留在 App 的输入框里的话，用户粘贴的密钥会贴给 App
          autoFocus
          aria-label={prompt.secret.label}
          value={secretText}
          onChange={(event) => setSecret({ id: current.id, value: event.target.value })}
          onKeyDown={(event) => { if (event.key === 'Enter' && secretText.trim()) answer(secretText); }}
          className={`${FIELD_CLASS} mt-3`}
        />
      </>
    );
    actions = (
      <>
        <button onClick={() => answer(null)} className={secondary}>取消</button>
        <button onClick={() => answer(secretText)} disabled={!secretText.trim()} className={`${primary} disabled:opacity-50`}>确定</button>
      </>
    );
  } else if (prompt.kind === 'network-host') {
    const answer = (result: 'allow' | 'deny') => answerCustomAppPrompt(current as PromptOf<'network-host'>, result);
    body = (
      <>
        <p className="text-base font-bold text-slate-800 break-all">请求连接 {prompt.host}</p>
        <p className="mt-2 text-sm leading-relaxed text-slate-600 break-words">
          此应用会将数据发送至 {prompt.host}。数据送达后的处理由对方决定，糯米机无法控制。请确认你信任此应用的作者，并留意发送内容中不含敏感信息。
        </p>
      </>
    );
    actions = (
      <>
        <button onClick={() => answer('deny')} className={secondary}>拒绝</button>
        <button onClick={() => answer('allow')} disabled={!armed} className={`${primary} disabled:opacity-50`}>允许</button>
      </>
    );
  } else if (prompt.kind === 'network-request') {
    const answer = (result: 'once' | 'session' | 'deny') => answerCustomAppPrompt(current as PromptOf<'network-request'>, result);
    const { method, url, headers, body: requestBody } = prompt.preview;
    // 填好值的整条请求，原样当文字显示；地址和请求头里不会有换行，App 给的值伪造不出另一行
    const lines = [`${method} ${url}`, ...headers.map(([name, value]) => `${name}: ${value}`)].join('\n');
    body = (
      <>
        <p className="text-base font-bold text-slate-800 break-words">{prompt.label}</p>
        <pre className="mt-3 max-h-[45vh] overflow-y-auto whitespace-pre-wrap break-all rounded-xl bg-slate-50 p-3 font-mono text-xs text-slate-700 select-text">{requestBody === undefined ? lines : `${lines}\n\n${requestBody}`}</pre>
        <Checkbox
          checked={noAskChecked}
          onChange={(checked) => setNoAsk({ id: current.id, checked })}
          label={<span className="text-xs text-slate-600">这次打开期间都同意</span>}
          className="mt-3"
        />
      </>
    );
    actions = (
      <>
        <button onClick={() => answer('deny')} className={secondary}>拒绝</button>
        <button onClick={() => answer(noAskChecked ? 'session' : 'once')} disabled={!armed} className={`${primary} disabled:opacity-50`}>允许</button>
      </>
    );
  } else {
    const answer = (go: boolean) => answerCustomAppPrompt(current as PromptOf<'over-limit'>, go);
    body = (
      <>
        <p className="text-base font-bold text-slate-800">{OVER_LIMIT_WHEN[prompt.limit]}{OVER_LIMIT_ACTION[prompt.modelKind]}，是否继续？</p>
        <p className="mt-1 text-xs text-slate-500">继续将消耗你的 API 额度</p>
      </>
    );
    actions = (
      <>
        <button onClick={() => answer(false)} className={secondary}>停止</button>
        <button onClick={() => answer(true)} className={primary}>继续</button>
      </>
    );
  }

  return (
    <>
    <div className="absolute inset-0 z-[25] flex items-center justify-center p-6 bg-black/40">
      <div role="dialog" aria-modal="true" className="w-full max-w-xs max-h-full overflow-y-auto rounded-2xl bg-white p-5 shadow-2xl">
        <div className="mb-3 flex items-center gap-2">
          <CustomAppIcon name={app.name} icon={app.icon} className="w-7 h-7 rounded-lg text-sm" />
          <span className="min-w-0 truncate text-sm font-semibold text-slate-600">{app.name}</span>
          {unreviewed && (prompt.kind === 'grant' || prompt.kind === 'write' || prompt.kind === 'image' || (prompt.kind === 'pick-many' && prompt.offer.length > 0)) && (
            <span className="shrink-0 rounded-full bg-amber-100 px-1.5 py-0.5 text-[11px] font-bold text-amber-700">未经审核</span>
          )}
          {/* 包里标成必需的：启动前问，拒绝或取消就退出 App */}
          {(prompt.kind === 'pick' || prompt.kind === 'grant') && prompt.required && (
            <span className="shrink-0 rounded-full bg-slate-100 px-1.5 py-0.5 text-[11px] font-bold text-slate-600">必需</span>
          )}
        </div>
        {body}
        {/* 更新后第一次打开：在问必需项的这个弹窗里顺带给出，不另弹一个 */}
        {(prompt.kind === 'pick' || prompt.kind === 'grant') && prompt.restorable && (
          <div className="mt-4 rounded-xl bg-slate-50 p-3">
            <CustomAppHeldGrants appId={app.id} listClassName="max-h-[24vh] overflow-y-auto">
              <button onClick={() => answerCustomAppPrompt(current as PromptOf<'pick' | 'grant'>, RESTORE_HELD_GRANTS)} className={`${button} border border-slate-200 bg-white text-slate-700`}>沿用上次的授权</button>
            </CustomAppHeldGrants>
          </div>
        )}
        <div className="mt-4 flex gap-3">{actions}</div>
      </div>
    </div>
    {report}
    </>
  );
};

export default CustomAppPromptLayer;
