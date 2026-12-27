import React from 'react';

/**
 * 年度报告开场页上方的画面。现在是一块素净的占位，正式插图由负责视觉的维护者替换，换的时候只改这个文件。
 * 外层给它留了一整块位置（高度跟屏幕走、有上下限），文字和按钮排在它下面，不会压到画面上。
 */
export default function YearReviewIntroArt() {
    return <div aria-hidden="true" className="relative min-h-[140px] shrink-0 overflow-hidden rounded-[28px] bg-[#eef1ea]" style={{ height: 'min(280px, 34vh)' }}>
        <span className="absolute -right-12 -top-12 h-48 w-48 rounded-full bg-[#dfe5d6]" />
        <span className="absolute bottom-8 left-8 h-14 w-14 rounded-full bg-[#c3ccb6]" />
    </div>;
}
