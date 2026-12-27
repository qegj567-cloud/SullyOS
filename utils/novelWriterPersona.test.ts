// 「深度分析写作风格」（用户亲手点的）：等角色资料写完才算成功；写库失败只交给调用方弹一条失败提示，
// 不先报「风格已更新」，也不再进「查看报错」。规则见 docs/dev-debug.md「哪些失败进查看报错」。
import { afterEach, expect, it, vi } from 'vitest';

vi.mock('./memoryPalace/pipeline', () => ({ injectMemoryPalace: vi.fn(async () => {}) }));
vi.mock('./context', () => ({ ContextBuilder: { buildCharacterRequest: vi.fn(async () => []) } }));

import { generateWriterPersonaDeep } from './novelUtils';

afterEach(() => vi.restoreAllMocks());

const char = { id: 'c1', name: '角色' } as any;
const user = { name: '小明' } as any;
const api = { baseUrl: 'https://llm.test/v1', apiKey: 'k', model: 'm' };
const answer = () => vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json({ choices: [{ message: { content: '写作能力：很强' } }] }));

it('写库失败时整次失败，只交给调用方提示，不进「查看报错」', async () => {
    answer();
    const error = vi.spyOn(console, 'error');
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const updateCharacter = vi.fn(() => Promise.reject(new Error('磁盘已满')));
    await expect(generateWriterPersonaDeep(char, user, api, updateCharacter, true)).rejects.toThrow('风格分析已完成，但保存失败。请重试。');
    expect(error).not.toHaveBeenCalled();
});

it('等写完才返回', async () => {
    answer();
    let saved = false;
    const updateCharacter = vi.fn(() => new Promise<void>(resolve => setTimeout(() => { saved = true; resolve(); }, 10)));
    const persona = await generateWriterPersonaDeep(char, user, api, updateCharacter, true);
    expect(saved).toBe(true);
    expect(persona).toContain('写作能力：很强');
});
