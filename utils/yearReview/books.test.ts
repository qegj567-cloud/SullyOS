import { describe, expect, it } from 'vitest';
import { bookComparisonText, pickBookComparison, YEAR_REVIEW_BOOKS } from './books';

it('书目表每本都有字数，按字数从少到多排', () => {
    expect(YEAR_REVIEW_BOOKS.length).toBeGreaterThanOrEqual(8);
    for (const book of YEAR_REVIEW_BOOKS) {
        expect(book.title).toBeTruthy();
        expect(book.chars).toBeGreaterThan(0);
    }
    const sizes = YEAR_REVIEW_BOOKS.map(b => b.chars);
    expect(sizes).toEqual([...sizes].sort((a, b) => a - b));
    // 相邻两本不超过十倍，任何字数都能挑到一本落在 1 到 10 倍的
    sizes.slice(1).forEach((size, i) => expect(size / sizes[i]).toBeLessThanOrEqual(10));
});

describe('pickBookComparison', () => {
    it('连最短的一本都不到返回 null', () => {
        expect(pickBookComparison(YEAR_REVIEW_BOOKS[0].chars - 1)).toBeNull();
        expect(pickBookComparison(0)).toBeNull();
    });

    it('只在倍数落在 1 到 10 的书里随机挑，随机源决定挑哪本', () => {
        const chars = 690_000; // 符合的：呐喊 7.0、活着 5.2、围城 2.7、白鹿原 1.4
        const first = pickBookComparison(chars, () => 0);
        const last = pickBookComparison(chars, () => 0.999);
        expect(first).toEqual({ title: '呐喊', times: 7 });
        expect(pickBookComparison(chars, () => 0.3)).toEqual({ title: '活着', times: 5 });
        expect(last).toEqual({ title: '白鹿原', times: 1 });
        for (let r = 0; r < 1; r += 0.1) {
            const pick = pickBookComparison(chars, () => r)!;
            expect(pick.times).toBeGreaterThanOrEqual(1);
            expect(pick.times).toBeLessThanOrEqual(10);
        }
    });

    it('比最长那本的十倍还多时用最长那本，倍数照实写', () => {
        expect(pickBookComparison(20_000_000, () => 0)).toEqual({ title: '红楼梦', times: 19 });
    });
});

it('倍数为 1 写「一本」', () => {
    expect(bookComparisonText({ title: '活着', times: 1 })).toBe('相当于一本《活着》');
    expect(bookComparisonText({ title: '活着', times: 5 })).toBe('相当于 5 本《活着》');
});
