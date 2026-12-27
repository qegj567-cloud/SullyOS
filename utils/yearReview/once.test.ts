import { expect, it } from 'vitest';
import { pickOnce } from './once';

const at = (m: number, y = 2026) => new Date(y, m - 1, 10).getTime();
const chars = [{ id: 'c1', name: 'Sully' }];

it('今年正好一次的才算，早的在前；去年的不影响今年', () => {
    expect(pickOnce([
        { key: 'song', items: [{ at: at(8), title: ' 夏天 ', charId: 'c1' }, { at: at(8, 2025) }] },
        { key: 'game', items: [{ at: at(4), title: '雾港', charId: '删掉了' }] },
        { key: 'novel', items: [{ at: at(1) }, { at: at(2) }] },
        { key: 'course', items: [{ at: undefined }] },
    ], chars, 2026)).toEqual([
        { key: 'game', at: at(4), title: '雾港', who: '' },
        { key: 'song', at: at(8), title: '夏天', who: 'Sully' },
    ]);
});

it('最多三件，节日活动只在不够时补', () => {
    const items = (m: number) => [{ at: at(m) }];
    const keys = (found: Parameters<typeof pickOnce>[0]) => pickOnce(found, chars, 2026).map(o => o.key);
    const moment = { key: 'valentine' as const, items: items(2) };
    expect(keys([moment, { key: 'game', items: items(5) }])).toEqual(['valentine', 'game']);
    expect(keys([moment, { key: 'game', items: items(5) }, { key: 'novel', items: items(6) }, { key: 'song', items: items(7) }, { key: 'course', items: items(8) }])).toEqual(['game', 'novel', 'song']);
});
