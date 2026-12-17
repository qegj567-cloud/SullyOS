// 同行：回复话说到一半被输出上限截断时，台词照常返回，另外通知界面提示一句。
import { afterEach, expect, it, vi } from 'vitest';
import * as api from '../safeApi';
import { createCompanionRequests } from './requests';
import type { CompanionLine } from './session';

vi.mock('../activeMsgRuntime', () => ({ prepareInboxBeforeChat: vi.fn(async () => {}) }));
afterEach(() => vi.restoreAllMocks());

const line: CompanionLine = { id: 1, text: '看那边', heard: '看那边', role: 'user', at: Date.now(), status: 'done' };
const context = (onOutputTruncated: () => void): any => ({
    char: { id: 'companion-truncated', name: 'C', dialogueApi: { baseUrl: 'https://llm.example/v1', apiKey: 'k', model: 'm' } },
    user: { name: 'U' }, api: {}, style: '', observation: () => undefined, onOutputTruncated,
});

it.each([['length', 1], ['stop', 0]] as const)('结束原因 %s：台词照常返回，被截断时才通知', async (finish_reason, times) => {
    vi.spyOn(api, 'safeFetchJson').mockResolvedValue({ choices: [{ finish_reason, message: { content: '那边有只猫，它正' } }] });
    const notify = vi.fn();
    const text = await createCompanionRequests(context(notify)).quick([line], new AbortController().signal);
    expect(text).toBe('那边有只猫，它正');
    expect(notify).toHaveBeenCalledTimes(times);
});
