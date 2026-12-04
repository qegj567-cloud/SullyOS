import { expect, it } from 'vitest';
import { DB } from '../db';
import { sendYearReviewTextToChar } from './sendToChar';

it('发给角色：写一条用户发的普通文字消息，不带来源标记', async () => {
    const id = await sendYearReviewTextToChar('c1', '糯米机 2026 年度报告 · 封面', 5000);
    const saved = (await DB.getMessagesByCharId('c1', true)).find(m => m.id === id);
    expect(saved).toEqual({ id, charId: 'c1', role: 'user', type: 'text', content: '糯米机 2026 年度报告 · 封面', timestamp: 5000 });
});
