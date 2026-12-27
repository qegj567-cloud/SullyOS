/**
 * 年度报告整页背景：按章节切换四种轻氛围（冬日雪原、暖阳晨笺、暮霞信笺、静谧星夜），
 * 仅使用纯色扁平矢量图形与轻量飘雪/纸飞机，保证 html2canvas 存图一致且不吃渲染。
 * 取舍见 docs/year-review.md「整页雪景」。
 */
import React, { useEffect, useRef, useState } from 'react';
import type { YearReviewPageId } from '../../utils/yearReview/copy';

export type YearReviewTheme = 'day' | 'dawn' | 'dusk' | 'night';

export function Pine({ x, y, size, leaf = '#557666', trunk = '#79674f', snow = '#fffdf4' }: { x: number; y: number; size: number; leaf?: string; trunk?: string; snow?: string }) {
    return <g transform={`translate(${x} ${y}) scale(${size})`}>
        <path d="M-2 0V-23H2V0Z" fill={trunk} />
        <path d="M0-76L-14-48L-8-49L-20-30L-12-31L-25-9Q0-4 25-9L12-31L20-30L8-49L14-48Z" fill={leaf} />
        <path d="M0-76L-14-48L-6-50L0-55L8-50L14-48ZM-12-43L-20-30L-10-32L-3-37L-14-35ZM13-25L24-9L14-12L5-18L17-15Z" fill={snow} />
    </g>;
}

export function Cottage({ wall = '#c37a55' }: { wall?: string }) {
    return <>
        <path d="M258 112V89L278 72L299 89V112Z" fill={wall}/>
        <path d="M289 79V69H295V84M273 112V98H282V112" fill="#825343"/>
        <path d="M254 91L278 70L303 91" fill="none" stroke="#fffcf3" strokeWidth="6" strokeLinecap="round" strokeLinejoin="round"/>
        <path d="M263 94H270V101H263ZM286 94H293V101H286Z" fill="#ffe498"/>
    </>;
}

// 每章的视觉主题，以及有人出镜时两人的主题动作。相邻章节成组过渡，动作跟着该页主题走。
export const chapters = {
    cover: ['day', 'lean'],
    firstDay: ['dawn', 'hello'], total: ['dawn', 'chat'],
    topChar: ['dusk', 'cheer'], withChar: ['dusk', 'lean'], firstTalk: ['dusk', 'hello'], bestMonth: ['dusk', 'cheer'],
    hours: ['night', 'sleep'], lights: ['night', 'stars'],
    phrases: ['dawn', 'chat'], habits: ['dawn', 'dance'],
    apart: ['dusk', 'wait'], notes: ['dusk', 'letter'],
    meet: ['day', 'hello'],
    memory: ['night', 'stars'], neural: ['night', 'stars'], recalled: ['night', 'think'],
    story: ['dawn', 'think'], once: ['dawn', 'wish'],
    wishes: ['dusk', 'wish'],
    life: ['day', 'dance'], achievements: ['night', 'cheer'], everyone: ['day', 'dance'],
    keywords: ['dusk', 'wish'], letter: ['dusk', 'letter'],
    summary: ['day', 'pose'],
} as const satisfies Record<YearReviewPageId, readonly [YearReviewTheme, string]>;

export const pageTheme = (page: YearReviewPageId): YearReviewTheme => chapters[page][0];

