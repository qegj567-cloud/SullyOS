// 新建反馈。填的内容只在这一页里，不落盘，离开前先问；查相似反馈时点开的帖子叠在上面，看完回来内容还在。
import React, { useEffect, useMemo, useRef, useState } from 'react';
import discordRules from '../../docs/sully-11-discord.md?raw';
import { createFeedback, fetchSimilarFeedback, type FeedbackPost } from '../../utils/community/forum';
import { trackFeedbackDeflected } from '../../utils/community/analytics';
import { buildFeedbackLog, composeFeedback, describeEnvironment, describeModel, REPRODUCE_OPTIONS, type FeedbackDraft } from '../../utils/community/draft';
import { FEEDBACK_RULES_KEY, hasRead, markRead, trackOwnFeedback } from '../../utils/community/seen';
import { countCharacters } from '../../utils/community/upload';
import { useOS } from '../../context/OSContext';
import { useOSStatus } from '../../context/osStatus';
import { formatBytes } from '../../utils/format';
import { MODAL_PRIMARY_BUTTON_CLASS } from '../os/Modal';
import SegmentedControl from '../os/SegmentedControl';
import Switch from '../os/Switch';
import { CALLOUT_WARNING_CLASS, CARD_CLASS, FIELD_CLASS, FIELD_LABEL_CLASS, ROW_CLASS, ROW_SUB_CLASS, ROW_TITLE_CLASS, SECTION_HEADING_CLASS } from '../os/fieldStyles';
import { COMMUNITY_BOTTOM_STYLE } from './CommunityIdentity';
import DiscordText from './DiscordText';
import { FeedbackRows } from './FeedbackList';
import { FeedbackHeader, SendFailure, useLeaveGuard, useSend, type FeedbackContext } from './feedbackPage';
import { useUploadImages } from './useUploadImages';

const SIMILAR_DELAY_MS = 700;
const SIMILAR_MIN_LENGTH = 2;

