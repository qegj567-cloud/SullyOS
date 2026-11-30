import type { Message } from '../types';
import type { ConfirmRequestOptions } from '../hooks/useConfirmDialog';
import { getBlobForRef, isBlobRef } from './blobRef';
import { flattenContentPartsToText } from './promptMessageCleanup';

// 聊天请求里的图片体积管控，两道措施配合使用：
//
// 本地生成会把上下文里每张图片按原样转成 base64 塞进请求体，几张手机原图就能把请求撑到
// 几十 MB：服务商网关可能拒收、手机上行可能传不完，用户那边只看到「网络错误」。
//
//   1. 整个请求的图片超过 CHAT_IMAGE_BUDGET_BYTES 时，从最早的图片开始换成文字占位，
//      直到回到预算内。最后一轮（上一条角色回复之后用户连发的那些）永远不动：
//      那是这一轮要聊的东西，替用户丢掉的话模型会悄悄看不到用户刚发的图。
//   2. 正因为最后一轮不动，它自己就可能大到发不出去，所以最后一轮超过
//      LARGE_IMAGE_ROUND_BYTES 时提醒用户一次，让用户自己决定删不删。

/** 最后一轮图片合计超过这个量就提醒。 */
export const LARGE_IMAGE_ROUND_BYTES = 8 * 1024 * 1024;

/**
 * 一次请求里图片合计的上限（按图片文件大小算，转成 base64 后约再大三分之一）。
 * 比提醒线高，让最后一轮贴着提醒线时还能带上一些更早的图。
 */
export const CHAT_IMAGE_BUDGET_BYTES = 12 * 1024 * 1024;

/** 按用户空间存（不用 sullyos_notice_ 前缀），每个用户只看一次。 */
export const LARGE_IMAGE_ROUND_NOTICE_KEY = 'chat_large_image_round_notice_shown';

export const LARGE_IMAGE_ROUND_NOTICE: ConfirmRequestOptions = {
    title: '这一轮的图片有点大',
    message: '这一轮发出的图片已超过 8 MB。太大的原图可能会被 API 拦截、受网络影响无法上传，或极大占用模型上下文。若回复出现问题，请尝试减少原图数量。',
    confirmText: '知道了',
    cancelText: '',
    variant: 'info',
};

/** 一张图发出去时占多少字节：令牌读 Blob 大小，data URL 按 base64 折算，外链按地址发出去不占请求体。 */
const imageBytes = async (url: string): Promise<number> => {
    try {
        if (isBlobRef(url)) return (await getBlobForRef(url))?.size ?? 0;
        if (url.startsWith('data:')) return Math.floor(url.length * 0.75);
    } catch { /* 读不到大小就不计，体积管控不能拖垮发送 */ }
    return 0;
};

type RoleMessage = { role: string };

/** 最后一轮的起点：最后一条用户消息往前，一直到上一条角色回复之后。没有用户消息时返回长度（什么都不保护）。 */
const lastRoundStart = (messages: readonly RoleMessage[]): number => {
    let start = messages.length;
    for (let i = messages.length - 1; i >= 0; i -= 1) {
        if (messages[i].role === 'user') { start = i; break; }
    }
    while (start > 0 && start < messages.length && messages[start - 1].role !== 'assistant') start -= 1;
    return start;
};

/**
 * 最后一轮用户发的图片合计超过提醒线、且当前用户还没看过提醒时返回 true，并记为已看过。
 * messages 需要已经包含刚发出的那张图。
 */
export async function claimLargeImageRoundNotice(messages: readonly Pick<Message, 'role' | 'type' | 'content'>[]): Promise<boolean> {
    try { if (localStorage.getItem(LARGE_IMAGE_ROUND_NOTICE_KEY) === '1') return false; } catch { return false; }
    let total = 0;
    for (let i = lastRoundStart(messages); i < messages.length; i += 1) {
        const message = messages[i];
        if (message.role === 'user' && message.type === 'image' && typeof message.content === 'string') {
            total += await imageBytes(message.content);
        }
    }
    if (total <= LARGE_IMAGE_ROUND_BYTES) return false;
    try { localStorage.setItem(LARGE_IMAGE_ROUND_NOTICE_KEY, '1'); } catch { /* 记不住就下次再提醒，不影响发送 */ }
    return true;
}

const entryImageBytes = async (content: unknown): Promise<number> => {
    if (!Array.isArray(content)) return 0;
    let total = 0;
    for (const part of content) {
        const url = part?.type === 'image_url' ? part.image_url?.url : undefined;
        if (typeof url === 'string') total += await imageBytes(url);
    }
    return total;
};

/**
 * 请求消息里的图片超出 CHAT_IMAGE_BUDGET_BYTES 时，从最早的开始把图片换成它自己的文字段，
 * 换到回到预算内为止；最后一轮不动，所以最后一轮本身超预算时结果仍可能超。
 * 没超时原样返回同一个数组。
 */
export async function fitChatImagesToBudget<T extends { role: string; content: any }>(messages: T[]): Promise<T[]> {
    const sizes = await Promise.all(messages.map(message => entryImageBytes(message.content)));
    let total = sizes.reduce((sum, size) => sum + size, 0);
    if (total <= CHAT_IMAGE_BUDGET_BYTES) return messages;
    const result = [...messages];
    const protectedFrom = lastRoundStart(messages);
    for (let i = 0; i < protectedFrom && total > CHAT_IMAGE_BUDGET_BYTES; i += 1) {
        if (sizes[i] === 0) continue;
        result[i] = { ...result[i], content: flattenContentPartsToText(result[i].content) };
        total -= sizes[i];
        console.warn(`[chatImageBudget] 本轮图片超过 ${CHAT_IMAGE_BUDGET_BYTES / 1024 / 1024} MB，第 ${i + 1} 条消息的图片换成了文字占位`);
    }
    return result;
}
