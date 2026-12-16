import React from 'react';

// Small flat cutouts, shared at 28px (feeding), 32px (menu) and shop size.
const snacks = [
    // 草莓大福
    <>
        <path fill="#f6b6c4" d="M4 25C4 16 11 11 20 11S36 16 36 25Q36 33 20 33T4 25"/>
        <path fill="#e86c79" d="M13 16Q13 10 20 10T27 16Q26 21 20 24Q14 21 13 16"/>
        <path fill="#70ac8e" d="M20 13Q13 13 13 8Q17 8 19 10Q18 7 20 5Q23 7 21 10Q24 8 27 8Q26 13 20 13"/>
    </>,
    // 烤饭团
    <>
        <path fill="#efbd86" d="M4 26Q5 20 14 9Q20 2 26 9Q35 20 36 26Q37 33 29 33H11Q3 33 4 26"/>
        <path fill="#ffdb9e" d="M6 22L14 9Q20 2 26 9L34 22Q36 28 28 28H12Q4 28 6 22"/>
        <rect x="14" y="20" width="12" height="14" rx="1.7" fill="#485474"/>
    </>,
    // 星星糖
    <>
        <path fill="#fac55e" d="M18 6Q20 2 22 6L26 13L34 14Q39 15 35 19L29 25L30 32Q31 37 26 34L20 31L13 34Q8 37 9 32L10 25L5 19Q1 15 6 14L14 13Z"/>
        <path fill="#ffe39b" d="M18 6Q20 2 22 6L25 12L10 25L5 19Q1 15 6 14L14 13Z"/>
    </>,
    // 蜂蜜松饼
    <>
        <rect x="4" y="20" width="32" height="11" rx="5.5" fill="#c88458"/>
        <rect x="4" y="17" width="32" height="10" rx="5" fill="#ffda96"/>
        <rect x="4" y="11" width="32" height="12" rx="6" fill="#df9455"/>
        <ellipse cx="20" cy="14" rx="15" ry="5.4" fill="#f6ba6c"/>
        <path fill="#fff1ae" d="M13 14L18 10L27 12L22 16Z"/>
    </>,
    // 桃子汽水
    <>
        <path fill="#f9a89a" d="M15 7H25V12C25 16 31 15 31 22V31Q31 36 26 36H14Q9 36 9 31V22C9 15 15 16 15 12Z"/>
        <rect x="13" y="4" width="14" height="5" rx="2" fill="#76b6ac"/>
        <path fill="#fff0cd" d="M9 21H31V30H9Z"/>
        <circle cx="20" cy="25.5" r="3.2" fill="#ef8a7d"/>
    </>,
    // 栗子蛋糕
    <>
        <path fill="#d48b77" d="M5 22H35L31 33H9Z"/>
        <path fill="#f2c18d" d="M6 24Q1 21 9 17Q6 14 14 11Q20 6 26 11Q34 14 31 17Q39 21 34 24Z"/>
        <path fill="#98604e" d="M14 11Q14 7 20 4Q26 7 26 11Q26 14 20 14T14 11"/>
    </>,
    // 抹茶团子
    <g transform="rotate(42 20 20)">
        <rect x="18.6" y="10" width="2.8" height="31" rx="1.4" fill="#cb9466"/>
        <circle cx="20" cy="30" r="7.2" fill="#84b596"/>
        <circle cx="20" cy="18.5" r="7.2" fill="#f8dca7"/>
        <circle cx="20" cy="7" r="7.2" fill="#f3a8ad"/>
    </g>,
    // 口袋饼干
    <>
        <path fill="#efbb79" d="M22 5A15.5 15.5 0 1 0 35 18Q29 19 29 13Q22 13 22 5"/>
        <path fill="#ab6c51" d="M12 14l5-2 1 5-5 1ZM22 21l4-2 2 4-4 2ZM13 25l4 1-1 4-4-1Z"/>
    </>,
];

export const TideSnackSvg=React.memo(function TideSnackSvg({index,size=52}:{index:number;size?:number}) {
    return <svg width={size} height={size} viewBox="0 0 40 40" aria-hidden="true" focusable="false">
        {snacks[index]??snacks[7]}
    </svg>;
});
