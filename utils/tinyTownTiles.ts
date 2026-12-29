/**
 * City Tile Generator — 精致都市版 v2
 *
 * 用 Canvas API 在运行时生成现代城市风格像素地砖
 * v2: 升级到 32x32 像素，加入抖动渐变、亚像素细节、反光效果
 * 更精致的建筑轮廓、窗户排列和霓虹灯光效
 */

import { SimSeason } from '../types';

const TILE_SIZE = 32;

function createTileCanvas(): [HTMLCanvasElement, CanvasRenderingContext2D] {
    const c = document.createElement('canvas');
    c.width = TILE_SIZE; c.height = TILE_SIZE;
    const ctx = c.getContext('2d')!;
    ctx.imageSmoothingEnabled = false;
    return [c, ctx];
}

function px(ctx: CanvasRenderingContext2D, x: number, y: number, color: string) {
    ctx.fillStyle = color; ctx.fillRect(x, y, 1, 1);
}

function fill(ctx: CanvasRenderingContext2D, color: string) {
    ctx.fillStyle = color; ctx.fillRect(0, 0, TILE_SIZE, TILE_SIZE);
}

function rect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, color: string) {
    ctx.fillStyle = color; ctx.fillRect(x, y, w, h);
}

/** 有序抖动 (ordered dithering) 2x2 Bayer 矩阵 */
function dither(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, c1: string, c2: string, threshold = 0.5) {
    const bayer = [[0.00, 0.50], [0.75, 0.25]];
    for (let py = y; py < y + h; py++) {
        for (let px2 = x; px2 < x + w; px2++) {
            const v = bayer[py % 2][px2 % 2];
            ctx.fillStyle = v < threshold ? c1 : c2;
            ctx.fillRect(px2, py, 1, 1);
        }
    }
}

/** 高光条纹 */
function highlight(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, alpha = 0.15) {
    ctx.globalAlpha = alpha;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(x, y, w, h);
    ctx.globalAlpha = 1;
}

/** 阴影条纹 */
function shadow(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, alpha = 0.2) {
    ctx.globalAlpha = alpha;
    ctx.fillStyle = '#000000';
    ctx.fillRect(x, y, w, h);
    ctx.globalAlpha = 1;
}

// ── 调色板 ──────────────────────────────────────────────────────

const PAL = {
    // 地面
    asphalt: '#2a2a3a', asphaltMid: '#323242', asphaltLight: '#3a3a4a', asphaltDark: '#1e1e2e',
    sidewalk: '#4a4a5a', sidewalkLight: '#5a5a6a', sidewalkMid: '#525262',
    // 建筑基础
    concrete: '#555568', concreteDark: '#3d3d50', concreteMid: '#4c4c60',
    glass: '#2d4570', glassBright: '#4a70a8', glassDark: '#1e3058',
    steel: '#5a5a6a', steelDark: '#404050', steelLight: '#7a7a8a', steelMid: '#4d4d5d',
    // 霓虹色（更柔和、更丰富的层次）
    neonPink: '#ff4488', neonPinkGlow: '#ff88aa', neonBlue: '#44aaff',
    neonGreen: '#44ff88',
    neonPurple: '#aa44ff',
    neonOrange: '#ff8844',
    // 窗户（更丰富的灯光色调）
    windowWarm: '#ffe8a0', windowCool: '#a0c8ff', windowDark: '#202030', windowGlow: '#fff4d0',
    // 门
    doorGlass: '#3a6090', doorFrame: '#383848',
    // 通用
    outline: '#1a1a2a',
};

// ── 地面 ─────────────────────────────────────────────────────

function drawAsphalt(ctx: CanvasRenderingContext2D) {
    fill(ctx, PAL.asphalt);
    // 精致碎石纹理 - 多层次
    dither(ctx, 0, 0, 16, 16, PAL.asphalt, PAL.asphaltMid, 0.6);
    dither(ctx, 16, 16, 16, 16, PAL.asphalt, PAL.asphaltMid, 0.6);
    // 散落细节点
    const spots = [[3,5],[8,2],[14,9],[22,4],[27,13],[6,20],[18,24],[25,28],[10,30],[4,14],[20,7],[30,19]];
    spots.forEach(([x, y]) => px(ctx, x, y, PAL.asphaltLight));
    const darkSpots = [[1,8],[12,3],[19,15],[26,22],[7,27],[15,19],[28,6],[5,25]];
    darkSpots.forEach(([x, y]) => px(ctx, x, y, PAL.asphaltDark));
    // 微裂纹
    rect(ctx, 10, 14, 4, 1, PAL.asphaltDark);
    px(ctx, 14, 15, PAL.asphaltDark);
}

function drawAsphaltAlt(ctx: CanvasRenderingContext2D) {
    fill(ctx, PAL.asphaltMid);
    dither(ctx, 0, 0, 32, 32, PAL.asphaltMid, PAL.asphaltLight, 0.65);
    // 排水口盖
    rect(ctx, 12, 12, 8, 8, PAL.asphaltDark);
    rect(ctx, 13, 13, 6, 6, PAL.steelDark);
    for (let i = 0; i < 4; i++) rect(ctx, 14, 14 + i * 1.5, 4, 1, PAL.asphaltDark);
    highlight(ctx, 13, 13, 6, 1, 0.1);
}

