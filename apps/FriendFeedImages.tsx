import React, {useEffect, useRef, useState} from 'react';
import {CaretLeft, CaretRight, ImageSquare} from '@phosphor-icons/react';
import {useImageViewer, type ViewerImage} from '../components/os/ImageViewer';
import type {FriendFeedImage} from '../utils/friendFeedSource';
import {getProxyWorkerUrl, PROXY_WORKER_CHANGED_EVENT} from '../utils/proxyWorker';
import './friendFeedImages.css';
import {isFriendImage, isLocalFriendImage} from '../utils/friendFeedImages';
import {useBlobRefUrl} from '../utils/blobRef';
import FriendFeedImageCards from './FriendFeedImageCards';
import type {FriendImageCard} from '../utils/friendFeedImages';

function Photo({image, alt}: {image: FriendFeedImage; alt: string}) {
    const [failed, setFailed] = useState(0), [proxy,setProxy] = useState(getProxyWorkerUrl);
    useEffect(() => {const changed=()=>{setProxy(getProxyWorkerUrl());setFailed(0);};
        const storage=(e:StorageEvent)=>{if(e.key==='sully_proxy_worker_url_v1'||e.key===null)changed();};
        window.addEventListener(PROXY_WORKER_CHANGED_EVENT,changed);window.addEventListener('storage',storage);
        return()=>{window.removeEventListener(PROXY_WORKER_CHANGED_EVENT,changed);window.removeEventListener('storage',storage);};},[]);
    const original = image.thumbnail;
    const local = isLocalFriendImage(original);
    const localUrl = useBlobRefUrl(local ? original : undefined);
    const src = local ? localUrl : failed === 0 ? original : proxy.replace(/\/+$/,'')+'/weibo-image?url='+encodeURIComponent(original);
    if (failed >= 2) return <span className="ff-photo-unavailable"><ImageSquare size={24}/>图片暂时无法加载</span>;
    return <img src={src} alt={alt} loading="lazy" decoding="async" referrerPolicy="no-referrer"
        onError={() => setFailed(n => local ? 2 : n + 1)}/>;
}

/** 看大图依次试：原图、走代理的原图、走代理的缩略图。微博图床不给跨域读取，保存时也靠代理那条。 */
function viewerImage(image: FriendFeedImage): ViewerImage {
    if (isLocalFriendImage(image.url)) return {sources: [image.url], name: '动态配图'};
    const proxied = (url: string) => getProxyWorkerUrl().replace(/\/+$/,'')+'/weibo-image?url='+encodeURIComponent(url);
    return {sources: [...new Set([image.url, proxied(image.url), proxied(image.thumbnail)])], name: '动态配图', link: image.url, noReferrer: true};
}

export default function FriendFeedImages({images, imageCards, previewLimit = 9, carousel = false}: {images: FriendFeedImage[]; imageCards?:FriendImageCard[]; previewLimit?: 4 | 9; carousel?: boolean}) {
    const {show, viewer} = useImageViewer();
    const [slide, setSlide] = useState(0), strip = useRef<HTMLDivElement>(null);
    const safe = images.filter(isFriendImage).slice(0,18);
    if (!safe.length) return <FriendFeedImageCards cards={imageCards}/>;
    const limit = carousel ? safe.length : previewLimit;
    return <><div ref={strip} className={`ff-photo-grid${carousel ? ' ff-photo-carousel' : ''}`} data-count={Math.min(safe.length,limit)} aria-label="动态配图"
        onScroll={carousel ? e => setSlide(Math.max(0, Math.min(safe.length - 1, Math.round(e.currentTarget.scrollLeft / Math.max(1, e.currentTarget.clientWidth))))) : undefined}>
        {safe.slice(0,limit).map((image, i) => <button type="button" key={`${i}:${image.url}`} aria-label={`查看配图 ${i + 1}，共 ${safe.length} 张`}
            onClick={() => show(safe.map(viewerImage), i)}><Photo image={image} alt={`动态配图 ${i + 1}`}/>
            {i === limit-1 && safe.length > limit && <span className="ff-photo-extra">+{safe.length - limit}</span>}</button>)}
    </div>{carousel && safe.length > 1 && <div className="ff-carousel-controls"><button type="button" aria-label="轮播上一张" disabled={slide === 0}
        onClick={() => strip.current?.scrollTo({left: (slide - 1) * strip.current.clientWidth})}><CaretLeft size={16}/></button><span>{slide + 1} / {safe.length} · 左右滑动</span>
        <button type="button" aria-label="轮播下一张" disabled={slide >= safe.length - 1} onClick={() => strip.current?.scrollTo({left: (slide + 1) * strip.current.clientWidth})}><CaretRight size={16}/></button></div>}
    {viewer}<FriendFeedImageCards cards={imageCards}/></>;
}
