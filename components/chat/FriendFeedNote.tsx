import React from 'react';
import {ChatCircle} from '@phosphor-icons/react';
import type {FriendFeedCommentNote} from '../../utils/friendFeedEmotion';
import './friendFeedNote.css';

/** A quiet timeline annotation: one preview line, details only when requested. */
export function FriendFeedNote({note}: {note: FriendFeedCommentNote}) {
    if(note.kind==='identity')return <details className="sully-chat-card-face friend-feed-note">
        <summary className="sully-chat-card-header"><ChatCircle className="sully-chat-card-icon" size={13} aria-hidden="true"/><span className="sully-chat-card-title">哔哔 · 认出了一个账号</span><small className="sully-chat-card-action">展开</small><span className="friend-feed-note-preview sully-chat-card-desc">{note.comment}</span></summary>
        <div className="friend-feed-note-detail"><p className="sully-chat-card-item">{note.comment}</p><p className="sully-chat-card-item"><span className="sully-chat-card-label">确认依据</span>{note.postExcerpt}</p></div>
    </details>;
    return <details className="sully-chat-card-face friend-feed-note">
        <summary className="sully-chat-card-header"><ChatCircle className="sully-chat-card-icon" size={13} aria-hidden="true"/><span className="sully-chat-card-title">哔哔 · {note.kind === 'repost' ? '转发了真实帖子' : note.kind === 'post' ? '发布了动态' : note.kind === 'replied' ? '评论被回复' : note.kind === 'received' ? '收到新评论' : '发表了评论'}</span><small className="sully-chat-card-action">展开</small>
            <span className="friend-feed-note-preview sully-chat-card-desc">{note.kind === 'post' || note.kind === 'repost' ? note.postExcerpt : note.comment}</span></summary>
        <div className="friend-feed-note-detail">
            {note.accountName && <p className="sully-chat-card-item"><span className="sully-chat-card-label">使用的账号</span>{note.accountName}</p>}
            <p className="sully-chat-card-item"><span className="sully-chat-card-label">{note.kind&&note.kind!=='replied' ? '你发布的动态' : `${note.postAuthor}的动态`}</span>{note.postExcerpt}</p>
            {note.replyTo && <p className="sully-chat-card-item"><span className="sully-chat-card-label">回应的评论</span>{note.replyTo}</p>}
            {note.kind !== 'post' && note.kind !== 'repost' && <p className="sully-chat-card-item"><span className="sully-chat-card-label">{note.kind === 'received'||note.kind==='replied' ? '收到的评论' : '已发布的评论'}</span>{note.comment}</p>}
            {note.source && <p className="sully-chat-card-item"><span className="sully-chat-card-label">原帖 · {note.source.author}</span>{note.source.text}</p>}
        </div>
    </details>;
}