function drawSidewalk(ctx: CanvasRenderingContext2D) {
    fill(ctx, PAL.sidewalk);
    // 砖块纹理 — 精致交错排列
    for (let y = 0; y < 32; y += 4) {
        const offset = (y / 4) % 2 === 0 ? 0 : 4;
        for (let x = -4; x < 36; x += 8) {
            rect(ctx, x + offset, y, 7, 3, PAL.sidewalkLight);
            shadow(ctx, x + offset, y + 3, 7, 1, 0.1);
            highlight(ctx, x + offset, y, 7, 1, 0.08);
        }
    }
    // 灰尘污渍
    px(ctx, 5, 7, PAL.sidewalkMid); px(ctx, 20, 23, PAL.sidewalkMid);
}

// ── 建筑 ─────────────────────────────────────────────────────

function drawApartment(ctx: CanvasRenderingContext2D, accentColor = PAL.neonBlue) {
    fill(ctx, PAL.asphalt);
    // 建筑主体 — 分层渐变
    rect(ctx, 3, 3, 26, 27, PAL.concrete);
    dither(ctx, 3, 3, 26, 27, PAL.concrete, PAL.concreteMid, 0.6);
    // 底部阴影
    rect(ctx, 3, 28, 26, 2, PAL.concreteDark);
    shadow(ctx, 3, 26, 26, 2, 0.15);
    // 窗户网格 — 精致排列
    for (let y = 5; y < 26; y += 4) {
        for (let x = 5; x < 27; x += 5) {
            const lit = ((x * 7 + y * 13) % 10) > 3;
            const wc = lit ? (((x + y) % 3 === 0) ? PAL.windowCool : PAL.windowWarm) : PAL.windowDark;
            rect(ctx, x, y, 3, 2, wc);
            if (lit) {
                // 窗框
                rect(ctx, x, y, 3, 1, PAL.windowGlow);
                shadow(ctx, x, y + 2, 3, 1, 0.15);
            }
            // 窗框描边
            ctx.globalAlpha = 0.2;
            ctx.strokeStyle = PAL.outline;
            ctx.strokeRect(x - 0.5, y - 0.5, 4, 3);
            ctx.globalAlpha = 1;
        }
    }
    // 入口门厅
    rect(ctx, 12, 24, 8, 6, PAL.doorGlass);
    rect(ctx, 11, 24, 1, 6, PAL.doorFrame);
    rect(ctx, 20, 24, 1, 6, PAL.doorFrame);
    highlight(ctx, 13, 24, 3, 6, 0.12);
    // 霓虹顶线 — 双层发光
    rect(ctx, 3, 3, 26, 2, accentColor);
    ctx.globalAlpha = 0.3;
    ctx.fillStyle = accentColor;
    ctx.fillRect(3, 1, 26, 2);
    ctx.globalAlpha = 1;
    // 建筑边缘高光
    highlight(ctx, 3, 3, 1, 25, 0.08);
}

function drawSkyscraper(ctx: CanvasRenderingContext2D) {
    fill(ctx, PAL.asphalt);
    // 高楼主体 — 玻璃幕墙
    rect(ctx, 6, 1, 20, 29, PAL.glass);
    dither(ctx, 6, 1, 20, 29, PAL.glass, PAL.glassDark, 0.55);
    rect(ctx, 6, 29, 20, 2, PAL.steelDark);
    // 幕墙横条反光
    for (let y = 3; y < 28; y += 3) {
        rect(ctx, 7, y, 18, 1, PAL.glassBright);
        highlight(ctx, 7, y, 10, 1, 0.12);
    }
    // 窗户灯光点 — 随机但固定
    for (let y = 5; y < 27; y += 4) {
        for (let x = 8; x < 24; x += 4) {
            const lit = ((x * 11 + y * 7) % 10) > 4;
            if (lit) {
                px(ctx, x, y, PAL.windowWarm);
                px(ctx, x + 1, y, PAL.windowWarm);
            }
        }
    }
    // 天线 — 更精致
    rect(ctx, 15, 0, 2, 2, PAL.steelLight);
    px(ctx, 15, 0, PAL.neonPink);
    px(ctx, 16, 0, PAL.neonPinkGlow);
    // 楼体右侧阴影
    shadow(ctx, 24, 1, 2, 29, 0.12);
    // 入口
    rect(ctx, 13, 27, 6, 4, PAL.doorGlass);
    highlight(ctx, 14, 27, 2, 4, 0.1);
}

