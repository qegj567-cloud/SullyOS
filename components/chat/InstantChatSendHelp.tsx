import React, { useEffect, useId, useRef, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import { useLocalBackHandler } from '../../hooks/useLocalBackHandler';
import { closeInstantChatSendHelp, getInstantChatSendHelp, subscribeInstantChatSendHelp } from '../../utils/instantChatSendHelp';
import './chatSendProgress.css';

/** One shared, on-demand help dialog; no chat content, credentials or request state are stored here. */
export default function InstantChatSendHelp() {
    const reason = useSyncExternalStore(subscribeInstantChatSendHelp, getInstantChatSendHelp, () => null);
    const dialog = useRef<HTMLDialogElement>(null);
    const titleId = useId();
    useEffect(() => {
        if (!reason) return;
        const element = dialog.current;
        element?.showModal();
        return () => { element?.close(); };
    }, [reason]);
    useLocalBackHandler(() => { closeInstantChatSendHelp(); return true; }, 160, !!reason);
    if (!reason) return null;
    return createPortal(<dialog ref={dialog} data-chat-dialog="send-help" className="instant-send-help sully-chat-dialog" aria-labelledby={titleId}
        onCancel={event => { event.preventDefault(); closeInstantChatSendHelp(); }}>
        <h3 id={titleId} className="sully-chat-dialog-title">请在「发送中」消失后离开</h3>
        <div className="instant-send-demo sully-chat-dialog-callout" role="img" aria-label="示意：消息下方、时间左侧显示发送中；云端接收后，发送中消失，仅保留时间。">
            <div className="instant-send-demo-bubble">等会儿见。</div>
            <div className="instant-send-demo-meta"><span className="instant-send-demo-working">发送中<span>···</span></span><span>12:30</span></div>
            <div className="instant-send-demo-caption sully-chat-dialog-note">↑ 显示此状态时，请稍候几秒</div>
        </div>
        {reason === 'local' && <p className="instant-send-help-notice sully-chat-dialog-note">本轮在本机生成，请保持 App 打开，等待回复完成。</p>}
        {reason === 'failed' && <p className="instant-send-help-notice sully-chat-dialog-note">尚未确认云端收到，请先检查聊天中的错误提示。</p>}
        <p className="sully-chat-dialog-desc">每次回复前都需要整理聊天记录和记忆，准备过程需要几秒，<strong>未开启即时聊天时同样如此</strong>。</p>
        <p className="sully-chat-dialog-desc"><strong>「发送中」消失后，即可离开 App 等待 TA 回复，无需保持打开。</strong></p>
        <button type="button" className="instant-send-help-close sully-chat-dialog-primary" onClick={closeInstantChatSendHelp}>知道了</button>
    </dialog>, document.body);
}
