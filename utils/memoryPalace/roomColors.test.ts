import { expect, it } from 'vitest';
import { contrastRatio } from '../accentTokens';
import { ROOM_COLORS, ROOM_LABELS, ROOM_TEXT_COLORS, type MemoryRoom } from './types';

/** 把 color 按 alpha 叠在 base 上 */
const over = (color: string, alpha: number, base: string) => '#' + [1, 3, 5].map(i => {
    const at = (hex: string) => parseInt(hex.slice(i, i + 2), 16);
    return Math.round(at(color) * alpha + at(base) * (1 - alpha)).toString(16).padStart(2, '0');
}).join('');

// 记忆详情页的卡片自带一层房间色（08），标签底再叠一层（22），是四处标签里最深的底；PAGE 取自页面实拍，是背景里最深的一处
const PAGE = '#edeffb';

it.each(Object.keys(ROOM_LABELS) as MemoryRoom[])('%s 的标签小字在淡染的标签底上看得清', room => {
    const color = ROOM_COLORS[room];
    const chip = over(color, 0x22 / 255, over(color, 0x08 / 255, PAGE));
    expect(contrastRatio(ROOM_TEXT_COLORS[room], chip)).toBeGreaterThanOrEqual(4.5);
});
