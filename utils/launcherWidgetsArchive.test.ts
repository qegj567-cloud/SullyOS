/**
 * 桌面组件「档案」一组：记忆便利贴、哔哔新动态、学习进度、冒险进度、攻略进度、API 用量。
 * - 读法（fake-indexeddb 上真跑）：只读要显示的那一点，缺摘要的旧数据能补上，结果与「整表读再挑」一致。
 * - 纯函数：挑选、截句、按天汇总的边界。
 * - 组件：每个尺寸的静态预览同步出内容；喂毒药串时私人数据不进属性。
 */
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { GameSession, GuidebookSession, StudyCourse } from '../types';
import type { MemoryNode } from './memoryPalace/types';
import { API_USAGE_DAILY_ID, DB, apiUsageByDay, courseWidgetDigest, firstSentence, gameWidgetDigest, openDB } from './db';
import { FRIEND_FEED_KEY, mutateFriendFeed, type FriendPost } from './friendFeed';
import { getLocalDateKey } from './localDate';
import {
    readApiUsageDay,
    readFriendFeedDigest,
    readLatestCourseDigest,
    readLatestGameDigest,
    readLatestGuidebookSession,
    readMemoryNote,
} from './launcherWidgetReads/archive';
import {
    friendFeedPostsForSize,
    guidebookProgressView,
    isFriendFeedWidgetDigest,
    memoryHourSeed,
    seededOffset,
    studyProgressView,
    trpgProgressView,
} from './launcherWidgetData/archive';

// ─── 数据库小工具 ───────────────────────────────────────

async function rawPut(storeName: string, value: unknown) {
    const db = await openDB();
    await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(storeName, 'readwrite');
        tx.objectStore(storeName).put(value);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
    });
}
async function rawGet(storeName: string, key: IDBValidKey): Promise<any> {
    const db = await openDB();
    return new Promise((resolve, reject) => {
        const request = db.transaction(storeName).objectStore(storeName).get(key);
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
    });
}
async function rawClear(storeName: string) {
    const db = await openDB();
    await new Promise<void>(resolve => {
        const tx = db.transaction(storeName, 'readwrite');
        tx.objectStore(storeName).clear();
        tx.oncomplete = () => resolve();
    });
}
/** 等 DB.saveCourse / saveGame 这种「发完 put 就返回」的写入真正落库。 */
const settle = () => openDB().then(db => new Promise<void>(resolve => { db.transaction('courses').oncomplete = () => resolve(); }));

const course = (id: string, over: Partial<StudyCourse> = {}): StudyCourse => ({
    id, title: `课程${id}`, rawText: '整本教材'.repeat(1000), createdAt: 1,
    chapters: [{ id: 'a', title: '第一章', summary: '', difficulty: 'easy', isCompleted: true }, { id: 'b', title: '第二章', summary: '', difficulty: 'easy', isCompleted: false }],
    currentChapterIndex: 1, coverStyle: '', totalProgress: 50, ...over,
});
const game = (id: string, lastPlayedAt: number, gm = '雾气漫过码头。你听见了脚步声！'): GameSession => ({
    id, title: `冒险${id}`, theme: 'horror', worldSetting: '', playerCharIds: [], createdAt: 1, lastPlayedAt,
    status: { location: '码头', health: 80, sanity: 60, gold: 12, inventory: [] },
    logs: [{ id: 'l1', role: 'gm', content: gm, timestamp: 1 }, { id: 'l2', role: 'player', content: '我回头看', timestamp: 2 }],
});
const node = (id: string, charId: string, over: Partial<MemoryNode> = {}): MemoryNode => ({
    id, charId, content: `记忆${id}`, room: 'living_room' as MemoryNode['room'], tags: [], importance: 5, mood: 'calm',
    embedded: false, createdAt: 1, lastAccessedAt: 1, accessCount: 0, pinnedUntil: null, ...over,
});

afterEach(() => { vi.restoreAllMocks(); });

