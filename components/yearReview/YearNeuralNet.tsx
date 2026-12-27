/**
 * 「神经链接」页的动画：记忆里最常出现的词是一个个神经元，连线长出来之后，信号沿着线走，走到哪个词哪个词亮一下。
 * 会动的都在同一个 SVG 时间轴上，光点到的时候词才亮。静止、减弱动态和存图时就是连好线的样子。
 */
import React, { useMemo } from 'react';

const WIDTH = 342;
const HEIGHT = 236;
/** 信号走一条线用几秒；等线都长好再出发 */
const STEP = .75;
const START = 2.6;
const TINTS = ['#fffef9', '#fdf0d0', '#f6e0d8', '#e4ebdd'];

interface Cell { x: number; y: number; w: number; h: number; size: number }
interface Net { cells: Cell[]; dots: { x: number; y: number; r: number; to: number }[]; edges: [number, number][]; walks: number[][] }

const textWidth = (text: string, size: number) => Array.from(text).reduce((sum, char) => sum + (char.charCodeAt(0) < 256 ? .62 : 1), 0) * size;

/** 摆位置只看词和连线，同一份报告每次打开都一样。 */
export function layoutNet(words: string[], links: [number, number][], memories: number): Net {
    // 从中间往外一圈圈找空位，出现得多的词先占中间；实在放不下的不放
    const spiral = (count: number, i: number) => {
        const r = Math.sqrt(i / count), angle = i * 2.39996;
        return [WIDTH / 2 + r * (WIDTH / 2) * Math.cos(angle), HEIGHT / 2 + r * (HEIGHT / 2) * Math.sin(angle)];
    };
    const cells: (Cell | null)[] = words.map(() => null);
    words.forEach((word, n) => {
        const size = n < 1 ? 21 : n < 4 ? 17 : n < 9 ? 14 : 12;
        const w = textWidth(word, size) + size * 1.3, h = size * 1.9;
        for (let i = 0; i < 900 && !cells[n]; i++) {
            const [x, y] = spiral(900, i);
            if (x - w / 2 < 1 || x + w / 2 > WIDTH - 1 || y - h / 2 < 1 || y + h / 2 > HEIGHT - 1) continue;
            if (cells.every(c => !c || Math.abs(c.x - x) > (c.w + w) / 2 + 20 || Math.abs(c.y - y) > (c.h + h) / 2 + 13)) cells[n] = { x, y, w, h, size };
        }
    });
    const placed = cells.flatMap((c, i) => (c ? [i] : []));
    const gap = (a: number, b: number) => Math.hypot(cells[a]!.x - cells[b]!.x, cells[a]!.y - cells[b]!.y);
    const degree = words.map(() => 0);
    const edges: [number, number][] = [];
    const join = (a: number, b: number) => { edges.push([a, b]); degree[a]++; degree[b]++; };
    for (const [a, b] of links) if (cells[a] && cells[b] && degree[a] < 5 && degree[b] < 5) join(a, b);
    // 没和别的词一起出现过的，连到最近的一个，画面上不落单
    for (const a of placed) {
        const near = degree[a] ? undefined : placed.filter(b => b !== a).sort((m, n) => gap(a, m) - gap(a, n))[0];
        if (near !== undefined) join(a, near);
    }
    // 词以外的记忆画成小点，补满空处
    const dots: Net['dots'] = [];
    for (let i = 0; i < 400 && placed.length && dots.length < Math.min(26, memories - placed.length); i++) {
        const [x, y] = spiral(400, i + .5);
        if (placed.some(c => Math.abs(cells[c]!.x - x) < cells[c]!.w / 2 + 9 && Math.abs(cells[c]!.y - y) < cells[c]!.h / 2 + 9)) continue;
        if (x < 5 || x > WIDTH - 5 || y < 5 || y > HEIGHT - 5 || dots.some(d => Math.hypot(d.x - x, d.y - y) < 22)) continue;
        const to = placed.reduce((best, c) => (Math.hypot(cells[c]!.x - x, cells[c]!.y - y) < Math.hypot(cells[best]!.x - x, cells[best]!.y - y) ? c : best), placed[0]);
        dots.push({ x, y, r: 2.4 + i % 3 * .7, to });
    }
    // 两个信号各走一条不回头的路，走到底再原路回来，首尾相接
    const walkFrom = (start: number | undefined) => {
        const walk = start === undefined ? [] : [start];
        while (walk.length && walk.length < 8) {
            const here = walk[walk.length - 1];
            const next = edges.flatMap(([a, b]) => (a === here ? [b] : b === here ? [a] : [])).filter(i => !walk.includes(i)).sort((a, b) => degree[b] - degree[a])[0];
            if (next === undefined) break;
            walk.push(next);
        }
        return walk.length > 1 ? [...walk, ...walk.slice(0, -1).reverse()] : [];
    };
    const first = walkFrom(placed[0]);
    const second = walkFrom(placed.filter(i => !first.includes(i)).pop() ?? placed[placed.length - 1]);
    // 放不下的词缩成 0 大小，下标才能和 words 对上
    return { cells: cells.map(c => c ?? { x: 0, y: 0, w: 0, h: 0, size: 0 }), dots, edges, walks: [first, second].filter(walk => walk.length) };
}