/** 社区规则里和反馈有关的几节，标题取开头几个字；写错或文档改了标题时测试会报出来。 */
export const FEEDBACK_RULE_SECTIONS = ['怎么反馈问题', '禁言、封禁与申诉', '高消耗反馈与冷却期'];
export const feedbackRules = (): string => discordRules.split(/^## /m).slice(1).filter((section) => FEEDBACK_RULE_SECTIONS.some((title) => section.startsWith(title))).map((section) => `## ${section.trim()}`).join('\n\n');

const Footer: React.FC<{ children: React.ReactNode }> = ({ children }) => <div className="sully-side-bleed shrink-0 border-t border-slate-100 bg-white p-4 short:py-2 short-kb:hidden" style={COMMUNITY_BOTTOM_STYLE}>{children}</div>;

const REQUIRED = { title: '标题', steps: '操作步骤', expected: '预期结果', actual: '实际结果', reproduce: '能否复现' } as const;
type RequiredField = keyof typeof REQUIRED;

const FormPage: React.FC<{ ctx: FeedbackContext; onPublished: (post: FeedbackPost) => void }> = ({ ctx, onPublished }) => {
  const { limits, canAttach, today } = ctx.overview;
  const [initial] = useState<FeedbackDraft>(() => ({ title: '', steps: '', expected: '', actual: '', reproduce: '', extra: '' }));
  const [environment, setEnvironment] = useState('');
  const model = useOS().apiConfig.model.trim();
  const [withModel, setWithModel] = useState(true);
  const [draft, setDraft] = useState(initial);
  const [checked, setChecked] = useState(false);
  const [similar, setSimilar] = useState<FeedbackPost[]>([]);
  const [logText, setLogText] = useState<{ text: string; kept: number; total: number } | null>(null);
  const [logError, setLogError] = useState(false);
  const systemLogs = useOSStatus((status) => status.systemLogs);
  const send = useSend('create', ctx);
  const { images, field, reading } = useUploadImages({ label: '截图', max: limits.images, maxBytes: limits.imageBytes, size: 'h-20 w-20', onEdit: send.reset });
  const viewedSimilar = useRef(false);
  const published = useRef(false);

  const update = (change: Partial<FeedbackDraft>) => { send.reset(); setDraft((now) => ({ ...now, ...change })); };
  useLeaveGuard(ctx, send, images.length > 0 || (Object.keys(initial) as (keyof FeedbackDraft)[]).some((key) => draft[key].trim() !== initial[key].trim()));
  useEffect(() => () => { if (viewedSimilar.current && !published.current) trackFeedbackDeflected(); }, []);

  useEffect(() => { let alive = true; void describeEnvironment().then((text) => { if (alive) setEnvironment(text); }); return () => { alive = false; }; }, []);

  const title = draft.title.trim();
  useEffect(() => {
    if (countCharacters(title) < SIMILAR_MIN_LENGTH) { setSimilar([]); return; }
    const controller = new AbortController();
    const timer = setTimeout(() => {
      fetchSimilarFeedback(ctx.credential, title, controller.signal).then((posts) => { if (!controller.signal.aborted) setSimilar(posts); }, () => {
        // 查不到不影响填写，原因已记日志；别留着上一个标题的结果
        if (!controller.signal.aborted) setSimilar([]);
      });
    }, SIMILAR_DELAY_MS);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [title, ctx.credential]);

  const attached = environment && withModel && model ? `${environment}\n${describeModel(model)}` : environment;
  const content = useMemo(() => composeFeedback(draft, attached), [draft, attached]);
  const length = countCharacters(content);
  const tooLong = length > limits.content;
  const titleTooLong = countCharacters(title) > limits.title;
  const missing = (Object.keys(REQUIRED) as RequiredField[]).filter((key) => !draft[key].trim());
  const quotaFull = today.used >= today.limit;
  const problem = quotaFull ? `今日发布次数已用完（每日 ${today.limit} 个）。`
    : titleTooLong ? `标题最多 ${limits.title} 字。`
    : tooLong ? `正文已超出 ${length - limits.content} 字，请精简后发布。`
    : checked && missing.length ? `请填写：${missing.map((key) => REQUIRED[key]).join('、')}` : '';
  const invalid = (key: RequiredField) => (checked && !draft[key].trim()) || undefined;

  const publish = () => {
    setChecked(true);
    if (missing.length || tooLong || titleTooLong || quotaFull || reading || !environment) return;
    const blobs = images.map((image) => image.blob);
    void send.start([title, content, logText?.text, ...blobs], async (requestId) => {
      const post = await createFeedback(ctx.credential, { requestId, title, content }, blobs, logText ? new Blob([logText.text], { type: 'application/json' }) : undefined);
      // 离开之后才发成的也要记，才能收到它的新回复提示
      published.current = true;
      trackOwnFeedback(post.id, post.lastMessageId);
      return post;
    }, onPublished);
  };
  const toggleLog = (on: boolean) => {
    send.reset();
    setLogError(false);
    try {
      setLogText(on ? { ...buildFeedbackLog(systemLogs, limits.logBytes), total: systemLogs.length } : null);
    } catch (error) {
      console.warn('[community] 报错日志整理失败，没有附带', error);
      setLogError(true);
    }
  };
  const area = (key: 'steps' | 'expected' | 'actual' | 'extra', label: string, rows: number) => (
    <label className="block">
      <span className={FIELD_LABEL_CLASS}>{label}</span>
      <textarea value={draft[key]} onChange={(event) => update({ [key]: event.target.value })} disabled={send.sending} rows={rows} aria-invalid={key in REQUIRED ? invalid(key as RequiredField) : undefined} className={`${FIELD_CLASS} resize-none`} />
    </label>
  );
  return (
    <>
      <FeedbackHeader title="新建反馈" onBack={() => ctx.back()} />
      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-4">
        <section className={`${CARD_CLASS} space-y-4 py-4`}>
          <label className="block">
            <span className={FIELD_LABEL_CLASS}>标题</span>
            <input value={draft.title} onChange={(event) => update({ title: event.target.value })} disabled={send.sending} enterKeyHint="next" aria-invalid={titleTooLong || invalid('title')} className={FIELD_CLASS} />
          </label>
          {similar.length > 0 && (
            <div aria-live="polite">
              <h2 className={SECTION_HEADING_CLASS}>相似反馈</h2>
              <FeedbackRows posts={similar} onOpen={(post) => { viewedSimilar.current = true; ctx.open({ kind: 'post', postId: post.id }); }} />
            </div>
          )}
          {area('steps', '操作步骤', 4)}
          {area('expected', '预期结果', 2)}
          {area('actual', '实际结果', 3)}
          <div>
            <span className={FIELD_LABEL_CLASS}>能否复现</span>
            <div className={invalid('reproduce') ? 'rounded-xl ring-[1.5px] ring-red-500' : ''}>
              <SegmentedControl aria-label="能否复现" value={draft.reproduce} onChange={(value) => update({ reproduce: value })} options={REPRODUCE_OPTIONS.map((value) => ({ value, label: value }))} />
            </div>
          </div>
          {area('extra', '补充说明（选填）', 2)}
        </section>
        {canAttach ? (
          <section className={`${CARD_CLASS} py-4`}>
            <h2 className={`${SECTION_HEADING_CLASS} mb-3`}>截图（选填，最多 {limits.images} 张）</h2>
            {field(send.sending)}
          </section>
        ) : <p className="px-1 text-xs text-slate-500">当前身份不能附加图片和日志。</p>}
        <section className={`${CARD_CLASS} py-4`}>
          <h2 className={SECTION_HEADING_CLASS}>调试信息</h2>
          <p className={ROW_SUB_CLASS}>以下信息将随反馈一并发布。</p>
          <div className="my-3 rounded-2xl bg-slate-50 px-3 py-2.5"><DiscordText text={attached} /></div>
          {model && (
            <div className={`${ROW_CLASS} !border-t`}>
              <span className="min-w-0 flex-1"><span className={ROW_TITLE_CLASS}>附带对话模型名称</span><span className={ROW_SUB_CLASS}>与模型无关的问题可以关闭</span></span>
              <Switch checked={withModel} disabled={send.sending} aria-label="附带对话模型名称" onChange={(on) => { send.reset(); setWithModel(on); }} />
            </div>
          )}
          {canAttach && <>
            <div className={`${ROW_CLASS} !border-t`}>
              <span className="min-w-0 flex-1"><span className={ROW_TITLE_CLASS}>附带报错日志</span>{systemLogs.length === 0 && !logText && <span className={ROW_SUB_CLASS}>暂无报错日志</span>}</span>
              <Switch checked={!!logText} disabled={send.sending || (!logText && systemLogs.length === 0)} aria-label="附带报错日志" onChange={toggleLog} />
            </div>
            {logError && <p role="alert" className="text-xs font-bold text-red-600">报错日志整理失败，无法附带。</p>}
            {logText && (
              <>
                <p className={CALLOUT_WARNING_CLASS}>日志将作为附件公开，社区成员均可查看。请先阅读以下全文，确认不含不愿公开的内容。</p>
                <pre tabIndex={0} aria-label="报错日志全文" className="mt-2 max-h-72 select-text overflow-auto overscroll-contain whitespace-pre-wrap break-all rounded-2xl bg-slate-50 px-3 py-2.5 font-mono text-[11px] leading-4 text-slate-600 short:max-h-40">{logText.text}</pre>
                <p className={ROW_SUB_CLASS}>{logText.kept} 条，{formatBytes(new Blob([logText.text]).size)}{logText.kept < logText.total ? `，较早的 ${logText.total - logText.kept} 条因超出大小上限未包含` : ''}</p>
              </>
            )}
          </>}
        </section>
      </div>
      <Footer>
        {send.state.phase === 'failed' ? (
          <SendFailure error={send.state.error} hint="新发布的反馈可能需要 1 至 2 分钟才会显示。" onRetry={publish} onView={() => ctx.open({ kind: 'mine' })} />
        ) : (
          <>
            {problem && <p role="alert" className="mb-2 text-center text-xs font-bold text-red-600">{problem}</p>}
            <p className="mb-2.5 text-xs leading-[18px] text-slate-500 short:mb-1.5">发布后将同步至官方 Discord 社区，以你的社区昵称和头像显示，社区成员均可查看。</p>
            <button type="button" onClick={publish} disabled={send.sending || reading || !environment || tooLong || titleTooLong || quotaFull} className={`${MODAL_PRIMARY_BUTTON_CLASS} short:min-h-[40px]`}>{send.sending ? '正在发布…' : '发布到 Discord'}</button>
          </>
        )}
      </Footer>
    </>
  );
};

/** 第一次发布前先看一遍社区的反馈规则。 */
const FeedbackFormPage: React.FC<{ ctx: FeedbackContext; onPublished: (post: FeedbackPost) => void }> = (props) => {
  const [read, setRead] = useState(() => hasRead(FEEDBACK_RULES_KEY));
  if (read) return <FormPage {...props} />;
  return (
    <>
      <FeedbackHeader title="社区反馈规则" onBack={() => props.ctx.back()} />
      <div className="min-h-0 flex-1 overflow-y-auto p-4"><section className={`${CARD_CLASS} py-4`}><DiscordText text={feedbackRules()} /></section></div>
      <Footer>
        <button type="button" className={MODAL_PRIMARY_BUTTON_CLASS} onClick={() => { markRead(FEEDBACK_RULES_KEY); setRead(true); }}>已阅读，继续</button>
      </Footer>
    </>
  );
};

export default FeedbackFormPage;
