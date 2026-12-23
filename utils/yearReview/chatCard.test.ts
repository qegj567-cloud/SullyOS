import { expect, it } from 'vitest';
import { DB } from '../db';
import { normalizeMessageContent } from '../messageFormat';
import { buildYearReviewCard, parseYearReviewCard, sendYearReviewCard, yearReviewCardDetail } from './chatCard';
import { toChatLine } from './chat';
import type { YearReviewPageText } from './copy';

const page = (name: string, extra: Partial<YearReviewPageText> = {}) => ({ name, data: [`${name}的数据`], speech: [], reply: null, plainText: '', ...extra }) as unknown as YearReviewPageText;
const pages = [page('封面', { speech: [{ speaker: 'Sully', text: '又到年底了。' }], reply: '往里坐坐' }), page('时间习惯')];
const card = buildYearReviewCard({ year: 2026, userName: '小明', charName: 'Sully', pages });

it('给角色看的文字：每页依次是数据、点评、评论，开头说明各是谁写的', () => {
    expect(card.summary).toBe([
        '小明发来了糯米机 2026 年度报告，共 2 页。「点评」是 Sully 看报告时写的。「评论」是小明看到那一页时写的。',
        '【封面】\n封面的数据\nSully 的点评：又到年底了。\n小明 的评论：往里坐坐', '【时间习惯】\n时间习惯的数据',
    ].join('\n\n'));
    expect(yearReviewCardDetail(card)).toBe('2 页 · 1 条评论');
    expect(yearReviewCardDetail({ pages: [card.pages[1]] })).toBe('时间习惯');
});

it('写成用户发的一张卡片；归档和记忆整理读到全文；下一份报告不当成你说的话', async () => {
    const id = await sendYearReviewCard('c1', card, 5000);
    const [saved] = await DB.getMessagesByIds([id]);
    expect(saved).toMatchObject({ charId: 'c1', role: 'user', type: 'score_card', content: '2026 年度报告 · 2 页 · 1 条评论', timestamp: 5000 });
    expect(parseYearReviewCard(saved.metadata.scoreCard)?.pages).toHaveLength(2);
    expect(normalizeMessageContent(saved, 'Sully', '小明')).toContain('小明 的评论：往里坐坐');
    expect(toChatLine(saved)).toBeNull();
});
