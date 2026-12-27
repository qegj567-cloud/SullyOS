/**
 * 「只有过一次的事」：今年正好做过一次的，按日期从早到晚取三件。
 * 每类只读创建时间、名字和参与的角色，不带正文。口径见 docs/year-review.md「只有过一次的事」。
 */
import type { CharacterProfile } from '../../types';
import { DB } from '../db';

export type YearReviewOnceKey = 'game' | 'novel' | 'song' | 'guidebook' | 'theater' | 'course' | 'capsule' | 'appLock' | 'valentine' | 'whiteday' | 'like520';

export interface YearReviewOnce {
    key: YearReviewOnceKey;
    at: number;
    /** 作品名，可能很私密，默认收着 */
    title: string;
    /** 一起做的角色，没有或已删除为空串 */
    who: string;
}

type OnceChar = Pick<CharacterProfile, 'id' | 'name' | 'specialMomentRecords'>;
type Found = { at: unknown; title?: unknown; charId?: unknown };

const LIMIT = 3;
/** 这几张表的行里带全文，一页少读几行 */
const PAGE = 20;
const TABLES: { key: YearReviewOnceKey; store: string; pick: (row: any) => Found | null | undefined | 0 }[] = [
    // 只建了个名字、里面还是空的不算做过
    { key: 'game', store: 'games', pick: row => row.logs?.length && ({ at: row.createdAt, title: row.title, charId: row.playerCharIds?.[0] }) },
    { key: 'novel', store: 'novels', pick: row => row.segments?.length && ({ at: row.createdAt, title: row.title, charId: row.collaboratorIds?.[0] }) },
    { key: 'song', store: 'songs', pick: row => row.lines?.length && ({ at: row.createdAt, title: row.title, charId: row.collaboratorId }) },
    { key: 'guidebook', store: 'guidebook', pick: row => ({ at: row.createdAt, charId: row.charId }) },
    { key: 'theater', store: 'story_theaters', pick: row => ({ at: row.createdAt, title: row.title, charId: row.characterIds?.[0] }) },
    { key: 'course', store: 'courses', pick: row => ({ at: row.createdAt, title: row.title }) },
    { key: 'capsule', store: 'tasks', pick: row => (row.pactKind === 'capsule' ? { at: row.createdAt, title: row.title, charId: row.supervisorId } : null) },
];
/** 一年本来就只有一次，前面的不够三件才拿来补 */
const MOMENTS: [YearReviewOnceKey, string][] = [['valentine', 'valentine_2026'], ['whiteday', 'whiteday_2026'], ['like520', 'like520_2026']];

async function readTable(store: string, pick: (typeof TABLES)[number]['pick']): Promise<Found[]> {
    const found: Found[] = [];
    let after: IDBValidKey | null = null;
    for (;;) {
        const page = await DB.getStoreRowsPage(store, after, PAGE);
        for (const row of page.rows) { const item = pick(row); if (item) found.push(item); }
        if (page.lastKey === null || page.rows.length < PAGE) return found;
        after = page.lastKey;
    }
}

export function pickOnce(found: { key: YearReviewOnceKey; items: Found[] }[], characters: OnceChar[], year: number): YearReviewOnce[] {
    const names = new Map(characters.map(c => [c.id, c.name]));
    const only = found.flatMap(({ key, items }) => {
        const mine = items.filter((item): item is Found & { at: number } => typeof item.at === 'number' && new Date(item.at).getFullYear() === year);
        if (mine.length !== 1) return [];
        const [{ at, title, charId }] = mine;
        return [{ key, at, title: typeof title === 'string' ? title.trim() : '', who: names.get(String(charId)) ?? '' }];
    }).sort((a, b) => a.at - b.at);
    const isMoment = (key: YearReviewOnceKey) => MOMENTS.some(([moment]) => moment === key);
    return [...only.filter(o => !isMoment(o.key)), ...only.filter(o => isMoment(o.key))].slice(0, LIMIT).sort((a, b) => a.at - b.at);
}

export async function readYearReviewOnce(characters: OnceChar[], year: number): Promise<YearReviewOnce[]> {
    const tables = await Promise.all(TABLES.map(async ({ key, store, pick }) => ({ key, items: await readTable(store, pick) })));
    // 先走索引数条数，全部加起来正好一条才去把那条读出来
    const lockCounts = await Promise.all(characters.map(c => DB.countMessagesByIndex('charId_source', [c.id, 'app-lock'])));
    const locker = lockCounts.reduce((sum, n) => sum + n, 0) === 1 ? characters[lockCounts.indexOf(1)] : null;
    const locks = locker ? (await DB.getRecentMessagesByCharIdAndSource(locker.id, 'app-lock', 1)).map(m => ({ at: m.timestamp, charId: locker.id })) : [];
    const moments = MOMENTS.map(([key, record]) => ({
        key,
        items: characters.flatMap(c => { const moment = c.specialMomentRecords?.[record]; return moment ? [{ at: moment.timestamp, charId: c.id }] : []; }),
    }));
    return pickOnce([...tables, { key: 'appLock', items: locks }, ...moments], characters, year);
}
