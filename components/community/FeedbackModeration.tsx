// 举报和屏蔽。举报不另设后台：到 Discord 里举报，或发邮件给我们，和公开装扮库的举报一样只给出去处，不发请求。
// 留着邮件，是因为 Discord 的举报由它的官方处理，而从应用发的消息在那边显示的作者是 webhook；我们按末行署名才认得出人。
import React, { useState } from 'react';
import { useLocalBackHandler } from '../../hooks/useLocalBackHandler';
import { trackFeedbackReport, trackFeedbackUserBlocked } from '../../utils/community/analytics';
import { blockUser, unblockUser, useBlockedUsers } from '../../utils/community/blocked';
import type { FeedbackMessage, FeedbackPost } from '../../utils/community/forum';
import { LEGAL_CONTACT_EMAIL } from '../../utils/legalConsent';
import Modal, { MODAL_DANGER_SOFT_BUTTON_CLASS, MODAL_SECONDARY_BUTTON_CLASS } from '../os/Modal';
import { CARD_CLASS, FIELD_HELP_CLASS, INLINE_BUTTON_CLASS, ROW_CLASS, ROW_TITLE_CLASS } from '../os/fieldStyles';
import { COMMUNITY_BOTTOM_STYLE } from './CommunityIdentity';
import { FeedbackHeader, type FeedbackContext } from './feedbackPage';

const SAVE_FAILED = '保存失败，请检查存储空间后重试';

export const ReportDialog: React.FC<{ ctx: FeedbackContext; post: FeedbackPost; message: FeedbackMessage; onClose: () => void }> = ({ ctx, post, message, onClose }) => {
  const [notice, setNotice] = useState('');
  useLocalBackHandler(() => { onClose(); return true; }, 70);
  const link = post.url && `${post.url}/${message.id}`;
  const mail = `mailto:${LEGAL_CONTACT_EMAIL}?subject=${encodeURIComponent('举报社区反馈内容')}&body=${encodeURIComponent(`消息链接：${link}\n举报原因：`)}`;
  const copy = async (label: string, text: string) => {
    try { await navigator.clipboard.writeText(text); setNotice(`已复制${label}`); } catch (error) {
      console.warn(`[community] 复制${label}失败`, error);
      setNotice('复制失败');
    }
  };
  const block = () => {
    try { blockUser(message.userId, message.author.name); } catch (error) {
      console.error('[community] 屏蔽用户没存下', error);
      setNotice(SAVE_FAILED);
      return;
    }
    trackFeedbackUserBlocked(true);
    ctx.addToast('已屏蔽，可在「我的反馈」中恢复', 'success');
    onClose();
  };
  return (
    <Modal isOpen title="举报或屏蔽" onClose={onClose}>
      {link && <>
        <a href={link} target="_blank" rel="noopener noreferrer" onClick={() => trackFeedbackReport('discord')} className={MODAL_SECONDARY_BUTTON_CLASS}>在 Discord 中举报</a>
        <p className={FIELD_HELP_CLASS}>打开后长按或右键点击此消息并选择举报，由 Discord 处理。</p>
      </>}
      <a href={mail} onClick={() => trackFeedbackReport('mail')} className={`${MODAL_SECONDARY_BUTTON_CLASS} mt-4`}>通过邮件举报</a>
      <p className={FIELD_HELP_CLASS}>发送至 <span className="select-text break-all">{LEGAL_CONTACT_EMAIL}</span>，由我们处理，请附上消息链接与原因。</p>
      <div className="mt-2 flex flex-wrap gap-2">
        <button type="button" onClick={() => void copy('邮箱', LEGAL_CONTACT_EMAIL)} className={INLINE_BUTTON_CLASS}>复制邮箱</button>
        {link && <button type="button" onClick={() => void copy('消息链接', link)} className={INLINE_BUTTON_CLASS}>复制消息链接</button>}
      </div>
      {message.userId && !message.author.bot && <>
        <button type="button" onClick={block} className={`${MODAL_DANGER_SOFT_BUTTON_CLASS} mt-5`}>屏蔽此用户</button>
        <p className={FIELD_HELP_CLASS}>不再显示「{message.author.name}」的反馈与回复。</p>
      </>}
      {notice && <p role="status" className="mt-3 text-center text-xs font-semibold text-slate-600">{notice}</p>}
    </Modal>
  );
};

export const BlockedUsersPage: React.FC<{ ctx: FeedbackContext }> = ({ ctx }) => {
  const users = Object.entries(useBlockedUsers());
  const restore = (userId: string) => {
    try { unblockUser(userId); } catch (error) {
      console.error('[community] 取消屏蔽没存下', error);
      ctx.addToast(SAVE_FAILED, 'error');
      return;
    }
    trackFeedbackUserBlocked(false);
  };
  return (
    <>
      <FeedbackHeader title="已屏蔽的用户" onBack={() => ctx.back()} />
      <div className="min-h-0 flex-1 overflow-y-auto p-4" style={COMMUNITY_BOTTOM_STYLE}>
        <section className={CARD_CLASS}>
          {users.length === 0 && <p className="py-8 text-center text-sm text-slate-500">暂无已屏蔽的用户</p>}
          {users.map(([userId, name]) => (
            <div key={userId} className={ROW_CLASS}>
              <span className={`${ROW_TITLE_CLASS} min-w-0 flex-1 truncate`}>{name || userId}</span>
              <button type="button" onClick={() => restore(userId)} aria-label={`取消屏蔽 ${name || userId}`} className={INLINE_BUTTON_CLASS}>取消屏蔽</button>
            </div>
          ))}
        </section>
      </div>
    </>
  );
};
