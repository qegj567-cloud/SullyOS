// 启动后查一次自己的反馈有没有新回复，有就在顶部出一条横幅，点开直达。不用弹窗，也不排进启动公告的队列。
// 没点的留在「使用帮助」图标和「我的反馈」的角标上（utils/community/seen.ts）。
import React, { useEffect, useRef, useState } from 'react';
import { ChatCircleText } from '@phosphor-icons/react';
import { useOS } from '../../context/OSContext';
import { AppID } from '../../types';
import { appShortcutLaunch } from '../../utils/appShortcutLaunch';
import { trackFeedbackNoticeOpened } from '../../utils/community/analytics';
import { FEEDBACK_ENTRY_ID, readFeedbackSeen, type FeedbackReplies } from '../../utils/community/seen';
import { isOnDemoModel } from '../../utils/demoModel';
import { MODAL_OPEN_ATTR } from '../../utils/modalOpenMarker';
import TopNotice from '../os/TopNotice';

/** 启动完成后再等一会儿才查，让首屏的加载和请求先走。 */
const CHECK_DELAY_MS = 5_000;
/** 弹窗开着、页面在后台时先等，隔这么久再看一次。 */
const WAIT_MS = 1_000;

/** 横幅最多两行，标题太长会把条数挤掉。 */
const shortTitle = (title: string): string => { const letters = Array.from(title); return letters.length > 14 ? `${letters.slice(0, 14).join('')}…` : title; };

const covered = (): boolean => document.visibilityState === 'hidden' || document.documentElement.hasAttribute(MODAL_OPEN_ATTR);

/** 锁屏时外壳不挂载它；ready 为 false 是开机动画、启动弹窗还没走完。 */
const FeedbackReplyNotice: React.FC<{ ready: boolean }> = ({ ready }) => {
  const { openApp, apiConfig } = useOS();
  const [replies, setReplies] = useState<FeedbackReplies[]>([]);
  const [visible, setVisible] = useState(false);
  const checked = useRef(false);

  useEffect(() => {
    // 没有记录的人到此为止，连检查的代码都不下载
    if (!ready || checked.current || !Object.keys(readFeedbackSeen().posts).length) return;
    const timer = setTimeout(() => {
      checked.current = true;
      import('../../utils/community/replyCheck').then(({ checkFeedbackOnStartup }) => checkFeedbackOnStartup(isOnDemoModel(apiConfig)))
        .then(setReplies, (error) => console.warn('[community] 启动检查没跑起来', error));
    }, CHECK_DELAY_MS);
    return () => clearTimeout(timer);
  }, [ready]); // eslint-disable-line react-hooks/exhaustive-deps

  // 被弹窗盖着、页面在后台时先不出；出了之后多久收起由 TopNotice 管
  useEffect(() => {
    if (!replies.length) return;
    if (!ready) { setVisible(false); return; }
    if (visible) return;
    if (!covered()) { setVisible(true); return; }
    const timer = setInterval(() => { if (!covered()) setVisible(true); }, WAIT_MS);
    return () => clearInterval(timer);
  }, [replies, ready, visible]);

  if (!visible || !ready || !replies.length) return null;
  const [first] = replies;
  const several = replies.length > 1;
  return (
    <TopNotice label="反馈新回复提醒" icon={<ChatCircleText size={28} weight="fill" className="text-primary-text" />} title="问题反馈"
      message={several ? `${replies.length} 条反馈有新回复` : `「${shortTitle(first.title)}」有 ${first.count} 条新回复`}
      onClose={() => setReplies([])}
      onOpen={() => {
        trackFeedbackNoticeOpened(several);
        appShortcutLaunch.request({ appId: AppID.FAQ, entryId: FEEDBACK_ENTRY_ID, ...(several ? {} : { resourceId: first.id }) });
        openApp(AppID.FAQ);
        setReplies([]);
      }} />
  );
};

export default FeedbackReplyNotice;
