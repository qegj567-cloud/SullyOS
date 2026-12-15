import { afterEach, describe, expect, it, vi } from 'vitest';
import type { CharacterProfile } from '../types';
import { DB } from './db';
import { protectedChatImageIds } from './spaceManagerContext';
import { MAX_MANUAL_CONTEXT_LIMIT } from './chatContextRange';

const char = { id: 'space-context', contextLimit: 10 } as CharacterProfile;
const adaptive: CharacterProfile = { ...char, contextRangeMode: 'adaptive', autoArchiveEnabled: true };
const hwmKey = 'mp_lastMsgId_space-context';
const refs = (start: number, length: number) => Array.from({ length }, (_, n) => ({ id: start + n }));

afterEach(() => {
    localStorage.removeItem(hwmKey);
    vi.restoreAllMocks();
});

describe('空间管家只读保护当前私聊上下文中的图片', () => {
    it('手动范围不受记忆水位影响，失效断点回到完整窗口', async () => {
        localStorage.setItem(hwmKey, '20');
        const read = vi.spyOn(DB, 'getPrivateMessageRefs').mockResolvedValue(refs(11, 10));
        expect(await protectedChatImageIds({ ...char, contextUserStartMessageId: 18 })).toEqual(new Set([18, 19, 20]));
        expect(await protectedChatImageIds({ ...char, contextUserStartMessageId: 9 })).toEqual(new Set(refs(11, 10).map(r => r.id)));
        expect(read).toHaveBeenCalledWith(char.id, 10, 0);
    });

    it('自适应范围读取镜像并忽略旧拉杆，不补写水位或触发家园同步', async () => {
        const mirror = vi.spyOn(DB, 'getAssetRaw').mockResolvedValue({ msgId: 30 });
        const read = vi.spyOn(DB, 'getPrivateMessageRefs').mockResolvedValue(refs(31, 20));
        const sync = vi.spyOn(DB, 'ensureHomeContextMessages');
        const write = vi.spyOn(DB, 'saveAssetRaw');
        const ids = await protectedChatImageIds(adaptive);
        expect(ids?.size).toBe(20);
        expect(ids?.has(31)).toBe(true);
        expect(read).toHaveBeenCalledWith(char.id, MAX_MANUAL_CONTEXT_LIMIT + 1, 30);
        expect(mirror).toHaveBeenCalledWith('mp_hwm_v1_space-context');
        expect(sync).not.toHaveBeenCalled();
        expect(write).not.toHaveBeenCalled();
        expect(localStorage.getItem(hwmKey)).toBeNull();
    });

    it('自适应窗口超过保护预算时全保护，窗口内的有效断点可以精确收窄', async () => {
        localStorage.setItem(hwmKey, '10');
        const read = vi.spyOn(DB, 'getPrivateMessageRefs').mockResolvedValue(refs(100, MAX_MANUAL_CONTEXT_LIMIT + 1));
        expect(await protectedChatImageIds(adaptive)).toBeNull();
        expect(read).toHaveBeenCalledWith(char.id, MAX_MANUAL_CONTEXT_LIMIT + 1, 10);
        const last = 100 + MAX_MANUAL_CONTEXT_LIMIT;
        expect(await protectedChatImageIds({ ...adaptive, contextUserStartMessageId: last })).toEqual(new Set([last]));
    });

    it('读取失败与确实没有消息分开处理', async () => {
        vi.spyOn(DB, 'getPrivateMessageRefs').mockRejectedValueOnce(new Error('aborted')).mockResolvedValueOnce([]);
        expect(await protectedChatImageIds(char)).toBeNull();
        expect(await protectedChatImageIds(char)).toEqual(new Set());
    });
});
