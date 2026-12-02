// @vitest-environment jsdom
/**
 * 生活类桌面组件：纯计算、相册按小时只读一张的读法、每个尺寸的静态预览、私人数据只在文本节点里。
 */
import 'fake-indexeddb/auto';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import type { BankTransaction, DiaryEntry, GalleryImage, RoomNote, SavingsGoal, Task } from '../types';
import {
    PREVIEW_GALLERY_REVIEW,
    dayExpense,
    goalRatio,
    hourlyPickIndex,
    latestDiary,
    latestRoomNote,
    pendingTasks,
    pickGoals,
    pickHotNewsRows,
    roomDayKey,
    taskDateText,
    updatedAgoText,
} from './launcherWidgetData/life';

const state = vi.hoisted(() => ({ db: null as IDBDatabase | null }));

vi.mock('./db', async importOriginal => ({
    ...(await importOriginal<typeof import('./db')>()),
    openDB: async () => state.db,
}));

vi.mock('../context/OSContext', () => ({
    isPaperWallpaper: () => false,
    useOS: () => ({
        theme: {}, characters: [{ id: 'c1', name: '小明', avatar: '', description: '' }], activeCharacterId: null,
        unreadMessages: {}, lastMsgTimestamp: 0, isDataLoaded: true, virtualTime: { hours: 9, minutes: 0, day: 'Mon' },
        userProfile: { name: '小明' }, openApp: () => {}, setActiveCharacterId: () => {},
    }),
}));

// ---- 纯计算 ----

const tx = (amount: number, dateStr: string, type?: 'income' | 'expense'): BankTransaction =>
    ({ id: `${dateStr}-${amount}-${type}`, amount, dateStr, timestamp: 0, note: '', category: '', ...(type ? { type } : {}) });

describe('dayExpense', () => {
    it('只算这一天的支出，没有 type 的旧流水算支出，收入不算', () => {
        const list = [tx(10.1, '2026-12-01'), tx(5.2, '2026-12-01', 'expense'), tx(100, '2026-12-01', 'income'), tx(50, '2026-11-30')];
        expect(dayExpense(list, '2026-12-01')).toBe(15.3);
        expect(dayExpense([], '2026-12-01')).toBe(0);
    });
});

describe('存钱目标', () => {
    const goal = (id: string, isCompleted: boolean): SavingsGoal => ({ id, name: id, icon: '', currentAmount: 1, targetAmount: 2, isCompleted });
    it('没攒完的排前面，其余保持原顺序，只取 count 个', () => {
        const picked = pickGoals([goal('a', true), goal('b', false), goal('c', false), goal('d', true)], 3);
        expect(picked.map(g => g.id)).toEqual(['b', 'c', 'a']);
    });
    it('进度夹在 0~1，目标不合法按 0', () => {
        expect(goalRatio(50, 200)).toBe(0.25);
        expect(goalRatio(300, 200)).toBe(1);
        expect(goalRatio(10, 0)).toBe(0);
    });
});

describe('latestDiary', () => {
    const diary = (id: string, date: string, timestamp: number, text: string, replied = false): DiaryEntry => ({
        id, charId: 'c1', date, timestamp, isArchived: false,
        userPage: { text, paperStyle: 'grid', stickers: [] },
        ...(replied ? { charPage: { text: '回信', paperStyle: 'grid', stickers: [] } } : {}),
    });
    it('按日期取最新，同一天取后写的；正文只留第一段', () => {
        const result = latestDiary([
            diary('a', '2026-11-30', 9, '旧的'),
            diary('b', '2026-12-01', 1, '早上写的'),
            diary('c', '2026-12-01', 2, '\n\n  第一段  \n第二段', true),
        ]);
        expect(result).toEqual({ date: '2026-12-01', opening: '第一段', replied: true });
    });
    it('一篇都没有返回 null', () => {
        expect(latestDiary([])).toBeNull();
    });
});