describe('学习进度：覆盖索引只读摘要', () => {
    it('取最近保存的那门课，读出课程名、当前章节和进度', async () => {
        await rawClear('courses');
        const now = vi.spyOn(Date, 'now');
        now.mockReturnValue(1_000); await DB.saveCourse(course('old', { totalProgress: 90 })); await settle();
        now.mockReturnValue(2_000); await DB.saveCourse(course('new', { totalProgress: 33.4 })); await settle();
        now.mockRestore();
        const view = studyProgressView((await readLatestCourseDigest())!);
        expect(view).toEqual({ title: '课程new', chapterTitle: '第二章', progress: 33, chapterNumber: 2, chapterCount: 2 });
    });

    it('升级前的旧课程没有摘要：读的时候补上，按创建时间排', async () => {
        await rawClear('courses');
        await rawPut('courses', course('legacy-a', { createdAt: 50 }));
        await rawPut('courses', course('legacy-b', { createdAt: 80 }));
        expect((await readLatestCourseDigest())?.[1]).toBe('课程legacy-b');
        // 补过之后每条记录都带着摘要，下次不用再补
        expect((await rawGet('courses', 'legacy-a')).widgetDigest).toEqual(courseWidgetDigest(course('legacy-a'), 50));
    });

    it('一门课都没有时返回 null', async () => {
        await rawClear('courses');
        expect(await readLatestCourseDigest()).toBeNull();
    });
});

describe('冒险进度：覆盖索引只读摘要', () => {
    it('取 lastPlayedAt 最新的一局；删掉它就退到下一局', async () => {
        await rawClear('games');
        await DB.saveGame(game('g1', 100));
        await DB.saveGame(game('g2', 300, '灯灭了'));
        await DB.saveGame(game('g3', 200));
        await settle();
        expect(trpgProgressView((await readLatestGameDigest())!)).toMatchObject({ title: '冒险g2', themeLabel: '恐怖', health: 80, sanity: 60, gold: 12, location: '码头', gmLine: '灯灭了' });
        await DB.deleteGame('g2');
        await settle();
        expect((await readLatestGameDigest())?.[1]).toBe('冒险g3');
    });

    it('旧存档没有摘要时补上', async () => {
        await rawClear('games');
        await rawPut('games', game('legacy', 9));
        expect((await readLatestGameDigest())?.[7]).toBe('雾气漫过码头。');
    });
});

describe('攻略进度', () => {
    const session = (id: string, charId: string, lastPlayedAt: number): GuidebookSession => ({
        id, charId, lastPlayedAt, createdAt: 1, initialAffinity: 20, currentAffinity: 55, maxRounds: 8, currentRound: 3,
        mode: 'manual', rounds: [], status: 'playing',
    });
    it('只取这个角色最近的一局', async () => {
        await DB.saveGuidebookSession(session('s1', 'gb-a', 10));
        await DB.saveGuidebookSession(session('s2', 'gb-a', 30));
        await DB.saveGuidebookSession(session('s3', 'gb-b', 99));
        await settle();
        expect((await readLatestGuidebookSession('gb-a'))?.id).toBe('s2');
        expect(await readLatestGuidebookSession('gb-none')).toBeNull();
    });
    it('结束的局显示结局卡标题和最终好感', () => {
        const view = guidebookProgressView({ ...session('s', 'c', 1), status: 'ended', endCard: { title: '心动结局', finalAffinity: 88, charVerdict: '', highlights: [] } });
        expect(view).toMatchObject({ ended: true, endTitle: '心动结局', currentAffinity: 88, initialAffinity: 20 });
    });
});

describe('记忆便利贴', () => {
    const now = 1_800_000_000_000;
    it('有没过期的置顶就显示置顶的；过期的、归档的不算', async () => {
        await rawPut('memory_nodes', node('m1', 'mem-a'));
        await rawPut('memory_nodes', node('m2', 'mem-a', { pinnedUntil: now - 1 }));
        await rawPut('memory_nodes', node('m3', 'mem-a', { pinnedUntil: now + 86_400_000, archived: true }));
        await rawPut('memory_nodes', node('m4', 'mem-a', { pinnedUntil: now + 86_400_000 }));
        expect((await readMemoryNote('mem-a', now))?.id).toBe('m4');
    });

    it('没有置顶时随机挑一条，同一小时内不变，挑到归档的顺延', async () => {
        for (let i = 0; i < 7; i++) await rawPut('memory_nodes', node(`r${i}`, 'mem-b', { archived: i % 2 === 0 }));
        const first = await readMemoryNote('mem-b', now);
        expect(first && !first.archived).toBe(true);
        expect((await readMemoryNote('mem-b', now + 60_000))?.id).toBe(first?.id);
        // 与「整个角色读出来、按同一个种子挑、遇到归档往后找、到底从头找」的结果一致
        const all = ['r0', 'r1', 'r2', 'r3', 'r4', 'r5', 'r6'];
        const offset = seededOffset(memoryHourSeed('mem-b', now), all.length);
        const expected = [...all.slice(offset), ...all.slice(0, offset)].find(id => Number(id.slice(1)) % 2 === 1);
        expect(first?.id).toBe(expected);
    });

    it('全是归档或没有记忆时返回 null', async () => {
        await rawPut('memory_nodes', node('z1', 'mem-c', { archived: true }));
        expect(await readMemoryNote('mem-c', now)).toBeNull();
        expect(await readMemoryNote('mem-none', now)).toBeNull();
    });
});

