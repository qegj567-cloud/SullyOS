/**
 * 年度报告开场页上方的画面：年末的雪夜，纸飞机从小屋飞起，身后的航线上挂着十二盏灯，一盏是一个月；
 * 山坡上两个雪人并肩抬头看。用的是报告里那片雪景的树、小屋和纸飞机，翻开以后天就亮了。
 * 只有扁平图形，不请求图片。外层高度跟屏幕走、有上下限，画面按中间裁切，要紧的东西都放在中段。
 */
import React from 'react';
import { Cottage, PaperPlane, Pine, STAR_PATH } from './YearSnowBackdrop';
import './yearReviewIntroArt.css';

type Point = readonly [number, number];
/** 航线：起点，后面每段是两个控制点加终点 */
const START: Point = [263, 174];
const CURVES: readonly (readonly [Point, Point, Point])[] = [
    [[226, 150], [190, 196], [136, 178]],
    [[82, 160], [34, 138], [62, 104]],
    [[86, 76], [132, 130], [176, 110]],
    [[210, 95], [230, 88], [285, 76]],
];
const TRAIL = `M${START}${CURVES.map(curve => `C${curve.join(' ')}`).join('')}`;

/** 沿航线等距取十二个点，首尾各留一段给小屋和飞机。 */
const LIGHTS: Point[] = (() => {
    const points: Point[] = [START];
    CURVES.forEach(([a, b, end], i) => {
        const from = i ? CURVES[i - 1][2] : START;
        for (let step = 1; step <= 40; step++) {
            const t = step / 40, u = 1 - t;
            const at = (k: 0 | 1) => u ** 3 * from[k] + 3 * u * u * t * a[k] + 3 * u * t * t * b[k] + t ** 3 * end[k];
            points.push([at(0), at(1)]);
        }
    });
    const lengths = [0];
    for (let i = 1; i < points.length; i++) lengths.push(lengths[i - 1] + Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]));
    const total = lengths[lengths.length - 1];
    return Array.from({ length: 12 }, (_, month) => points[lengths.findIndex(length => length >= total * (.05 + month * .0755))]);
})();

const STARS = [[36, 58, .6], [104, 44, .8], [164, 58, .5], [214, 36, .6], [334, 118, .7], [226, 128, .45], [22, 142, .5]] as const;
/** 上下两份拼成一条，往下挪一格正好接上 */
const FLAKES = Array.from({ length: 26 }, (_, i) => [(i * 137 + i * i * 11) % 356 + 2, (i * 89 + i * i * 17) % 276 + 2, .9 + i % 3 * .6] as const);

function Snowman({ x, y, size, tilt, scarf }: { x: number; y: number; size: number; tilt: number; scarf: string }) {
    return <g transform={`translate(${x} ${y}) scale(${size})`}>
        <ellipse cy="1" rx="15" ry="3" fill="#a9c4ba" />
        <circle cy="-11" r="12.5" fill="#fffef8" />
        <path d="M-7-20Q0-15 7-20L8-16Q0-11-8-16Z" fill={scarf} />
        <path d="M5-17L9-7L5-6L2-15Z" fill={scarf} />
        {/* 头朝着飞机那边抬起来 */}
        <g transform={`rotate(${tilt} 0 -20)`}>
            <circle cy="-28" r="9" fill="#fffef8" />
            <circle cx="-1.5" cy="-30.5" r="1.1" fill="#3c4f4d" /><circle cx="4.5" cy="-31.5" r="1.1" fill="#3c4f4d" />
            <path d="M2-28.5L9-29.5L2.4-26.4Z" fill="#d98b58" />
        </g>
    </g>;
}

export default function YearReviewIntroArt() {
    const pine = { leaf: '#3f5f56', trunk: '#5b5143' };
    return <div aria-hidden="true" className="yr-intro-art relative min-h-[140px] shrink-0 overflow-hidden rounded-[28px] bg-[#f5f6f4]" style={{ height: 'min(280px, 34vh)' }}>
        <svg viewBox="0 0 360 280" preserveAspectRatio="xMidYMid slice" className="absolute inset-0 h-full w-full">
            <defs>
                <radialGradient id="yr-intro-warm"><stop offset="0" stopColor="#ffe498" stopOpacity=".75" /><stop offset=".45" stopColor="#ffe498" stopOpacity=".26" /><stop offset="1" stopColor="#ffe498" stopOpacity="0" /></radialGradient>
            </defs>
            <rect width="360" height="280" fill="#486769" />
            <ellipse cx="190" cy="214" rx="250" ry="84" fill="#5b7d7c" />
            {STARS.map(([x, y, size]) => <path key={x} transform={`translate(${x} ${y}) scale(${size})`} d={STAR_PATH} fill="#fff7dc" opacity=".8" />)}

            <path d="M0 188Q52 152 112 180T226 174T360 160V280H0Z" fill="#7d9f97" />
            <path d="M0 212Q74 184 152 206T300 190T360 198V280H0Z" fill="#a9c4ba" />
            <Pine x={24} y={214} size={.62} {...pine} />
            <Pine x={50} y={222} size={.84} {...pine} />
            <Pine x={334} y={206} size={.8} {...pine} />
            <Pine x={312} y={201} size={.5} {...pine} />

            <path d={TRAIL} fill="none" stroke="#dcebe4" strokeWidth="1.4" strokeDasharray="3 5" strokeLinecap="round" opacity=".7" />
            {LIGHTS.map(([x, y], month) => <g key={month} className="yr-intro-light" style={{ animationDelay: `${.3 + month * .14}s` }}>
                <circle cx={x} cy={y} r="13" fill="url(#yr-intro-warm)" />
                <circle cx={x} cy={y} r="3.4" fill="#fff0b8" />
            </g>)}

            <g transform="translate(-13 95)">
                <circle className="yr-intro-window" cx="278" cy="98" r="50" fill="url(#yr-intro-warm)" />
                <Cottage />
            </g>
            <path d="M0 236Q88 204 186 222T360 214V280H0Z" fill="#d3e2da" />
            <path d="M0 256Q120 232 236 246T360 240V280H0Z" fill="#e9f0ea" />
            <Snowman x={126} y={240} size={1.12} tilt={14} scarf="#7f936c" />
            <Snowman x={160} y={242} size={.98} tilt={12} scarf="#c37a55" />

            <g transform="translate(303 68) scale(.86)"><g className="yr-intro-plane"><PaperPlane line="#2f4a4a" fold="#a5c4b7" /></g></g>

            <g className="yr-intro-snow" fill="#fff" opacity=".8">
                {[-280, 0].map(top => FLAKES.map(([x, y, r], i) => <circle key={`${top}-${i}`} cx={x} cy={y + top} r={r} />))}
            </g>
        </svg>
    </div>;
}