export default function YearNeuralNet({ words, links, memories, covered, focus, onFocus }: { /** 点中的词，只亮它和它连着的 */ focus: number | null; onFocus: (word: number | null) => void; words: string[]; links: [number, number][]; memories: number; /** 只留空的神经元，不露出词 */ covered: boolean }) {
    const net = useMemo(() => layoutNet(words, links, memories), [words, links, memories]);
    const line = (a: { x: number; y: number }, b: { x: number; y: number }) => `M${a.x.toFixed(1)} ${a.y.toFixed(1)}L${b.x.toFixed(1)} ${b.y.toFixed(1)}`;
    const near = new Set(focus === null ? [] : [focus, ...net.edges.flatMap(([a, b]) => (a === focus ? [b] : b === focus ? [a] : []))]);
    const unit = (n: number) => `${(n / WIDTH * 100).toFixed(2)}cqw`;
    return <div className="yr-net-frame"><div className="yr-net" role="group" data-focus={focus === null ? undefined : ''} aria-label={covered ? '记忆连成的网' : `记忆连成的网，常出现的词有${words.slice(0, 6).join('、')}`}>
        <div className="absolute inset-0"><svg viewBox={`0 0 ${WIDTH} ${HEIGHT}`} width="100%" height="100%" aria-hidden="true">
            <g fill="none" stroke="#56698c" strokeLinecap="round">
                {net.dots.map((d, i) => <path key={i} className="yr-axon" pathLength="1" data-near={d.to === focus ? '' : undefined} d={line(net.cells[d.to], d)} strokeOpacity=".35" style={{ animationDelay: `${1.2 + i * .04}s` }} />)}
                {net.edges.map(([a, b], i) => <path key={`${a}-${b}-${i}`} className="yr-axon" pathLength="1" data-near={a === focus || b === focus ? '' : undefined} d={line(net.cells[a], net.cells[b])} strokeOpacity=".55" strokeWidth="1.4" style={{ animationDelay: `${.3 + i * .06}s` }} />)}
            </g>
            {net.dots.map((d, i) => <circle key={i} className="yr-dot" data-near={d.to === focus ? '' : undefined} cx={d.x} cy={d.y} r={d.r} fill={TINTS[i % TINTS.length]} stroke="#56698c" strokeWidth="1.1" />)}
            <g className="yr-signal">{net.walks.map((walk, w) => {
                const steps = walk.length - 1, seconds = steps * STEP, begin = `${START + w * 1.3}s`;
                return <React.Fragment key={w}>
                    {walk.slice(1, -1).map((cell, k) => {
                        const { x, y, w: width, h } = net.cells[cell], at = (k + 1) / steps, near = .3 / steps;
                        return <rect key={k} x={x - width / 2 - 5} y={y - h / 2 - 5} width={width + 10} height={h + 10} rx={h / 2 + 5} fill="#ffe08a" opacity="0">
                            <animate attributeName="opacity" values="0;0;.95;0;0" keyTimes={[0, at - near, at, Math.min(.999, at + near * 2.2), 1].map(t => t.toFixed(4)).join(';')} dur={`${seconds}s`} begin={begin} repeatCount="indefinite" />
                        </rect>;
                    })}
                    <circle r="4" fill="#ffd666" stroke="#fffdf4" strokeWidth="1.5" opacity="0">
                        <set attributeName="opacity" to="1" begin={begin} />
                        <animateMotion path={walk.map((cell, i) => `${i ? 'L' : 'M'}${net.cells[cell].x.toFixed(1)} ${net.cells[cell].y.toFixed(1)}`).join('')} calcMode="linear" dur={`${seconds}s`} begin={begin} repeatCount="indefinite" />
                    </circle>
                </React.Fragment>;
            })}</g>
        </svg></div>
        {words.map((word, i) => net.cells[i].w > 0 && <button key={word} type="button" disabled={covered} aria-hidden={covered || undefined} aria-pressed={focus === i} data-near={near.has(i) ? '' : undefined}
            onClick={() => onFocus(focus === i ? null : i)} className="yr-neuron" style={{
            left: `${net.cells[i].x / WIDTH * 100}%`, top: `${net.cells[i].y / HEIGHT * 100}%`, width: unit(net.cells[i].w), height: unit(net.cells[i].h),
            marginLeft: `-${unit(net.cells[i].w / 2)}`, marginTop: `-${unit(net.cells[i].h / 2)}`, fontSize: unit(net.cells[i].size), background: TINTS[i % TINTS.length], animationDelay: `${i * .08}s`,
        }}>{covered ? '' : word}</button>)}
    </div></div>;
}
