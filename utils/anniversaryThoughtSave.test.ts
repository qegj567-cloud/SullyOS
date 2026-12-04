import { afterEach, expect, it } from 'vitest';
import type { Anniversary } from '../types';
import { DB } from './db';

const original: Anniversary = { id: 'late-contract-thought', charId: 'role', title: '旧标题', date: '2030-06-01', aiThought: '旧留言' };
const read = async () => (await DB.getAllAnniversaries()).find(row => row.id === original.id);
afterEach(async () => { await DB.deleteAnniversary(original.id); });

it('never overwrites a renamed or deleted anniversary with a delayed answer', async () => {
    await DB.saveAnniversary(original);
    const edit = { ...original, title: '改过的名称' };
    await DB.saveAnniversary(edit, true);
    expect(await DB.saveAnniversaryThought(original, '迟到的回复')).toBe(false);
    expect(await read()).toMatchObject(edit);
    await DB.deleteAnniversary(original.id);
    expect(await DB.saveAnniversaryThought(edit, '删除后返回')).toBe(false);
    expect(await read()).toBeUndefined();
});

it('merges unrelated changes in the same transaction and preserves a newer answer when an open form saves', async () => {
    await DB.saveAnniversary(original);
    const proposal = { charId: 'role', activity: '看展', time: '12:00', timeZone: 'Asia/Shanghai' };
    await DB.saveAnniversary({ ...original, proposedAppointment: proposal }, true);
    expect(await DB.saveAnniversaryThought(original, '新留言')).toBe(true);
    expect(await read()).toMatchObject({ aiThought: '新留言', proposedAppointment: proposal });
    expect(await DB.saveAnniversaryThought(original, '并行生成的旧回复')).toBe(false);
    await DB.saveAnniversary({ ...original, title: '编辑器里填写的新标题', proposedAppointment: proposal }, true, { ...original, proposedAppointment: proposal });
    expect(await read()).toMatchObject({ title: '编辑器里填写的新标题', aiThought: '新留言', proposedAppointment: proposal });
});