export const PALETTES: Record<YearReviewTheme, {
    sky: string; far: string; near: string; snow: string; front: string; sun: string;
    leaf: string; trunk: string; wall: string; line: string; fold: string; plane: string;
}> = {
    // 冬日雪原（经典原味）
    day: { sky: '#dbece9', far: '#b9d5ca', near: '#94b8aa', snow: '#f3f5ee', front: '#fffef8', sun: '#fff2bd', leaf: '#557666', trunk: '#79674f', wall: '#c37a55', line: '#557a6d', fold: '#a5c4b7', plane: '#fffef7' },
    // 暖阳晨笺（浅暖杏底）
    dawn: { sky: '#faeadb', far: '#ecd3bd', near: '#d8b29b', snow: '#f8f0e6', front: '#fffcf6', sun: '#fffbd4', leaf: '#6f8069', trunk: '#86694f', wall: '#bf7352', line: '#9c6f57', fold: '#e3c1aa', plane: '#fffef7' },
    // 暮霞信笺（浅柔粉底）
    dusk: { sky: '#f5e2df', far: '#dfc4c7', near: '#c3a5b0', snow: '#f6edee', front: '#fffbfa', sun: '#fff3d0', leaf: '#75798a', trunk: '#75636a', wall: '#b5705f', line: '#8b6878', fold: '#dabcc6', plane: '#fffef7' },
    // 静谧浅夜（浅蓝星夜底，保持深字高对比）
    night: { sky: '#cfd9e9', far: '#b7c4db', near: '#9badc9', snow: '#edf0f6', front: '#fbfcff', sun: '#fff4cf', leaf: '#5b7390', trunk: '#6b6677', wall: '#a9776a', line: '#56698c', fold: '#a3b3d0', plane: '#fffef7' },
};

export const snowSky = (page: YearReviewPageId) => PALETTES[pageTheme(page)].sky;

interface Route { d: string; seconds: number; from: number; to?: number; /** 往左飞，机身上下翻过来才不会倒着 */ left?: boolean; /** 按页面底边对齐，沿着雪地飞 */ low?: boolean }

const DAY_ROUTES: Route[] = [
    { d: 'M-50 150C40 205 120 230 190 202C262 172 268 88 214 88C158 88 160 180 226 196C300 214 360 156 450 130', seconds: 9, from: 1 },
    { d: 'M452 118C350 96 270 170 170 138S40 190 -50 150', seconds: 9, from: .6, left: true },
    { d: 'M258 690C330 668 384 600 366 480C350 380 300 330 322 250C340 186 390 150 450 120', seconds: 9.5, from: .3, to: 1.1, low: true },
    { d: 'M-50 262C50 150 130 130 200 182S330 250 450 178', seconds: 8, from: .85 },
];
const NIGHT_ROUTES: Route[] = [
    // 绕月亮一圈
    { d: 'M-50 118C70 96 170 120 250 160C322 194 380 168 372 122C364 88 312 88 300 122C284 160 350 204 450 186', seconds: 10, from: .9 },
    { d: 'M452 118C350 160 250 108 150 130S20 108 -50 126', seconds: 9, from: .55, left: true },
];
// 字多的页面上方没有空处，只沿着雪地和右侧边缘飞。
const LOW_ROUTES: Route[] = [
    { d: 'M-50 752C50 730 110 786 190 768S330 732 450 742', seconds: 9, from: .7, low: true },
    { d: 'M452 716C350 700 300 764 210 748S60 708 -50 734', seconds: 9, from: .55, left: true, low: true },
    { d: 'M258 752C320 744 372 720 374 640C376 560 344 548 346 590C350 640 400 620 450 560', seconds: 8.5, from: .3, to: .8, low: true },
];

/** 机头朝右上的纸飞机：远侧机翼、折面、近侧机翼。年度海报也用这一架。 */
export function PaperPlane({ line, fold, body = '#fffef7' }: { line: string; fold: string; body?: string }) {
    return <g stroke={line} strokeWidth="1.6" strokeLinejoin="round">
        <path d="M-38-10L34-30L-17-1Z" fill={body} />
        <path d="M-17-1L34-30L-10 2L-18 13Z" fill={fold} />
        <path d="M-10 2L34-30L8 12Z" fill={body} />
    </g>;
}

const WAIT_SECONDS = 2.5;
/** 航线按 390 宽的手机画；宽屏上横向拉开，高低和机身最多放大到这么多倍，免得压到正文 */
const MAX_SCALE = 1.15;

