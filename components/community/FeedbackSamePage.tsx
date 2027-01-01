// 「我也有相同问题」：在别人的帖子下以本人身份回帖，并关注这个帖子。环境信息自动带，留言和截图选填。
import React, { useState } from 'react';
import { replyFeedback, type FeedbackMessage } from '../../utils/community/forum';
import { composeSameProblem, SAME_PROBLEM } from '../../utils/community/draft';
import { trackOwnFeedback } from '../../utils/community/seen';
import { countCharacters } from '../../utils/community/upload';
import { MODAL_PRIMARY_BUTTON_CLASS } from '../os/Modal';
import { CARD_CLASS, FIELD_CLASS, FIELD_LABEL_CLASS, SECTION_HEADING_CLASS } from '../os/fieldStyles';
import { FeedbackFooter, FeedbackHeader, SendFailure, useLeaveGuard, useSend, type FeedbackContext } from './feedbackPage';
import { useEnvironmentInfo } from './useEnvironmentInfo';
import { useUploadImages } from './useUploadImages';

const FeedbackSamePage: React.FC<{ ctx: FeedbackContext; postId: string; onSent: (message: FeedbackMessage) => void }> = ({ ctx, postId, onSent }) => {
  const { limits, canAttach } = ctx.overview;
  const [note, setNote] = useState('');
  const send = useSend('same', ctx);
  const environment = useEnvironmentInfo(send.reset);
  const { images, field, reading } = useUploadImages({ label: '截图', max: limits.images, maxBytes: limits.imageBytes, size: 'h-20 w-20', onEdit: send.reset });
  useLeaveGuard(ctx, send, !!note.trim() || images.length > 0);
  const content = composeSameProblem(note, environment.text);
  const over = countCharacters(content) - limits.content;
  const submit = () => {
    if (!environment.text || over > 0 || reading) return;
    const blobs = images.map((image) => image.blob);
    void send.start([postId, content, ...blobs], async (requestId) => {
      const message = await replyFeedback(ctx.credential, { requestId, post: postId, content, same: true }, blobs);
      // 离开之后才发成的也要记，才能收到新回复提示
      trackOwnFeedback(postId, message.id);
      return message;
    }, (message) => { onSent(message); ctx.back(true); });
  };
  return (
    <>
      <FeedbackHeader title={SAME_PROBLEM} onBack={() => ctx.back()} />
      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-4">
        <section className={`${CARD_CLASS} py-4`}>
          <label className="block">
            <span className={FIELD_LABEL_CLASS}>留言（选填）</span>
            <textarea value={note} onChange={(event) => { send.reset(); setNote(event.target.value); }} disabled={send.sending} rows={4} placeholder="例如复现方式、出现的时间" className={`${FIELD_CLASS} resize-none`} />
          </label>
          {canAttach && <><h2 className={`${SECTION_HEADING_CLASS} mb-3 mt-4`}>截图（选填，最多 {limits.images} 张）</h2>{field(send.sending)}</>}
        </section>
        <section className={`${CARD_CLASS} py-4`}>{environment.field(send.sending)}</section>
      </div>
      <FeedbackFooter>
        {send.state.phase === 'failed' ? <SendFailure error={send.state.error} onRetry={submit} onView={() => ctx.open({ kind: 'post', postId })} /> : (
          <>
            {over > 0 && <p role="alert" className="mb-2 text-center text-xs font-bold text-red-600">正文已超出 {over} 字，请精简后发布。</p>}
            <p className="mb-2.5 text-xs leading-[18px] text-slate-500 short:mb-1.5">将以你的社区昵称和头像回复此帖，并同步至官方 Discord 社区。提交后，此帖有新回复时会通知你。</p>
            <button type="button" onClick={submit} disabled={send.sending || reading || !environment.text || over > 0} className={`${MODAL_PRIMARY_BUTTON_CLASS} short:min-h-[40px]`}>{send.sending ? '正在发布…' : '发布到 Discord'}</button>
          </>
        )}
      </FeedbackFooter>
    </>
  );
};

export default FeedbackSamePage;
