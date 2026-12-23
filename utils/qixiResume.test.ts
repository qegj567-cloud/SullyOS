// 七夕前三段串行生成：后面的分段失败后重试，只补没做完的，不重复请求已经拿到的。
import { beforeEach, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ request: vi.fn() }));
vi.mock('./safeApi', async importOriginal => ({ ...await importOriginal<typeof import('./safeApi')>(), safeFetchJson: mocks.request }));
vi.mock('./context', () => ({ ContextBuilder: { buildCharacterRequest: async (_context: any, messages: any) => messages } }));
vi.mock('./memoryPalace/pipeline', () => ({ injectMemoryPalace: vi.fn() }));
vi.mock('./chatContextRange', () => ({ loadCharacterContextMessages: async () => [] }));
import { SHOWN_IN_PLACE } from './requestFailure';
import { prepareQixiMemoryBundle, QIXI_PART1_FIRST_SCENE_IDS, QIXI_PART1_SECOND_SCENE_IDS, QIXI_PART1_THIRD_SCENE_IDS, type QixiCompletedPhases } from './qixiMemoryBundle';

const evidence = [1, 2, 3].map(n => ({ id: `e${n}`, fact: `第 ${n} 条记忆`, object: `物件${n}`, tags: ['日常'] }));
const artifacts = [1, 2, 3].map(n => ({ id: `a${n}`, label: `词${n}`, kind: 'trait', evidenceIds: [`e${n}`] }));
const scene = (id: string) => ({
    transitionLines: ['往前走。'], sharedObject: id, memoryLine: '记得。', charAction: '点头。', reveal: '亮了。', charQuips: ['嗯。'],
    options: id === 'wordCloud' ? [] : [1, 2, 3].map(n => ({ id: `${id}-${n}`, label: `选项${n}`, result: `结果${n}`, charReply: '好。', evidenceIds: ['e1'] })),
    artifactIds: ['a1', 'a2', 'a3'], charSelectionIds: ['a1'],
});
const scenes = (ids: readonly string[]) => ({ scenes: Object.fromEntries(ids.map(id => [id, scene(id)])) });
const magpie = (name: string) => ({ evidenceId: 'e1', name, memory: '一句记忆', visualHint: '光' });
const bodies: Record<string, unknown> = {
    上篇: { openingChat: ['在吗', '在'], charLayerColor: '#82D5B8', evidence, artifacts, ...scenes(QIXI_PART1_FIRST_SCENE_IDS) },
    中篇: scenes(QIXI_PART1_SECOND_SCENE_IDS),
    下篇与鹊桥: { ...scenes(QIXI_PART1_THIRD_SCENE_IDS), bridge: { userMagpies: [magpie('甲')], charMagpies: [magpie('乙')], finalMagpie: { name: '用户', line: '到了', visualHint: '光' } } },
};
beforeEach(() => { vi.spyOn(console, 'error').mockReset().mockImplementation(() => {}); localStorage.clear(); });

it('第三段失败后重试只请求第三段，前两段原样交付', async () => {
    const asked: string[] = [];
    let failThird = true;
    mocks.request.mockImplementation(async (_url, _init, _retry, _timeout, meta) => {
        const phase = meta.purpose.split('·')[1];
        asked.push(phase);
        if (phase === '下篇与鹊桥' && failThird) throw new Error('接口返回 500');
        return { choices: [{ message: { content: JSON.stringify(bodies[phase]) } }] };
    });
    const completedPhases: QixiCompletedPhases = {}, delivered: string[] = [];
    const run = () => prepareQixiMemoryBundle({ id: 'c', name: '小明' } as any, { name: '用户' } as any, { baseUrl: 'https://api.test', apiKey: 'k', model: 'm' } as any,
        { forceRegenerate: true, completedPhases, onPhaseReady: phase => delivered.push(phase) });
    await expect(run()).rejects.toThrow('500');
    expect(asked).toEqual(['上篇', '中篇', '下篇与鹊桥']);
    failThird = false; asked.length = 0; delivered.length = 0;
    await run();
    expect(asked).toEqual(['下篇与鹊桥']);
    expect(delivered).toEqual(['first', 'second', 'third']);
});

it('内容格式有误时界面只给中文说明，结束原因和字数记进日志', async () => {
    mocks.request.mockResolvedValue({ choices: [{ message: { content: '不是剧本' }, finish_reason: 'stop' }] });
    await expect(prepareQixiMemoryBundle({ id: 'c', name: '小明' } as any, { name: '用户' } as any, { baseUrl: 'https://api.test', apiKey: 'k', model: 'm' } as any, { forceRegenerate: true }))
        .rejects.toThrow('前两站的内容格式有误。请重新生成此部分。');
    expect(console.error).toHaveBeenCalledWith(SHOWN_IN_PLACE, expect.any(String), expect.objectContaining({ cause: expect.stringContaining('finish_reason=stop') }));
});