/** 一架接一架地飞，每架随机换一条航线，起飞时按当时的屏幕尺寸摆好。 */
function Flights({ routes, line, fold, body }: { routes: Route[]; line: string; fold: string; body: string }) {
    const host = useRef<HTMLDivElement>(null);
    const [size, setSize] = useState<[number, number]>();
    const [flight, setFlight] = useState(() => ({ count: 0, at: Math.floor(Math.random() * routes.length) }));
    const route = routes[flight.at];
    useEffect(() => {
        if (host.current) setSize([host.current.offsetWidth, host.current.offsetHeight]);
        const timer = setTimeout(() => setFlight(({ count, at }) => ({
            count: count + 1,
            at: (at + 1 + Math.floor(Math.random() * (routes.length - 1))) % routes.length,
        })), (route.seconds + WAIT_SECONDS) * 1000);
        return () => clearTimeout(timer);
    }, [flight, routes, route]);
    return <div ref={host} className="yr-flight">
        {size && <Flight key={flight.count} route={route} width={size[0]} height={size[1]} line={line} fold={fold} body={body} />}
    </div>;
}

function Flight({ route: { d, seconds, from, to = from, left, low }, width, height, line, fold, body }: { route: Route; width: number; height: number; line: string; fold: string; body: string }) {
    const scale = Math.min(width / 390, MAX_SCALE);
    const path = d.replace(/(-?[\d.]+) (-?[\d.]+)/g, (_, x, y) =>
        `${x * width / 390} ${low ? height - (844 - y) * scale : y * scale}`);
    const run = { dur: `${seconds}s`, fill: 'freeze' } as const;
    const ease = { calcMode: 'spline', keyTimes: '0;1', keySplines: '.35 .15 .6 .85' } as const;
    return <svg width={width} height={height}>
        <mask id="yr-trail" maskUnits="userSpaceOnUse" x="0" y="0" width={width} height={height}>
            <path d={path} pathLength={100} fill="none" stroke="#fff" strokeWidth="3" strokeDasharray="15 300" strokeDashoffset="20">
                <animate attributeName="stroke-dashoffset" values="20;-80" {...run} {...ease} />
            </path>
        </mask>
        <g opacity="0">
            <animate attributeName="opacity" values="0;1;1;0" keyTimes="0;.06;.9;1" {...run} />
            <path mask="url(#yr-trail)" d={path} fill="none" stroke={line} strokeWidth="1.4" strokeDasharray="3 5" strokeLinecap="round" />
            <g>
                <animateMotion path={path} rotate="auto" keyPoints="0;1" {...run} {...ease} />
                <g>
                    <animateTransform attributeName="transform" type="scale" values={`${from * scale};${to * scale}`} {...run} {...ease} />
                    {/* 转 29.6 度后机头正对前进方向 */}
                    <g transform={`scale(1 ${left ? -1 : 1}) rotate(29.6)`}><PaperPlane line={line} fold={fold} body={body} /></g>
                </g>
            </g>
        </g>
    </svg>;
}

// 三层大小和快慢不同的雪：数量、半径、落一格的秒数、透明度。图案上下能接上，往下挪一格正好循环。
// 用 SVG 图案平铺，不用 CSS 背景图：iOS 上背景里的 SVG 会让 html2canvas 的画布被判为跨域，图片存不出来。
const SNOW = ([[22, 1.2, 23, .75], [13, 2, 16, .9], [6, 3, 11, .95]] as const).map(([count, r, seconds, opacity], layer) =>
    ({ id: `yr-flakes-${layer}`, seconds, opacity, flakes: Array.from({ length: count }, (_, i) =>
        <circle key={i} cx={(i * 149 + layer * 83 + i * i * 7) % 382 + 4} cy={(i * 97 + layer * 131 + i * i * 13) % 414 + 4} r={r * (.75 + i % 3 * .25)} />) }));

export const STAR_PATH = 'M0-8L2-2L7 0L2 2L0 8L-2 2L-7 0L-2-2Z';