function drawOffice(ctx: CanvasRenderingContext2D) {
    fill(ctx, PAL.asphalt);
    // 写字楼主体
    rect(ctx, 5, 2, 22, 28, PAL.steel);
    dither(ctx, 5, 2, 22, 28, PAL.steel, PAL.steelMid, 0.6);
    rect(ctx, 5, 29, 22, 2, PAL.steelDark);
    // 玻璃窗格 — 整齐的网格
    for (let y = 4; y < 28; y += 3) {
        for (let x = 7; x < 25; x += 3) {
            const lit = ((y + x) % 5 < 3);
            rect(ctx, x, y, 2, 2, lit ? PAL.windowWarm : PAL.glassBright);
            if (lit) highlight(ctx, x, y, 2, 1, 0.1);
        }
    }
    // 大厅
    rect(ctx, 12, 24, 8, 7, PAL.doorGlass);
    highlight(ctx, 13, 24, 3, 7, 0.1);
    rect(ctx, 11, 24, 1, 7, PAL.doorFrame);
    rect(ctx, 20, 24, 1, 7, PAL.doorFrame);
    // 顶部装饰
    rect(ctx, 6, 1, 20, 1, PAL.steelLight);
    highlight(ctx, 6, 1, 20, 1, 0.15);
    // 侧面阴影
    shadow(ctx, 25, 2, 2, 28, 0.1);
}

// ── 地图背景生成 ──────────────────────────────────────────────

function drawTilemap(cols: number, rows: number, season: SimSeason = 'spring'): string {
    const c = document.createElement('canvas');
    c.width = TILE_SIZE * cols; c.height = TILE_SIZE * rows;
    const ctx = c.getContext('2d')!;
    ctx.imageSmoothingEnabled = false;

    let seed = 42;
    const rand = () => { seed = (seed * 1664525 + 1013904223) & 0x7fffffff; return seed / 0x7fffffff; };

    // 城市地面基调
    for (let row = 0; row < rows; row++) {
        for (let col = 0; col < cols; col++) {
            ctx.save();
            ctx.translate(col * TILE_SIZE, row * TILE_SIZE);
            const r = rand();
            if (r < 0.5) drawAsphalt(ctx);
            else if (r < 0.8) drawAsphaltAlt(ctx);
            else drawSidewalk(ctx);
            ctx.restore();
        }
    }

    // 季节色调叠加 — 更微妙
    const overlays: Record<SimSeason, string> = {
        spring: 'rgba(180,140,255,0.06)',
        summer: 'rgba(255,100,50,0.05)',
        fall: 'rgba(255,150,50,0.08)',
        winter: 'rgba(120,160,220,0.10)',
    };
    ctx.fillStyle = overlays[season];
    ctx.fillRect(0, 0, c.width, c.height);

    // 散布霓虹光点 — 更柔和、更多层次
    const neonColors = [PAL.neonPink, PAL.neonBlue, PAL.neonGreen, PAL.neonPurple, PAL.neonOrange];
    for (let i = 0; i < 20; i++) {
        const nx = Math.floor(rand() * c.width);
        const ny = Math.floor(rand() * c.height);
        const nc = neonColors[Math.floor(rand() * neonColors.length)];
        // 外层光晕
        ctx.globalAlpha = 0.06;
        ctx.fillStyle = nc;
        ctx.beginPath(); ctx.arc(nx, ny, 6, 0, Math.PI * 2); ctx.fill();
        // 核心亮点
        ctx.globalAlpha = 0.15;
        ctx.fillRect(nx, ny, 2, 2);
    }
    ctx.globalAlpha = 1;

    // 环境光渐变 — 底部更暗，模拟城市灯光
    const grad = ctx.createLinearGradient(0, 0, 0, c.height);
    grad.addColorStop(0, 'rgba(0,0,0,0)');
    grad.addColorStop(1, 'rgba(0,0,0,0.15)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, c.width, c.height);

    return c.toDataURL('image/png');
}

// ── 导出接口 ─────────────────────────────────────────────────

export interface TileSet {
    houseRed: string;
    houseBlue: string;
    houseLarge: string;
    castle: string;
    /** 完整城市地图背景 */
    mapBackground: string;
}

const _cache: Record<string, TileSet> = {};

export function getTileSet(season: SimSeason = 'spring'): TileSet {
    if (_cache[season]) return _cache[season];

    const gen = (draw: (ctx: CanvasRenderingContext2D) => void): string => {
        const [c, ctx] = createTileCanvas();
        draw(ctx);
        return c.toDataURL('image/png');
    };

    const generated: TileSet = {
        houseRed:    gen(ctx => drawApartment(ctx, PAL.neonPink)),
        houseBlue:   gen(ctx => drawApartment(ctx, PAL.neonBlue)),
        houseLarge:  gen(drawSkyscraper),
        castle:      gen(drawOffice),
        mapBackground: drawTilemap(20, 19, season),
    };

    _cache[season] = generated;

    return _cache[season];
}

export function houseForFamily(emoji: string): keyof TileSet {
    switch (emoji) {
        case '🏢': return 'houseRed';
        case '🏙️': return 'houseLarge';
        case '🏬': return 'houseBlue';
        case '🏨': return 'castle';
        case '🌃': return 'houseLarge';
        case '🌆': return 'houseRed';
        default: return 'houseLarge';
    }
}