describe('哔哔新动态：摘要和整份数据存在同一行', () => {
    const post = (id: string, createdAt: number, over: Partial<FriendPost> = {}): FriendPost => ({
        id, authorId: 'npc1', authorName: `作者${id}`, text: `内容${id}`, createdAt, circleId: 'public', audienceIds: [], comments: [], ...over,
    });
    it('写哔哔时顺手写摘要：最新 4 条、本机图、未读回复数', async () => {
        await mutateFriendFeed(state => {
            state.posts.push(post('p1', 1), post('p2', 2, { images: [{ url: 'blobref:img_1', thumbnail: 'blobref:img_1' } as any] }));
            state.posts.push(post('p3', 3), post('p4', 4), post('p5', 5));
            const mine = post('mine', 6, { authorId: 'user', authorName: '我' });
            mine.comments.push({ id: 'cm1', authorId: 'npc1', authorName: '路人', text: '好看', createdAt: 7 });
            state.posts.push(mine);
            state.userInbox = [{ id: 'cm1', postId: 'mine', commentId: 'cm1', createdAt: 7, kind: 'post' }];
        });
        const row = await rawGet('assets', FRIEND_FEED_KEY);
        expect(isFriendFeedWidgetDigest(row.widgetDigest)).toBe(true);
        const digest = await readFriendFeedDigest();
        expect(digest.unread).toBe(1);
        expect(digest.posts.map(p => p.author)).toEqual(['我', '作者p5', '作者p4', '作者p3']);
        await mutateFriendFeed(state => { state.posts = state.posts.filter(p => Number(p.id.slice(1)) <= 2); state.userInbox = []; });
        expect((await readFriendFeedDigest()).posts.map(p => p.image)).toEqual(['blobref:img_1', '']);
    });

    it('恢复、导入这类直接写整行的路径没带摘要：读的时候完整算一次并写回', async () => {
        await DB.saveAsset(FRIEND_FEED_KEY, JSON.stringify({ version: 1, circles: [], posts: [post('x', 10)] }));
        expect((await rawGet('assets', FRIEND_FEED_KEY)).widgetDigest).toBeUndefined();
        expect((await readFriendFeedDigest()).posts.map(p => p.text)).toEqual(['内容x']);
        expect(isFriendFeedWidgetDigest((await rawGet('assets', FRIEND_FEED_KEY)).widgetDigest)).toBe(true);
    });
});

describe('API 用量：按天汇总与调用记录同事务写', () => {
    const today = getLocalDateKey();
    it('次数、失败、Token 与调用记录页同一口径', async () => {
        await DB.clearApiCallLog();
        const t = Date.now();
        await DB.appendApiCallLog({ id: 'a', timestamp: t, ok: true, totalTokens: 100 });
        await DB.appendApiCallLog({ id: 'b', timestamp: t, ok: false, status: 500 });
        await DB.appendApiCallLog({ id: 'c', timestamp: t, ok: false, pending: true });
        await DB.appendApiCallLog({ id: 'd', timestamp: t, ok: false, superseded: true });
        expect(await readApiUsageDay(today)).toEqual({ calls: 3, failures: 1, tokens: 100 });
        await DB.clearApiCallLog();
        expect(await readApiUsageDay(today)).toEqual({ calls: 0, failures: 0, tokens: 0 });
    });

    it('升级前没有汇总：读的时候让记录重写一遍补上', async () => {
        await DB.appendApiCallLog({ id: 'e', timestamp: Date.now(), ok: true });
        const db = await openDB();
        await new Promise<void>(resolve => { const tx = db.transaction('api_call_log', 'readwrite'); tx.objectStore('api_call_log').delete(API_USAGE_DAILY_ID); tx.oncomplete = () => resolve(); });
        expect((await readApiUsageDay(today)).calls).toBe(1);
        expect(await rawGet('api_call_log', API_USAGE_DAILY_ID)).toBeTruthy();
    });
});