/**
 * full：这一页字多，景物往下沉一些，飞机只走边上和底下。yr-parked 是减弱动态效果和存图时停着的那架。
 * 存图时由分享面板把这一层搬进截图范围，换成静止的样子，见 YearReviewShareSheet 的 capturePage。
 */
export default function YearSnowBackdrop({ page, full }: { page: YearReviewPageId; full: boolean }) {
    const theme = pageTheme(page);
    const c = PALETTES[theme];
    const night = theme === 'night';
    const pine = { leaf: c.leaf, trunk: c.trunk };
    const ground = '0 560 390 284';
    // 定位都放在外层 div 上：html2canvas 会把算好的定位写进导出的 SVG，直接定位的 SVG 会在图里偏出画面。
    // 宽屏上只有山/云和雪地横向拉开，树、小屋、日月保持比例，贴着两边。
    return <div className="yr-backdrop" data-theme={theme} aria-hidden="true">
        <div className="yr-sky">
            <svg viewBox="0 0 390 300" preserveAspectRatio="xMaxYMin meet">
                {night && <g>
                    <path d="M338 89A21 21 0 1 0 359 112A17.5 17.5 0 1 1 338 89Z" fill={c.sun} />
                    {[[44, 118, .9], [142, 92, .65], [218, 124, .85], [370, 232, .65], [26, 224, .55], [278, 72, .5]].map(([x, y, size]) =>
                        <path key={`${x}-${y}`} transform={`translate(${x} ${y}) scale(${size})`} d={STAR_PATH} fill="#fffdf2" />)}
                </g>}
                {theme === 'dawn' && <g>
                    <circle cx="322" cy="96" r="56" fill="#fff4c7" opacity=".45" />
                    <circle cx="322" cy="96" r="32" fill="#fff8dc" opacity=".88" />
                    {[[58, 108, .7], [176, 86, .55], [264, 152, .6]].map(([x, y, size]) =>
                        <path key={`${x}-${y}`} transform={`translate(${x} ${y}) scale(${size})`} d={STAR_PATH} fill="#fffdf6" opacity=".85" />)}
                </g>}
                {theme === 'dusk' && <g>
                    <circle cx="326" cy="98" r="44" fill="#fff2d6" opacity=".45" />
                    <path d="M334 80A16 16 0 1 0 350 98A13.5 13.5 0 1 1 334 80Z" fill="#fff7dd" opacity=".9" />
                    {[[46, 116, .65], [156, 94, .5], [242, 134, .6], [358, 186, .5]].map(([x, y, size]) =>
                        <path key={`${x}-${y}`} transform={`translate(${x} ${y}) scale(${size})`} d={STAR_PATH} fill="#fffbf2" opacity=".8" />)}
                </g>}
                {!full && <g className="yr-parked" transform="translate(292 190)"><PaperPlane line={c.line} fold={c.fold} body={c.plane} /></g>}
            </svg>
        </div>
        <div className="yr-ground" style={{ transform: full ? 'translateY(21.8%)' : 'none' }}>
            {theme === 'day' && <>
                <svg viewBox={ground} preserveAspectRatio="xMaxYMax meet">
                    <circle cx="318" cy="610" r="30" fill={c.sun} />
                </svg>
                <svg viewBox={ground} preserveAspectRatio="none">
                    <path fill={c.far} d="M0 640Q60 590 130 632T265 628T390 604V844H0Z" />
                    <path fill={c.near} d="M0 668Q80 698 160 672T300 670T390 648V844H0Z" />
                    <path fill={c.snow} d="M0 728Q90 692 190 720T390 702V844H0Z" />
                    <path fill={c.front} d="M0 782Q100 750 210 776T390 760V844H0Z" />
                </svg>
                <svg viewBox={ground} preserveAspectRatio="xMinYMax meet">
                    <Pine x={36} y={762} size={1.55} {...pine} /><Pine x={84} y={745} size={.95} {...pine} />
                </svg>
                <svg viewBox={ground} preserveAspectRatio="xMaxYMax meet">
                    <Pine x={360} y={752} size={1.3} {...pine} /><Pine x={326} y={736} size={.75} {...pine} />
                    <g transform="translate(-92 594) scale(1.25)"><Cottage wall={c.wall} /></g>
                    {full && <g className="yr-parked" transform="translate(196 690) scale(.7)"><PaperPlane line={c.line} fold={c.fold} body={c.plane} /></g>}
                </svg>
            </>}
            {theme === 'dawn' && <>
                <svg viewBox={ground} preserveAspectRatio="none">
                    <path fill="#fff8ec" opacity=".7" d="M-10 688Q45 646 108 666Q165 636 228 662Q300 644 398 672V844H-10Z" />
                    <path fill={c.far} d="M0 688Q95 648 196 676T390 664V844H0Z" />
                    <path fill={c.near} d="M0 724Q110 694 220 718T390 706V844H0Z" />
                    <path fill={c.snow} d="M0 758Q95 734 205 754T390 742V844H0Z" />
                    <path fill={c.front} d="M0 794Q115 774 235 790T390 782V844H0Z" />
                </svg>
                <svg viewBox={ground} preserveAspectRatio="xMaxYMax meet">
                    {full && <g className="yr-parked" transform="translate(196 698) scale(.7)"><PaperPlane line={c.line} fold={c.fold} body={c.plane} /></g>}
                </svg>
            </>}
            {theme === 'dusk' && <>
                <svg viewBox={ground} preserveAspectRatio="none">
                    <path fill="#fff5f7" opacity=".72" d="M-10 676Q58 632 132 658Q198 624 276 654Q340 638 400 664V844H-10Z" />
                    <path fill={c.far} d="M0 684Q90 656 184 680T390 664V844H0Z" />
                    <path fill={c.near} d="M0 722Q100 698 214 720T390 704V844H0Z" />
                    <path fill={c.snow} d="M0 758Q110 738 228 754T390 744V844H0Z" />
                    <path fill={c.front} d="M0 796Q100 778 212 792T390 784V844H0Z" />
                </svg>
                <svg viewBox={ground} preserveAspectRatio="xMaxYMax meet">
                    {full && <g className="yr-parked" transform="translate(196 698) scale(.7)"><PaperPlane line={c.line} fold={c.fold} body={c.plane} /></g>}
                </svg>
            </>}
            {night && <>
                <svg viewBox={ground} preserveAspectRatio="none">
                    <path fill={c.far} d="M0 648Q70 598 148 638T282 630T390 612V844H0Z" />
                    <path fill={c.near} d="M0 684Q85 708 175 680T312 686T390 662V844H0Z" />
                    <path fill={c.snow} d="M0 742Q95 712 205 734T390 720V844H0Z" />
                    <path fill={c.front} d="M0 792Q105 768 215 786T390 776V844H0Z" />
                </svg>
                <svg viewBox={ground} preserveAspectRatio="xMinYMax meet">
                    <Pine x={36} y={768} size={1.35} {...pine} />
                </svg>
                <svg viewBox={ground} preserveAspectRatio="xMaxYMax meet">
                    <Pine x={356} y={760} size={1.2} {...pine} />
                    {full && <g className="yr-parked" transform="translate(196 694) scale(.7)"><PaperPlane line={c.line} fold={c.fold} body={c.plane} /></g>}
                </svg>
            </>}
        </div>
        {(theme === 'day' || night) && SNOW.map(({ id, seconds, opacity, flakes }) => <div key={id} className="yr-flakes" style={{ animationDuration: `${seconds}s` }}>
            <svg width="100%" height="100%">
                <pattern id={id} width="390" height="422" patternUnits="userSpaceOnUse" fill="#fff" fillOpacity={opacity}>{flakes}</pattern>
                <rect width="100%" height="100%" fill={`url(#${id})`} />
            </svg>
        </div>)}
        <Flights key={`${page}${full}`} routes={full ? LOW_ROUTES : night ? NIGHT_ROUTES : DAY_ROUTES} line={c.line} fold={c.fold} body={c.plane} />
    </div>;
}