describe('pendingTasks', () => {
    const task = (id: string, deadline: string | undefined, createdAt: number, isCompleted = false): Task =>
        ({ id, title: id, supervisorId: '', tone: 'gentle', deadline, isCompleted, createdAt });
    it('只要没完成的；有日期的按日期在前，没日期（含写错的）按创建新的在前排后面；早于今天的标过期', () => {
        const rows = pendingTasks([
            {...task('contract', undefined, 1),supervisorId:'c1'},
            task('noDateOld', undefined, 1),
            task('later', '2026-12-05', 1),
            task('done', '2026-11-01', 1, true),
            task('past', '2026-11-20T10:00', 1),
            task('bad', 'abc', 3),
            task('today', '2026-12-01', 1),
        ], '2026-12-01');
        expect(rows.map(row => row.id)).toEqual(['past', 'today', 'later', 'bad', 'noDateOld']);
        expect(rows.map(row => row.overdue)).toEqual([true, false, false, false, false]);
        expect(rows[0].date).toBe('2026-11-20');
        expect(rows[3].date).toBe('');
    });
    it('日期短写：今天、明天，其余 M/D', () => {
        expect(taskDateText('2026-12-01', '2026-12-01')).toBe('今天');
        expect(taskDateText('2026-12-02', '2026-12-01')).toBe('明天');
        expect(taskDateText('2027-01-05', '2026-12-01')).toBe('1/5');
        expect(taskDateText('', '2026-12-01')).toBe('');
    });
});

describe('热点榜', () => {
    it('跳过空标题，取前 count 条，前三条带「热」', () => {
        const rows = pickHotNewsRows([
            { title: ' 一 ', source: '微博' }, { title: '' }, { title: '二' }, { title: '三', source: '知乎' }, { title: '四' }, { title: '五' },
        ], 4);
        expect(rows).toEqual([
            { title: '一', source: '微博', hot: true },
            { title: '二', source: '', hot: true },
            { title: '三', source: '知乎', hot: true },
            { title: '四', source: '', hot: false },
        ]);
    });
    it('多久前更新', () => {
        const now = 10 * 86_400_000;
        expect(updatedAgoText(now - 30_000, now)).toBe('刚刚更新');
        expect(updatedAgoText(now - 5 * 60_000, now)).toBe('5 分钟前更新');
        expect(updatedAgoText(now - 3 * 3_600_000 - 1, now)).toBe('3 小时前更新');
        expect(updatedAgoText(now - 2 * 86_400_000, now)).toBe('2 天前更新');
        expect(updatedAgoText(now + 60_000, now)).toBe('刚刚更新');
    });
});

describe('小屋', () => {
    it('小屋的一天按角色时区、凌晨 6 点分界', () => {
        expect(roomDayKey(null, new Date(2026, 11, 2, 5, 30))).toBe('2026-12-01');
        expect(roomDayKey(null, new Date(2026, 11, 2, 6, 0))).toBe('2026-12-02');
        const tokyo = { customTimezoneEnabled: true, customTimezone: 'Asia/Tokyo' };
        // 东京 12-02 05:00 和 06:30
        expect(roomDayKey(tokyo, new Date(Date.UTC(2026, 11, 1, 20, 0)))).toBe('2026-12-01');
        expect(roomDayKey(tokyo, new Date(Date.UTC(2026, 11, 1, 21, 30)))).toBe('2026-12-02');
    });
    it('最新纸条按时间取，只留展示用的字段', () => {
        const note = (id: string, timestamp: number): RoomNote => ({ id, charId: 'c1', timestamp, content: id, type: 'lyric', relatedMessageId: 1 });
        expect(latestRoomNote([note('a', 1), note('b', 3), note('c', 2)])).toEqual({ content: 'b', type: 'lyric', timestamp: 3 });
        expect(latestRoomNote([])).toBeNull();
    });
});