describe('老用户升级到 v75', () => {
    it('已有的课程、跑团、攻略、记忆照常可读，新索引补建，组件读法拿到旧数据', async () => {
        const { IDBFactory } = await import('fake-indexeddb');
        const factory = new IDBFactory();
        vi.stubGlobal('indexedDB', factory);
        try {
            await new Promise<void>((resolve, reject) => {
                const request = factory.open('AetherOS_Data', 74);
                request.onupgradeneeded = () => {
                    const db = request.result;
                    db.createObjectStore('courses', { keyPath: 'id' }).put(course('old-course', { createdAt: 5 }));
                    db.createObjectStore('games', { keyPath: 'id' }).put(game('old-game', 7));
                    db.createObjectStore('guidebook', { keyPath: 'id' }).put({ id: 'old-gb', charId: 'u1', lastPlayedAt: 3, status: 'playing' });
                    const nodes = db.createObjectStore('memory_nodes', { keyPath: 'id' });
                    nodes.createIndex('charId', 'charId');
                    nodes.put(node('old-pin', 'u1', { pinnedUntil: 9e15 }));
                    nodes.put(node('old-plain', 'u1'));
                };
                request.onsuccess = () => { request.result.close(); resolve(); };
                request.onerror = () => reject(request.error);
            });
            vi.resetModules();
            const fresh = await import('./launcherWidgetReads/archive');
            const { DB: freshDB, openDB: freshOpen } = await import('./db');
            const db = await freshOpen();
            try {
                expect(db.version).toBe(80);
                const indexes = (store: string) => Array.from(db.transaction(store).objectStore(store).indexNames);
                expect(indexes('courses')).toContain('widgetDigest');
                expect(indexes('games')).toContain('widgetDigest');
                expect(indexes('guidebook')).toContain('charId_lastPlayedAt');
                expect(indexes('memory_nodes')).toEqual(expect.arrayContaining(['charId', 'charId_pinnedUntil']));
                expect((await freshDB.getAllCourses()).map(c => c.id)).toEqual(['old-course']);
                expect((await fresh.readLatestCourseDigest())?.[1]).toBe('课程old-course');
                expect((await fresh.readLatestGameDigest())?.[1]).toBe('冒险old-game');
                expect((await fresh.readLatestGuidebookSession('u1'))?.id).toBe('old-gb');
                expect((await fresh.readMemoryNote('u1', Date.now()))?.id).toBe('old-pin');
            } finally { db.close(); }
        } finally {
            vi.unstubAllGlobals();
            vi.resetModules();
        }
    });
});

describe('热路径守卫：摘要齐全时不读记录本身', () => {
    it('课程、跑团只走索引键；哔哔不解析整份、不读角色；API 用量不读整份记录', async () => {
        await rawClear('courses');
        await DB.saveCourse(course('c'));
        await DB.saveGame(game('g', 1));
        await settle();
        await mutateFriendFeed(() => {});
        await DB.appendApiCallLog({ id: 'z', timestamp: Date.now(), ok: true });
        // 先各读一次，让缺摘要的旧数据（别的用例留下的）补齐
        await Promise.all([readLatestCourseDigest(), readLatestGameDigest(), readFriendFeedDigest(), readApiUsageDay('x')]);

        const getAll = vi.spyOn(IDBObjectStore.prototype, 'getAll');
        const storeCursor = vi.spyOn(IDBObjectStore.prototype, 'openCursor');
        const indexCursor = vi.spyOn(IDBIndex.prototype, 'openCursor');
        const get = vi.spyOn(IDBObjectStore.prototype, 'get');
        const characters = vi.spyOn(DB, 'getAllCharacters');
        await readLatestCourseDigest();
        await readLatestGameDigest();
        await readFriendFeedDigest();
        await readApiUsageDay('x');
        expect(getAll).not.toHaveBeenCalled();
        expect(storeCursor).not.toHaveBeenCalled();
        expect(indexCursor).not.toHaveBeenCalled();
        expect(characters).not.toHaveBeenCalled();
        expect(get.mock.calls.map(call => call[0])).toEqual([FRIEND_FEED_KEY, API_USAGE_DAILY_ID]);
    });
});

