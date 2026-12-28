/** 第一次翻开报告时的指引：提示放在对应按钮旁边，点一下收起，之后不再出。 */
import React, { useEffect, useRef } from 'react';
import { useModalOpenMarker } from '../../utils/modalOpenMarker';

const TIP = 'relative rounded-[20px] bg-[#fffefe] px-4 py-3.5 text-[15px] leading-[1.7] text-slate-700 shadow-[0_8px_24px_rgba(15,23,42,0.18)]';
const ARROW = 'absolute h-3.5 w-3.5 rotate-45 bg-[#fffefe]';

export default function YearReviewGuide({ onClose }: { onClose: () => void }) {
    useModalOpenMarker(true);
    const button = useRef<HTMLButtonElement>(null);
    useEffect(() => button.current?.focus({ preventScroll: true }), []);
    return <div role="dialog" aria-modal="true" aria-label="年度报告使用指引" onClick={onClose}
        className="absolute inset-0 z-40 flex flex-col justify-between bg-slate-900/60 px-5 motion-safe:animate-fade-in"
        style={{ paddingTop: 'calc(var(--chrome-top) + 72px)', paddingBottom: 'calc(var(--safe-bottom, 0px) + 78px)' }}>
        <div className={`${TIP} max-w-[280px] self-end`}>
            <span aria-hidden="true" className={`${ARROW} -top-1.5 right-2.5`} />
            <strong className="block font-bold text-slate-800">保存与分享</strong>
            保存这一页的图片，或发给角色。最后一页可以一次保存多页。
        </div>
        <div className={`${TIP} flex w-full max-w-[320px] flex-col gap-3 self-center`}>
            <p className="m-0"><strong className="block font-bold text-slate-800">翻页</strong>轻触右侧看下一页，轻触左侧返回上一页，也可左右滑动。</p>
            <button ref={button} type="button" onClick={onClose} className="h-12 rounded-2xl bg-[#66735a] text-[15px] font-bold text-white">知道了</button>
        </div>
        <div className={`${TIP} max-w-[320px] self-center`}>
            <strong className="block font-bold text-slate-800">写评论</strong>
            每一页都可以写评论。发给角色时，TA 会看到这一页的内容和你的评论。
            <span aria-hidden="true" className={`${ARROW} -bottom-1.5 left-1/2 -ml-[7px]`} />
        </div>
    </div>;
}
