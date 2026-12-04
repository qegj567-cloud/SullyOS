/**
 * 年度报告的历史：每份带点评的报告整份存一条，回看时不重算、不重调模型。
 * 存在 assets 表的一个键里，算活动文字资源（utils/activityBackup.ts 的 isActivityTextAsset），
 * 随文字备份和整合备份走；存储用量记在聊天名下。不点评的报告不进历史。
 */

import { DB } from '../db';
import type { YearReviewAi } from './ai';
import type { YearReviewNumbers } from './numbers';

export const YEAR_REVIEW_HISTORY_KEY = 'year_review_history_v1';

export interface YearReviewRecord {
    id: string;
    year: number;
    charId: string;
    /** 生成时的角色名 */
    charName: string;
    createdAt: number;
    /** 当时的数字快照，选中的书和百分位都在里面 */
    numbers: YearReviewNumbers;
    ai: YearReviewAi;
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

/** 追加一份，返回存下的记录。 */
export async function addYearReviewRecord(input: Omit<YearReviewRecord, 'id' | 'createdAt'>, now = Date.now()): Promise<YearReviewRecord> {
    const record: YearReviewRecord = { id: `yr_${now}_${Math.random().toString(36).slice(2, 8)}`, createdAt: now, ...input };
    await write([record, ...await readYearReviewHistory()]);
    return record;
}

/** 按 id 删一份；二次确认由界面负责。 */
export async function deleteYearReviewRecord(id: string): Promise<void> {
    const records = await readYearReviewHistory();
    const rest = records.filter(record => record.id !== id);
    if (rest.length !== records.length) await write(rest);
}