describe('纯函数', () => {
    it('小时种子：同一小时相同，换小时、换角色通常不同', () => {
        const hour = 1_800_000_000_000 - (1_800_000_000_000 % 3_600_000);
        expect(memoryHourSeed('c1', hour)).toBe(memoryHourSeed('c1', hour + 3_599_999));
        expect(memoryHourSeed('c1', hour)).not.toBe(memoryHourSeed('c1', hour + 3_600_000));
        expect(seededOffset(12345, 0)).toBe(0);
    });
    it('GM 台词只截第一句，太长截断', () => {
        expect(firstSentence('**门开了。**风灌了进来')).toBe('门开了。');
        expect(firstSentence('\n真的吗？！是的')).toBe('真的吗？！');
        expect(firstSentence('一'.repeat(80), 10)).toBe(`${'一'.repeat(10)}…`);
    });
    it('摘要里的数字取不出来时记 0，章节序号不越界（否则整条记录进不了索引）', () => {
        expect(courseWidgetDigest(course('x', { totalProgress: NaN, currentChapterIndex: 9, chapters: [] }), NaN)).toEqual([0, '课程x', '', 0, 0, 0]);
        expect(gameWidgetDigest({ ...game('x', NaN), status: undefined as any, logs: [] })).toEqual([0, '冒险x', 'horror', 0, 0, 0, '', '']);
    });
    it('按设备本地日期分天', () => {
        const day = new Date(2026, 0, 2, 23, 59).getTime();
        const days = apiUsageByDay([{ timestamp: day, ok: true }, { timestamp: day + 2 * 60_000, ok: false }, null]);
        expect(days).toEqual({ '2026-01-02': { calls: 1, failures: 0, tokens: 0 }, '2026-01-03': { calls: 1, failures: 1, tokens: 0 } });
    });
    it('达到输出上限没写出正文的记录算失败，即使合并时 ok 被另一笔写回 true', () => {
        const day = new Date(2026, 0, 2, 12).getTime();
        expect(apiUsageByDay([{ timestamp: day, ok: true, outputLimit: true }])['2026-01-02'].failures).toBe(1);
    });
    it('哔哔条数随尺寸', () => {
        expect([friendFeedPostsForSize(2, 2), friendFeedPostsForSize(4, 2), friendFeedPostsForSize(4, 4)]).toEqual([1, 2, 4]);
    });
});

// ─── 组件 ───────────────────────────────────────────────

const POISON = vi.hoisted(() => ({
    text: '毒药文字POISON',
    unread: 4321,
    numberA: 6543,
    numberB: 5432,
    numberC: 9876,
    progress: 87,
}));
const FORBIDDEN_IN_ATTRIBUTES = ['POISON', String(POISON.unread), String(POISON.numberA), String(POISON.numberB), String(POISON.numberC), String(POISON.progress)];
const mode = vi.hoisted(() => ({ poison: false }));

vi.mock('../context/OSContext', () => ({
    isPaperWallpaper: () => false,
    useOS: () => ({
        theme: {}, characters: [{ id: 'c1', name: '小明', avatar: '', description: '', memoryPalaceEnabled: true }], activeCharacterId: null,
        unreadMessages: {}, lastMsgTimestamp: 0, isDataLoaded: true, virtualTime: { hours: 9, minutes: 0, day: 'Mon' },
        userProfile: { name: '小明' }, openApp: () => {}, setActiveCharacterId: () => {},
    }),
}));

vi.mock('../components/launcher/widgetData/archive', async importOriginal => {
    const actual = await importOriginal<typeof import('../components/launcher/widgetData/archive')>();
    const text = POISON.text;
    return {
        ...actual,
        useMemoryNote: (char: any, preview: boolean) => mode.poison
            ? { status: 'ready', note: { content: text, pinned: true, createdAt: 1, pinnedDaysLeft: POISON.numberC } }
            : actual.useMemoryNote(char, preview),
        useFriendFeedDigest: (preview: boolean) => mode.poison
            ? { v: 1, unread: POISON.unread, posts: Array.from({ length: 4 }, () => ({ author: text, text, image: 'blobref:POISONIMG', createdAt: Date.now() })) }
            : actual.useFriendFeedDigest(preview),
        useStudyProgress: (preview: boolean) => mode.poison
            ? { title: text, chapterTitle: text, progress: POISON.progress, chapterNumber: POISON.numberA, chapterCount: POISON.numberB }
            : actual.useStudyProgress(preview),
        useTrpgProgress: (preview: boolean) => mode.poison
            ? { title: text, themeLabel: '恐怖', health: POISON.numberA, sanity: POISON.numberB, gold: POISON.numberC, location: text, gmLine: text }
            : actual.useTrpgProgress(preview),
        useGuidebookProgress: (charId: string | undefined, preview: boolean) => mode.poison
            ? { initialAffinity: POISON.numberA, currentAffinity: POISON.numberB, round: POISON.numberC, maxRounds: POISON.unread, endTitle: '', ended: false }
            : actual.useGuidebookProgress(charId, preview),
        useApiUsageToday: (preview: boolean) => mode.poison
            ? { calls: POISON.numberA, failures: POISON.numberB, tokens: POISON.numberC }
            : actual.useApiUsageToday(preview),
    };
});

