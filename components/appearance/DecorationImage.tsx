import React from 'react';

/** 桌面贴纸在外观页里的图。只恢复了文字备份时图片为空，条目还在，用占位块表示，等媒体备份补回。 */
export default function DecorationImage({ content, className, flip }: { content: string; className: string; flip?: boolean }) {
    if (!content) return <span role="img" aria-label="图片未恢复" className={`block rounded-xl bg-slate-300 ${className}`} />;
    return <img src={content} alt="" className={`object-contain ${className}`} style={{ transform: flip ? 'scaleX(-1)' : undefined }} draggable={false} />;
}
