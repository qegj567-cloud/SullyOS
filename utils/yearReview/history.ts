/**
 * 年度报告的历史：每份带点评的报告整份存一条，回看时不重算、不重调模型。
 * 存在 assets 表的一个键里，算活动文字资源（utils/activityBackup.ts 的 isActivityTextAsset），
 * 随文字备份和整合备份走；存储用量记在聊天名下。不点评的报告写了第一条评论才进历史。
 */

import { DB } from '../db';
import type { YearReviewAi } from './ai';
import type { YearReviewReplies } from './copy';
import type { YearReviewNumbers } from './numbers';

export const YEAR_REVIEW_HISTORY_KEY = 'year_review_history_v1';

export interface YearReviewRecord {
    id: string;
    year: number;
    /** 没有点评的报告为 null */
    charId: string | null;
    /** 生成时的角色名 */
    charName: string | null;
    createdAt: number;
    /** 当时的数字快照，选中的书和百分位都在里面 */
    numbers: YearReviewNumbers;
    ai: YearReviewAi | null;
    /** 用户在各页写的评论 */
    replies?: YearReviewReplies;
}

/** 读全部记录，按生成时间从新到旧。没有记录返回 []；存的内容坏了抛错，免得后面的写入把它盖掉。 */
export async function readYearReviewHistory(): Promise<YearReviewRecord[]> {
    const raw = await DB.getAsset(YEAR_REVIEW_HISTORY_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) throw new Error('年度报告历史格式不正确');
    return (parsed as YearReviewRecord[]).sort((a, b) => b.createdAt - a.createdAt);
}

const write = (records: YearReviewRecord[]) => DB.saveAsset(YEAR_REVIEW_HISTORY_KEY, JSON.stringify(records));

/** 全部记录存在一个键里，改动要排队：先后两次「读出来、改、写回去」交错会丢掉前一次。 */
let queue: Promise<unknown> = Promise.resolve();
function change<T>(edit: (records: YearReviewRecord[]) => { records: YearReviewRecord[]; result: T } | null): Promise<T | undefined> {
    const next = queue.then(async () => {
        const changed = edit(await readYearReviewHistory());
        if (!changed) return undefined;
        await write(changed.records);
        return changed.result;
    });
    // 失败交给这一次的调用方，不拦着后面排队的
    queue = next.catch(() => undefined);
    return next;
}

/** 追加一份，返回存下的记录。 */
export async function addYearReviewRecord(input: Omit<YearReviewRecord, 'id' | 'createdAt'>, now = Date.now()): Promise<YearReviewRecord> {
    const record: YearReviewRecord = { id: `yr_${now}_${Math.random().toString(36).slice(2, 8)}`, createdAt: now, ...input };
    await change(records => ({ records: [record, ...records], result: undefined }));
    return record;
}

/** 换掉一份里的评论；那份已经删掉时抛错。 */
export async function saveYearReviewReplies(id: string, replies: YearReviewReplies): Promise<void> {
    const saved = await change(records => (records.some(record => record.id === id)
        ? { records: records.map(record => (record.id === id ? { ...record, replies } : record)), result: true } : null));
    if (!saved) throw new Error('这份年度报告已经不在历史里');
}

/** 按 id 删一份；二次确认由界面负责。 */
export async function deleteYearReviewRecord(id: string): Promise<void> {
    await change(records => {
        const rest = records.filter(record => record.id !== id);
        return rest.length === records.length ? null : { records: rest, result: undefined };
    });
}
