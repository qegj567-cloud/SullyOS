import { beforeEach, expect, it } from 'vitest';
import { DB } from '../db';
import { addYearReviewRecord, deleteYearReviewRecord, readYearReviewHistory, saveYearReviewReplies, YEAR_REVIEW_HISTORY_KEY } from './history';

const record = (charName: string) => ({
    year: 2026, charId: `id-${charName}`, charName,
    numbers: { year: 2026, total: { book: { title: '活着', times: 5 } } } as any,
    ai: { opening: '', comments: { total: '', topChar: '', time: '', meet: '', life: '' }, memories: [], keywords: [], title: '', letter: '写给你。' },
});

beforeEach(() => DB.deleteAsset(YEAR_REVIEW_HISTORY_KEY));

it('没有历史时是空的', async () => {
    expect(await readYearReviewHistory()).toEqual([]);
});

it('追加、按新到旧读、按 id 删', async () => {
    const a = await addYearReviewRecord(record('Sully'), 1000);
    const b = await addYearReviewRecord(record('阿澈'), 2000);
    expect(a.id).not.toBe(b.id);
    const all = await readYearReviewHistory();
    expect(all.map(r => r.charName)).toEqual(['阿澈', 'Sully']);
    expect(all[1]).toEqual({ ...record('Sully'), id: a.id, createdAt: 1000 });
    expect(all[1].numbers.total.book).toEqual({ title: '活着', times: 5 });

    await deleteYearReviewRecord(a.id);
    expect((await readYearReviewHistory()).map(r => r.id)).toEqual([b.id]);
    await deleteYearReviewRecord('不存在');
    expect(await readYearReviewHistory()).toHaveLength(1);
});

it('评论存进那一份；同时改几处不会互相盖掉；那份删掉后保存要报错', async () => {
    const a = await addYearReviewRecord(record('Sully'), 1000);
    const [, b] = await Promise.all([saveYearReviewReplies(a.id, { total: '好多' }), addYearReviewRecord({ ...record('x'), charId: null, charName: null, ai: null, replies: { hours: '困' } }, 2000)]);
    expect((await readYearReviewHistory()).map(r => r.replies)).toEqual([{ hours: '困' }, { total: '好多' }]);
    await deleteYearReviewRecord(b.id);
    await expect(saveYearReviewReplies(b.id, { hours: '不困' })).rejects.toThrow('已经不在历史里');
    expect(await readYearReviewHistory()).toHaveLength(1);
});

it('存的内容坏了抛错，不拿空列表盖掉', async () => {
    await DB.saveAsset(YEAR_REVIEW_HISTORY_KEY, '{坏了');
    await expect(addYearReviewRecord(record('Sully'))).rejects.toThrow();
    expect(await DB.getAsset(YEAR_REVIEW_HISTORY_KEY)).toBe('{坏了');
});

