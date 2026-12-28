import type { DreamFragment, DreamScript, LostDream } from '../../types';

// 一场梦只抽一次。每种底色能和多种构图搭配，模型不需要知道任何排版指令。
const worlds = {
    night: ['orbit', 'scatter', 'mirror', 'oversize', 'pass', 'slip'],
    tide: ['mirror', 'rain', 'double', 'scatter', 'orbit', 'slip'],
    paper: ['margin', 'fold', 'hollow', 'pass', 'rain', 'oversize'],
    cinema: ['pass', 'scatter', 'margin', 'mirror', 'double', 'fold'],
    bloom: ['spiral', 'hollow', 'rain', 'slip', 'margin', 'mirror'],
    static: ['double', 'rain', 'oversize', 'scatter', 'fold', 'pass'],
} as const;

export type World = keyof typeof worlds;
export type Figure = typeof worlds[World][number];

// 每款有两种主景，一场里都会遇到。夹在中间的闪回从相邻的意象里抽。
// 生成时完成抽签，重看、旋转屏幕和滑动回读都沿用第一次的分镜。
export const scenes = {
    loop:       ['carriage', 'orbit', 'pools', 'relay', 'gates', 'film', 'signal'],
    reflection: ['pools', 'shards', 'rain', 'orbit', 'hall', 'feathers', 'shadow'],
    rewind:     ['film', 'rain', 'carriage', 'relay', 'shards', 'pools', 'rubber'],
    nested:     ['hall', 'gates', 'shards', 'orbit', 'rain', 'pools', 'carriage'],
    crosstalk:  ['signal', 'relay', 'carriage', 'film', 'rubber', 'rain', 'shards'],
    vanish:     ['feathers', 'rubber', 'rain', 'gates', 'pools', 'shards', 'relay'],
    eclipse:    ['pendulum', 'shadow', 'hall', 'pools', 'signal', 'feathers', 'orbit'],
} as const satisfies Record<LostDream, readonly string[]>;
export type Scene = typeof scenes[LostDream][number];
export type Printing = {
    world: World; seed: number; lead: Figure; eclipse: boolean;
    theme: LostDream; route: Scene[];
};


// 每款梦分别轮换底色，回到同一种底色时再轮换首幅构图。只在内存里记最近一轮。
function shuffleBag<T>(choices: readonly T[]) {
    let remaining: T[] = [];
    let previous: T | undefined;
    return (avoid?: T) => {
        if (!remaining.length) remaining = [...choices];
        const available = remaining.filter(item => item !== previous);
        const pool = available.length > 1 ? available.filter(item => item !== avoid) : available;
        const choice = pool[Math.floor(Math.random() * pool.length)];
        remaining.splice(remaining.indexOf(choice), 1);
        previous = choice;
        return choice;
    };
}

const draws = new Map<LostDream, () => Printing>();
let previousWorld: World | undefined;
export function nextPrinting(archetype: LostDream): Printing {
    let draw = draws.get(archetype);
    if (!draw) {
        const pickWorld = shuffleBag(Object.keys(worlds) as World[]);
        const [first,second,...interludes] = scenes[archetype];
        const pickFirst = shuffleBag([first, second]);
        const openings = new Map<World, () => Figure>();
        draw = () => {
            const world = pickWorld(previousWorld);
            previousWorld = world;
            const next = openings.get(world) ?? shuffleBag<Figure>(worlds[world]);
            openings.set(world, next);
            const opening = pickFirst();
            const cut = shuffleBag<Scene>(interludes);
            const route = [opening, opening===first ? second : first, ...interludes.map(()=>cut())];
            return { world, lead: next(), seed: Math.floor(Math.random() * 1000000),
                theme: archetype, route, eclipse: archetype === 'eclipse' };
        };
        draws.set(archetype, draw);
    }
    return draw();
}

/** 只读回放。缺少装帧的旧档用原稿确定一套稳定画面，不消耗新梦的抽签。 */
export function replayPrinting(theme: LostDream, script: DreamScript): Printing {
    const print = script.printing;
    const route = scenes[theme];
    if (print && print.theme === theme && print.eclipse === (theme === 'eclipse')
        && Number.isInteger(print.seed) && print.seed >= 0 && print.seed < 1000000
        && typeof print.world === 'string' && Object.prototype.hasOwnProperty.call(worlds, print.world)
        && worlds[print.world].some(figure => figure === print.lead)
        && Array.isArray(print.route) && print.route.length === route.length
        && route.every(scene => print.route.includes(scene))
        && print.route.slice(0, 2).every(scene => scene === route[0] || scene === route[1])) {
        return print;
    }
    let seed = 0;
    for (const ch of JSON.stringify([theme, script.title, script.fragments])) {
        seed = (seed * 31 + ch.charCodeAt(0)) % 1000000;
    }
    const palette = Object.keys(worlds) as World[];
    const world = palette[seed % palette.length];
    const deck = worlds[world];
    return { theme, seed, world, lead: deck[Math.floor(seed / palette.length) % deck.length],
        route: [...route], eclipse: theme === 'eclipse' };
}

