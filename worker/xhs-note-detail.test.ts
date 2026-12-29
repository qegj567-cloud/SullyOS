import { expect, it } from 'vitest';
// @ts-expect-error The standalone Worker is JavaScript.
import { readXhsFeedNote } from './index.js';

it('同一笔记先返回详情、再仅返回请求编号时，第二次没有可用详情', () => {
    const noteId = 'a'.repeat(24);
    const full = { title: '新书', desc: '读后感', interact_info: { liked_count: '77' } };
    expect(readXhsFeedNote(full, noteId, '')).toMatchObject({
        note_id: noteId, title: '新书', desc: '读后感', interact_info: { liked_count: '77' },
    });
    for (const shell of [undefined, {}, { note_id: noteId, title: ' ', image_list: [{}], cover: {} }]) {
        expect(readXhsFeedNote(shell, noteId, '')).toBeNull();
    }
});

it('保留原帖返回的标题、图文和真实零赞，缺少赞数字段时保持缺失', () => {
    const titleOnly = readXhsFeedNote({ displayTitle: '真实标题' }, 'id', '');
    expect(titleOnly).toMatchObject({ title: '真实标题', desc: '', interact_info: {} });
    expect(titleOnly).not.toHaveProperty('liked_count');
    expect(titleOnly.interact_info).not.toHaveProperty('liked_count');
    expect(readXhsFeedNote({ title: '真实零赞', likedCount: 0 }, 'id', '').liked_count).toBe(0);
    const imageList = [{ urlDefault: 'https://example.test/cover.jpg' }];
    expect(readXhsFeedNote({ imageList, interactInfo: { likedCount: 0 } }, 'id', '')).toMatchObject({
        image_list: imageList, interact_info: { likedCount: 0 },
    });
});