const WIDGETS = [
    ['memoryNote', '../components/launcher/widgets/MemoryNoteWidget', ['2x2', '4x2'], '便利店门口'],
    ['friendFeedLatest', '../components/launcher/widgets/FriendFeedLatestWidget', ['2x2', '4x2', '4x4'], '橘子汽水'],
    ['studyProgress', '../components/launcher/widgets/StudyProgressWidget', ['2x1', '2x2'], '认知心理学导论'],
    ['trpgProgress', '../components/launcher/widgets/TrpgProgressWidget', ['2x2', '4x2'], '雾港的失踪案'],
    ['guidebookProgress', '../components/launcher/widgets/GuidebookProgressWidget', ['2x2'], '64'],
    ['apiUsage', '../components/launcher/widgets/ApiUsageWidget', ['2x2'], '128'],
] as const;

const render = async (kind: string, path: string, size: string, staticPreview: boolean) => {
    const Widget = (await import(path)).default as React.FC<Record<string, unknown>>;
    const [w, h] = size.split('x').map(Number);
    return renderToStaticMarkup(React.createElement(Widget, { id: `widget:${kind}#a1b2c`, size: { w, h }, config: {}, editing: false, staticPreview }));
};
/** 标记里每个标签的每个属性值。App 小图标的 SVG 路径是写死的图形数据，满是数字，不算。 */
const ICON_GEOMETRY = new Set(['d', 'viewBox', 'points', 'cx', 'cy', 'r', 'x', 'y', 'x1', 'x2', 'y1', 'y2', 'width', 'height', 'rx', 'ry', 'transform', 'stroke-width', 'strokeWidth']);
const attributesOf = (markup: string) => [...markup.matchAll(/<[^>]+>/g)].flatMap(([tag]) => [...tag.matchAll(/\s([^\s=]+)="([^"]*)"/g)]
    .filter(([, name]) => !(tag.startsWith('<svg') || tag.startsWith('<path') || tag.startsWith('<circle') || tag.startsWith('<rect') || tag.startsWith('<line') || tag.startsWith('<polyline') || tag.startsWith('<polygon') || tag.startsWith('<ellipse') || tag.startsWith('<g')) || !ICON_GEOMETRY.has(name))
    .map(([, name, value]) => `${name}="${value}"`));
const textOf = (markup: string) => markup.replace(/<[^>]+>/g, ' ');

describe('静态预览：每个尺寸同步排出示例内容', () => {
    it.each(WIDGETS)('%s', async (kind, path, sizes, expected) => {
        mode.poison = false;
        for (const size of sizes) {
            const html = await render(kind, path, size, true);
            expect(html, `${kind} ${size}`).toContain(expected);
            expect(html).toContain(`data-widget-kind="${kind}"`);
            expect(html).toMatch(/^<button[^>]*class="sully-widget-card/);
        }
    });
});

describe('私人数据只在文本节点里', () => {
    it.each(WIDGETS)('%s', async (kind, path, sizes) => {
        mode.poison = true;
        try {
            for (const size of sizes) {
                const html = await render(kind, path, size, false);
                expect(textOf(html), `${kind} ${size}`).toMatch(kind === 'guidebookProgress' || kind === 'apiUsage' ? String(POISON.numberA) : 'POISON');
                for (const attribute of attributesOf(html)) {
                    for (const forbidden of FORBIDDEN_IN_ATTRIBUTES) expect(attribute, `${kind} ${size}`).not.toContain(forbidden);
                }
            }
        } finally { mode.poison = false; }
    });
});