describe('相册按小时挑图', () => {
    it('同一小时不变，下一小时换下一张，轮完一圈回来；没有照片是 -1', () => {
        const at = new Date(2026, 11, 1, 9, 5);
        const index = hourlyPickIndex(5, at);
        expect(hourlyPickIndex(5, new Date(2026, 11, 1, 9, 59))).toBe(index);
        expect(hourlyPickIndex(5, new Date(2026, 11, 1, 10, 0))).toBe((index + 1) % 5);
        expect(hourlyPickIndex(5, new Date(2026, 11, 1, 14, 0))).toBe(index);
        expect(hourlyPickIndex(0, at)).toBe(-1);
    });

    it('读法只按索引取主键，挑中的那条才整条读出来', async () => {
        state.db = await new Promise<IDBDatabase>((resolve, reject) => {
            const request = indexedDB.open('launcher-widgets-life-test', 1);
            request.onupgradeneeded = () => request.result.createObjectStore('gallery', { keyPath: 'id' }).createIndex('charId', 'charId');
            request.onsuccess = () => resolve(request.result);
            request.onerror = () => reject(request.error);
        });
        const { getHourlyGalleryImage } = await import('./launcherWidgetReads/life');
        const at = new Date(2026, 11, 1, 9, 5);
        expect(await getHourlyGalleryImage('c1', at)).toBeNull();

        const images: GalleryImage[] = ['img-c', 'img-a', 'img-b'].map(id => ({ id, charId: 'c1', url: `data:${id}`, timestamp: 0 }));
        images.push({ id: 'img-0', charId: 'c2', url: 'data:other', timestamp: 0 });
        await new Promise<void>((resolve, reject) => {
            const transaction = state.db!.transaction('gallery', 'readwrite');
            for (const image of images) transaction.objectStore('gallery').put(image);
            transaction.oncomplete = () => resolve();
            transaction.onerror = () => reject(transaction.error);
        });
        const picked = await getHourlyGalleryImage('c1', at);
        expect(picked?.charId).toBe('c1');
        expect(picked?.id).toBe(['img-a', 'img-b', 'img-c'][hourlyPickIndex(3, at)]);
        state.db.close();
        state.db = null;
    });
});

// ---- 组件 ----

const WIDGETS = {
    bankToday: ['BankTodayWidget', ['2x1', '2x2']],
    bankGoals: ['BankGoalsWidget', ['2x2', '4x2']],
    journalLatest: ['JournalLatestWidget', ['2x1', '2x2']],
    taskList: ['TaskListWidget', ['2x2', '4x2']],
    hotNews: ['HotNewsWidget', ['2x2', '4x2', '4x4']],
    charListening: ['CharListeningWidget', ['2x1', '2x2']],
    roomTodo: ['RoomTodoWidget', ['2x2', '4x2']],
    roomNote: ['RoomNoteWidget', ['2x1', '2x2']],
    charGallery: ['CharGalleryWidget', ['2x2', '4x2', '4x4']],
} as const;
type Kind = keyof typeof WIDGETS;

const sizeOf = (text: string) => {
    const [w, h] = text.split('x').map(Number);
    return { w, h };
};
const loadWidget = async (kind: Kind) =>
    (await import(`../components/launcher/widgets/${WIDGETS[kind][0]}.tsx`)).default as React.FC<Record<string, unknown>>;
const render = (Widget: React.FC<Record<string, unknown>>, kind: string, size: string, staticPreview: boolean) =>
    renderToStaticMarkup(React.createElement(Widget, { id: `widget:${kind}#a1b2c`, size: sizeOf(size), config: {}, editing: false, staticPreview }));

