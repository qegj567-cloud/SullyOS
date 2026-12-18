/**
 * 年度报告的开场页：启动弹窗链里的一整页（components/PhoneShell.tsx），开放期内只出一次。
 * 上方是画面（YearReviewIntroArt），下面是年份、一句话、数据截止的说明和两个按钮。设计见 docs/year-review.md「入口和开放时间」。
 */
import React from 'react';
import { useModalOpenMarker } from '../../utils/modalOpenMarker';
import { YEAR_REVIEW_YEAR } from '../../utils/yearReview/opening';
import { yearReviewCutoffText } from '../../utils/yearReview/percentiles';
import { activeYearReviewPercentiles } from '../../utils/yearReview/previewPercentiles';
import YearReviewIntroArt from './YearReviewIntroArt';

export default function YearReviewIntro({ onGo, onLater }: { onGo: () => void; onLater: () => void }) {
    useModalOpenMarker(true);
    const table = activeYearReviewPercentiles();
    return <div role="dialog" aria-modal="true" aria-labelledby="year-review-intro-title"
        className="fixed inset-0 z-[9998] no-scrollbar overflow-y-auto bg-[#f5f6f4] px-6 text-slate-700 motion-safe:animate-fade-in"
        style={{
            paddingTop: 'max(24px, calc(var(--chrome-top) + 16px))',
            paddingBottom: 'calc(var(--safe-bottom, 0px) + 28px)',
            fontFamily: "'Quicksand', 'Noto Sans SC', system-ui, sans-serif",
        }}>
        {/* 宽屏上不跟着屏幕拉满，保持手机上的版式 */}
        <div className="mx-auto flex min-h-full w-full max-w-[480px] flex-col gap-6">
        <YearReviewIntroArt />
        <div className="flex shrink-0 flex-col gap-1.5">
            <span className="text-xs font-semibold tracking-[0.3em] text-[#66735a]">年度报告</span>
            <h1 id="year-review-intro-title" className="m-0 text-[72px] font-semibold leading-none tracking-[-0.02em] text-slate-800">{YEAR_REVIEW_YEAR}</h1>
        </div>
        <p className="m-0 shrink-0 text-base leading-[1.75]">这一年，你和 TA 们说了多少话，见了几面，哪一天聊到最晚。都替你数好了。</p>
        <div className="flex-1" />
        <p className="m-0 shrink-0 text-xs leading-[1.8] text-slate-500">
            你的数据统计到打开报告的那一刻，只在这台设备上计算。
            {table && <><br />和大家的对比，用的是截至 {yearReviewCutoffText(table.cutoff)} 的数据。</>}
        </p>
        <div className="flex shrink-0 flex-col gap-2.5">
            <button type="button" onClick={onGo} className="h-[52px] rounded-[18px] bg-[#66735a] text-base font-bold text-white">去看看</button>
            <button type="button" onClick={onLater} className="h-12 rounded-2xl text-sm font-semibold text-slate-600 active:bg-black/5">以后再说</button>
        </div>
        </div>
    </div>;
}