export interface SceneCue {
    scene: Scene;
    start: number;
    end: number;
    memory: string;
    turn: number;
    closing: boolean;
}

// 由点读推进，不占用碎片，不需要用户等演出结束。始终只借本幕开始前已经显示的字。
export function planScenes(fragments: DreamFragment[], {route,seed,theme}: Printing): SceneCue[] {
    const n = fragments.length;
    if (!n) return [];
    const count = Math.min(n, n <= 9 ? 3 : n < 26 ? 5 : 7);
    const middle = Math.floor(count/2);
    const cuts = route.slice(2);
    const past: string[] = [];
    let cursor = 0;
    return Array.from({length:count}, (_,turn) => {
        const start = Math.floor(turn*n/count);
        const end = Math.floor((turn+1)*n/count);
        const closing = turn === count-1;
        const scene = turn === 0 ? route[0] : turn === middle ? route[1] :
            closing && ['loop','reflection','rewind'].includes(theme) ? route[0] : cuts.shift()!;
        while (cursor < start) {
            const f = fragments[cursor++];
            if (f.kind === 'silence') continue;
            const lastLine = f.lines?.[f.lines.length-1];
            const line = (f.kind === 'image' ? f.caption || f.text : lastLine || f.text)?.trim();
            if (line) past.push(Array.from(line).slice(0,9).join(''));
        }
        const index = closing && (theme==='loop' || theme==='rewind') ? 0 :
            Math.max(0,past.length - 1 - (seed+turn)%3);
        return {scene,start,end,turn,closing,memory:past[index] || ''};
    });
}

const gestures = {
    loop: ['circle','slide'], reflection: ['flip','surface'], rewind: ['return','lift'],
    nested: ['zoom','open'], crosstalk: ['tune','slide'], vanish: ['breathe','open'],
    eclipse: ['surface','circle'],
} as const;

export function typeset(fragments: DreamFragment[], {world, seed, lead, theme}: Printing) {
    // 每次重排只用本次种子。只从前文借字，逐片追加、组件重绘或旋转屏幕都不影响已读内容。
    const deck: Figure[] = [];
    const traces: string[] = [];
    let previous: Figure | undefined;
    let lastFigure = -10;
    return fragments.map((frag, index) => {
        const random = (j: number) => {
            const s = Math.sin(seed * 11.71 + index * 41.7 + j) * 7321.19;
            return s - Math.floor(s);
        };
        const text = (frag.kind === 'image' ? frag.caption || frag.text : frag.text) || '';
        const short = text && !text.includes('\n') && Array.from(text).length <= 6;
        const distance = index - lastFigure;
        const interval = 3 + Math.floor(random(5) * 4);
        let figure: Figure | undefined;
        if (short && distance >= 2 && (frag.kind === 'word' ||
                ((frag.kind === 'line' || frag.kind === 'image') && distance >= interval))) {
            if (!deck.length) deck.push(...worlds[world]);
            const pool = deck.filter(item => item !== previous);
            figure = previous ? pool[Math.floor(random(8) * pool.length)] : lead;
            deck.splice(deck.indexOf(figure), 1);
            previous = figure;
            lastFigure = index;
        }
        const trace = traces[Math.floor(random(6) * traces.length)] ?? '';
        if (text && text.length <= 20 && frag.kind !== 'silence') {
            traces.push(text);
            if (traces.length > 4) traces.shift();
        }
        return {
            frag, text, trace, figure, seed:seed + index * 7,
            entrance: figure || frag.kind==='word' || random(11)>.58
                ? gestures[theme][random(12)>.5 ? 0 : 1] : undefined,
            align:frag.align || (['left','center','right'] as const)[Math.floor(random(1)*3)],
            tilt:(random(2)-.5) * (world === 'paper' ? 18 : 9),
            gap:Math.round((12 + random(3)*38) * (frag.pace === 3 ? 1.6 : 1)),
            form:Math.floor(random(4)*6),
            drift:(random(7)-.5)*12,
            stretch:.85+random(9)*.27,
        };
    });
}
