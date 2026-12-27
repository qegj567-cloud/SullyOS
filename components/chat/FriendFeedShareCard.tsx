import React, {useState} from 'react';
import {ChatCircle,ArrowUpRight} from '@phosphor-icons/react';
import type {FriendFeedShareSnapshot} from '../../utils/friendFeedShareContext';
import {isWeiboImageUrl} from '../../utils/friendFeedSource';
import {getProxyWorkerUrl} from '../../utils/proxyWorker';
import FriendFeedImages from '../../apps/FriendFeedImages';
import TokenImg from '../os/TokenImg';
import {isBlobRef} from '../../utils/blobRef';
import {friendPostImages,friendPostMediaCount} from '../../utils/friendFeedImages';
// iOS 包不带微博接入（docs/ios-package.md）：历史卡片的封面不走微博图片代理。
import { packageHas } from '../../utils/iosPackage';
import './friendFeedShareCard.css';

/** No nested card chrome: the outer ChatCardSurface belongs to the user's theme. */
export default function FriendFeedShareCard({share}:{share:FriendFeedShareSnapshot}) {
    const [failed,setFailed]=useState(0);
    const cover=share.source?.images?.[0]?.thumbnail;
    const safeCover=cover&&isWeiboImageUrl(cover)?cover:undefined;
    const local=share.images?.[0]?.thumbnail || share.imageRefs?.[0];
    const localCover=typeof local==='string'&&(isBlobRef(local)||local.startsWith('data:image/'))?local:undefined;
    const coverValue=failed===0&&localCover?localCover:failed===0?safeCover:failed===1&&safeCover&&packageHas('weibo')?getProxyWorkerUrl().replace(/\/+$/,'')+'/weibo-image?url='+encodeURIComponent(safeCover):undefined;
    const source=share.source?.platform==='weibo'?'微博':'哔哔';
    return <details className="sully-chat-card-face friend-feed-share-card">
        <summary className="sully-chat-card-header"><div className="ff-share-card-copy"><small className="sully-chat-card-subtitle">{source} · {share.authorName}</small><p className="sully-chat-card-desc">{share.text||share.imageCards?.[0]?.caption||'配图'}</p>
            <span className="sully-chat-card-value"><ChatCircle size={13}/>{share.comments.length} 条讨论{share.originalComments.length>0&&` · ${share.originalComments.length} 条原评论`}<ArrowUpRight size={14}/></span></div>
            {coverValue&&<TokenImg className="sully-chat-card-cover" alt="分享帖子的封面" referrerPolicy="no-referrer" loading="lazy" value={coverValue} onError={()=>setFailed(n=>n+1)}/>}
        </summary>
        <div className="ff-share-card-expanded sully-chat-card-body"><p className="sully-chat-card-desc">{share.text}</p>
            {share.source&&share.source.text!==share.text&&<p className="sully-chat-card-quote">{share.source.author}：{share.source.text}</p>}
            {share.source?.truncated&&<small className="sully-chat-card-note">原平台目前只提供正文摘录。</small>}
            {!!friendPostMediaCount(share)&&<FriendFeedImages images={friendPostImages(share)} imageCards={share.imageCards}/>}
            {!!share.comments.length&&<section><h4 className="sully-chat-card-label">本地讨论 · 分享时的全部评论</h4>{share.comments.map(c=><p className="sully-chat-card-item" key={c.id}><strong className="sully-chat-card-subtitle">{c.authorName}</strong> {c.text}{c.localReply&&<small className="sully-chat-card-quote">回复 {c.localReply.authorName}：{c.localReply.text}</small>}{c.sourceReply&&<small className="sully-chat-card-quote">回复 {c.sourceReply.authorName}：{c.sourceReply.text}</small>}</p>)}</section>}
            {!!share.originalComments.length&&<section><h4 className="sully-chat-card-label">微博原评论 · 最近 {share.originalComments.length} 条</h4>{share.originalComments.map(c=><p className="sully-chat-card-item" key={c.id}><strong className="sully-chat-card-subtitle">{c.authorName}</strong> {c.text}</p>)}</section>}
            {share.warning&&<small className="sully-chat-card-note">{share.warning}</small>}
            <small className="sully-chat-card-note">分享时的内容 · 本地讨论不会发回微博</small>
        </div>
    </details>;
}
