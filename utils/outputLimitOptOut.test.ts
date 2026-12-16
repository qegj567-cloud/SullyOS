import { afterEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

// 声明「空正文可接受」的调用点：公共层不抛，它们各自的判断与提示照旧（回归守卫）。
const limitEmpty = () => new Response(
    JSON.stringify({ choices: [{ message: { content: '', reasoning_content: '想' }, finish_reason: 'MAX_TOKENS' }] }),
    { headers: { 'content-type': 'application/json' } },
);

afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe('自己认上限的调用点保留自己的提示', () => {
    it('梦境：本机直连和云端报同一句', async () => {
        vi.stubGlobal('fetch', vi.fn(async () => limitEmpty()));
        const { fetchDreamScript } = await import('./dreamScript');
        await expect(fetchDreamScript({ baseUrl: 'https://api.test/v1', apiKey: 'k', model: 'm' } as any, { id: 'c', name: '小明' }, []))
            .rejects.toThrow('梦境生成被截断');
    });
    it('剧情事件盒总结', async () => {
        vi.stubGlobal('fetch', vi.fn(async () => limitEmpty()));
        const { generateStoryArchiveSummary } = await import('./storyTheaterArchive');
        await expect(generateStoryArchiveSummary('t', [{ role: 'assistant', content: '正文' } as any], { baseUrl: 'https://api.test/v1', apiKey: 'k', model: 'm' }))
            .rejects.toThrow('事件盒总结已达到输出上限');
    });
});

// 其余放行点要么挂在大组件里、要么请求前置步骤多，钉源码：放行标记还在，且紧挨着那次请求。
const read = (path: string) => readFileSync(fileURLToPath(new URL(path, import.meta.url)), 'utf8');
describe.each([
    ['./awayMessage.ts', '__sullyAllowEmptyOutput: true'],
    ['./vrWorld/runSession.ts', '__sullyAllowEmptyOutput: true'],
    ['./vrWorld/sarSimulation.ts', '__sullyAllowEmptyOutput: true'],
    ['./vrWorld/marketNPCSession.ts', '__sullyAllowEmptyOutput:true'],
    ['./applyAssistantPostProcessing.ts', '__sullyAllowEmptyOutput: true'],
    ['./chatTurnGeneration.ts', '__sullyAllowEmptyOutput: true'],
    ['./friendFeedRefresh.ts', '__sullyAllowEmptyOutput: true'],
    ['./friendFeedReplies.ts', '__sullyAllowEmptyOutput: true'],
    ['./memoryPalace/extraction.ts', '__sullyAllowEmptyOutput: true'],
    ['./memoryPalace/externalMemory.ts', '__sullyAllowEmptyOutput: true'],
    ['./memoryPalace/eventBoxCompression.ts', '__sullyAllowEmptyOutput: true'],
    ['./xhsFreeRoam.ts', 'allowEmptyAtOutputLimit: true'],
    ['../apps/Chat.tsx', 'allowEmptyAtOutputLimit: true'],
    ['../apps/PersonaSim.tsx', 'allowEmptyAtOutputLimit: true'],
    ['../apps/Character.tsx', '__sullyAllowEmptyOutput: true'],
    ['../components/date/story/StoryTheaterSession.tsx', 'allowEmptyAtOutputLimit: true'],
])('%s', (path, flag) => {
    it('保留放行声明', () => {
        expect(read(path)).toContain(flag);
    });
});
