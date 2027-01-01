// 第一次打开「问题反馈」时的使用前须知。放在身份确认之前：点同意之前，这个功能不发任何请求。
import React, { useState } from 'react';
import { createPortal } from 'react-dom';
import { useLocalBackHandler } from '../../hooks/useLocalBackHandler';
import LegalDocumentPage from '../legal/LegalDocumentPage';
import { MODAL_PRIMARY_BUTTON_CLASS } from '../os/Modal';
import { CARD_CLASS, CARD_TITLE_CLASS } from '../os/fieldStyles';
import { COMMUNITY_BOTTOM_STYLE } from './CommunityIdentity';

const POINTS = [
  '浏览、搜索和发布的请求经由我们的中转服务器发往 Discord，中转服务器不保存这些内容。',
  '发布的内容将公开至官方 Discord 社区，以你的社区昵称和头像显示，社区成员均可查看。',
  '请勿发布违法、辱骂或侵权的内容。违规内容将被移除，发布者可能被限制使用。',
  '每条消息末尾附有你的 Discord 账号，用于标明发布者。',
  '发布反馈后，应用会在启动时检查是否有新回复。',
];

const FeedbackIntro: React.FC<{ onAgree: () => void }> = ({ onAgree }) => {
  const [reading, setReading] = useState(false);
  useLocalBackHandler(() => { setReading(false); return true; }, 70, reading);
  return (
    <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4" style={COMMUNITY_BOTTOM_STYLE}>
      <section className={`${CARD_CLASS} py-4`}>
        <h2 className={CARD_TITLE_CLASS}>使用前须知</h2>
        <ol className="mt-3 list-decimal space-y-2.5 pl-5 text-sm leading-6 text-slate-600 marker:text-slate-500">{POINTS.map((point) => <li key={point}>{point}</li>)}</ol>
        <button type="button" onClick={() => setReading(true)} className="mt-3 min-h-[40px] text-sm font-semibold text-primary-text underline underline-offset-2">查看隐私政策</button>
      </section>
      <button type="button" onClick={onAgree} className={MODAL_PRIMARY_BUTTON_CLASS}>同意并继续</button>
      {/* 挂到 body：留在应用容器里会被外壳的状态栏压住 */}
      {reading && createPortal(<LegalDocumentPage doc="privacy" onBack={() => setReading(false)} />, document.body)}
    </div>
  );
};

export default FeedbackIntro;