describe('生活类组件的静态预览', () => {
    const expected: Record<Kind, string | ((size: string) => string)> = {
        bankToday: '¥68.5',
        bankGoals: '一起去看海',
        journalLatest: '今天下了一整天的雨',
        taskList: '交读书笔记',
        hotNews: '初雪落在了城市上空',
        charListening: '晴天',
        roomTodo: '给窗台的花浇水',
        roomNote: '今天路过面包店',
        charGallery: size => size === '2x2' ? '小明' : PREVIEW_GALLERY_REVIEW,
    };
    it.each(Object.keys(WIDGETS) as Kind[])('%s 每个尺寸都同步渲染出示例内容', async kind => {
        const Widget = await loadWidget(kind);
        for (const size of WIDGETS[kind][1]) {
            const html = render(Widget, kind, size, true);
            const text = expected[kind];
            expect(html, `${kind} ${size}`).toContain(typeof text === 'function' ? text(size) : text);
            expect(html).toContain(`data-widget-kind="${kind}"`);
            expect(html).toMatch(/^<button[^>]*class="sully-widget-card/);
        }
    });
});

// 已花 / 预算 ≈ 0.73（实际 0.72999…）：属性里出现 73 / 72.99 / 0.729 就说明比例漏进了 SVG 属性或内联宽度
const POISON = {
    spent: 13579.24, budget: 18601.7, remaining: 5022.46,
    goal: '毒药目标POISONGOAL', diary: '毒药日记POISONDIARY', task: '毒药待办POISONTASK',
    hot: '毒药热点POISONHOT', source: '毒药平台POISONSRC', song: '毒药歌POISONSONG', artist: '毒药歌手POISONART',
    vibe: '毒药心境POISONVIBE', todo: '毒药小屋POISONTODO', note: '毒药纸条POISONNOTE', review: '毒药点评POISONREVIEW',
} as const;
const FORBIDDEN_IN_ATTRIBUTES = ['POISON', String(POISON.spent), String(POISON.budget), String(POISON.remaining)];
const RATIO_FORMS = ['73', '72.99', '0.729'];
// 图标的路径数据（固定的 path d）里本来就有各种数字，比例的检查跳过它
const ICON_PATH_ATTRIBUTE = /^path d=/;

describe('生活类组件：私人数据只在文本节点里', () => {
    const shown: Record<Kind, string[]> = {
        bankToday: [String(POISON.spent)],
        bankGoals: [POISON.goal],
        journalLatest: [POISON.diary],
        taskList: [POISON.task],
        hotNews: [POISON.hot],
        charListening: [POISON.song],
        roomTodo: [POISON.todo, '✓', '○'],
        roomNote: [POISON.note],
        charGallery: [],
    };
    it.each(Object.keys(WIDGETS) as Kind[])('%s', async kind => {
        vi.resetModules();
        vi.doMock('../components/launcher/widgetData', () => ({
            useWidgetCharacter: () => ({ id: 'c1', name: '小明', avatar: '', description: '' }),
        }));
        vi.doMock('../components/launcher/widgetData/life', () => ({
            useOpenCharacterApp: () => () => {},
            useBankToday: () => ({ currency: '¥', spent: POISON.spent, budget: POISON.budget }),
            useBankGoals: () => ({ currency: '¥', goals: [{ id: 'g1', name: POISON.goal, icon: '🌊', currentAmount: POISON.spent, targetAmount: POISON.budget, isCompleted: false }] }),
            useLatestDiary: () => ({ date: '2026-12-01', opening: POISON.diary, replied: true }),
            usePendingTasks: () => [{ id: 't1', title: POISON.task, supervisorId: 'c1', date: '2026-11-01', overdue: true }],
            useHotNews: () => ({ fetchedAt: Date.now(), rows: [{ title: POISON.hot, source: POISON.source, hot: true }] }),
            useCharListening: () => ({ songName: POISON.song, artists: POISON.artist, vibe: POISON.vibe }),
            useRoomTodo: () => [{ text: POISON.todo, done: true }, { text: POISON.todo, done: false }],
            useLatestRoomNote: () => ({ content: POISON.note, type: 'gossip', timestamp: Date.now() }),
            useHourlyGalleryPhoto: () => ({ url: 'data:image/png;base64,AAAA', review: POISON.review }),
        }));
        const Widget = await loadWidget(kind);
        for (const size of WIDGETS[kind][1]) {
            const root = document.createElement('div');
            root.innerHTML = render(Widget, kind, size, false);
            const text = root.textContent || '';
            for (const value of shown[kind]) expect(text, `${kind} ${size}`).toContain(value);
            if (kind === 'charGallery' && size !== '2x2') expect(text).toContain(POISON.review);
            const attributes = [...root.querySelectorAll('*')].flatMap(element => [...element.attributes].map(attr => `${element.tagName.toLowerCase()} ${attr.name}="${attr.value}"`));
            for (const attribute of attributes) {
                for (const forbidden of FORBIDDEN_IN_ATTRIBUTES) expect(attribute, `${kind} ${size}`).not.toContain(forbidden);
                if (ICON_PATH_ATTRIBUTE.test(attribute)) continue;
                for (const forbidden of RATIO_FORMS) expect(attribute, `${kind} ${size}`).not.toContain(forbidden);
            }
            if (kind === 'roomTodo') {
                // 勾了和没勾的两行，元素和属性一模一样，只有文本不同
                const shape = (row: Element) => [row, ...row.querySelectorAll('*')].map(element => [...element.attributes].map(attr => `${attr.name}=${attr.value}`).join(' '));
                const [done, open] = [...root.querySelectorAll('.sully-widget-row')];
                expect(shape(done), size).toEqual(shape(open));
            }
        }
        vi.doUnmock('../components/launcher/widgetData');
        vi.doUnmock('../components/launcher/widgetData/life');
    });
});
