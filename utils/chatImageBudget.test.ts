// @vitest-environment jsdom
import { beforeEach, expect, it, vi } from 'vitest';
import { claimLargeImageRoundNotice, fitChatImagesToBudget, LARGE_IMAGE_ROUND_BYTES, LARGE_IMAGE_ROUND_NOTICE_KEY } from './chatImageBudget';

const MB = 1024 * 1024;
const image = (content: string) => ({ role: 'user' as const, type: 'image' as const, content });
const reply = { role: 'assistant' as const, type: 'text' as const, content: '好' };
// 令牌里直接编码字节数，免得在假 IndexedDB 里真存几 MB 的图。
vi.mock('./blobRef', () => ({
    isBlobRef: (value: unknown) => typeof value === 'string' && value.startsWith('blobref:'),
    getBlobForRef: async (ref: string) => (ref === 'blobref:missing_id' ? null : { size: Number(ref.slice('blobref:size_'.length)) }),
}));
const bigRef = async (bytes: number) => `blobref:size_${bytes}`;

beforeEach(() => localStorage.clear());

it('原图合计超过 8 MB 时提醒一次，之后同一用户不再提醒', async () => {
    const round = [reply, image(await bigRef(5 * MB)), image(await bigRef(4 * MB))];
    expect(await claimLargeImageRoundNotice(round)).toBe(true);
    expect(localStorage.getItem(LARGE_IMAGE_ROUND_NOTICE_KEY)).toBe('1');
    expect(await claimLargeImageRoundNotice(round)).toBe(false);
});

it('只算上一条角色回复之后的图片，未超阈值时不记为已看过', async () => {
    const earlier = await bigRef(LARGE_IMAGE_ROUND_BYTES);
    const round = [image(earlier), reply, image(await bigRef(3 * MB))];
    expect(await claimLargeImageRoundNotice(round)).toBe(false);
    expect(localStorage.getItem(LARGE_IMAGE_ROUND_NOTICE_KEY)).toBeNull();
});

it('令牌对应的图已丢失时按 0 计，不报错', async () => {
    expect(await claimLargeImageRoundNotice([image('blobref:missing_id')])).toBe(false);
});

const withImage = (role: 'user' | 'assistant', url: string) => ({ role, content: [{ type: 'text', text: `${role} 发图` }, { type: 'image_url', image_url: { url } }] });
const text = (role: 'user' | 'assistant' | 'system', content: string) => ({ role, content });

it('没超预算时原样返回', async () => {
    const messages = [withImage('user', await bigRef(5 * MB)), text('assistant', '好'), withImage('user', await bigRef(5 * MB))];
    expect(await fitChatImagesToBudget(messages)).toBe(messages);
});

it('超预算时从最早的图开始换成文字，换到回到预算内为止', async () => {
    const messages = [
        withImage('user', await bigRef(6 * MB)), text('assistant', '一'),
        withImage('user', await bigRef(6 * MB)), text('assistant', '二'),
        withImage('user', await bigRef(5 * MB)),
    ];
    const fitted = await fitChatImagesToBudget(messages);
    expect(fitted[0].content).toBe('user 发图');
    expect(fitted[2]).toBe(messages[2]);
    expect(fitted[4]).toBe(messages[4]);
    expect(messages[0].content).toHaveLength(2); // 不改调用方的原数组
});

it('最后一轮整轮受保护，哪怕它自己就超预算', async () => {
    const messages = [
        withImage('user', await bigRef(MB)), text('assistant', '好'),
        withImage('user', await bigRef(8 * MB)), withImage('user', await bigRef(8 * MB)), text('system', '实时状态'),
    ];
    const fitted = await fitChatImagesToBudget(messages);
    expect(fitted[0].content).toBe('user 发图');
    expect(fitted.slice(2)).toEqual(messages.slice(2));
});

it('续写时最后一条是角色回复，仍保护它前面那一轮用户发的图', async () => {
    const messages = [
        withImage('user', await bigRef(6 * MB)), text('assistant', '好'),
        withImage('user', await bigRef(10 * MB)), text('assistant', '说到一半'),
    ];
    const fitted = await fitChatImagesToBudget(messages);
    expect(fitted[0].content).toBe('user 发图');
    expect(fitted[2]).toBe(messages[2]);
});
