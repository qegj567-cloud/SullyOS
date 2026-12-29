// 端到端（不含界面）：群聊导演模式请求经真实的 safeFetchJson 流式通道打到假模型 Worker（docs/fake-llm.md），
// 预览按增量逐步出现，整包解析结果与预览最终一致。
import { afterEach, expect, it, vi } from 'vitest';
import fakeLlm from '../../worker/fake-llm/src/index';
import { completeGroupChatWithMcp } from './mcp';
import { directorPreviewBubbles } from './streamPreview';
import { parseDirectorActions } from './parse';
import { readAssistantMessage } from '../assistantThinking';

afterEach(() => vi.unstubAllGlobals());

it('导演模式流式：预览逐个元素出现，落库前的整包解析与预览一致', async () => {
    vi.stubGlobal('fetch', (input: RequestInfo | URL, init?: RequestInit) =>
        fakeLlm.fetch(new Request(String(input), init), {} as any));
    const system = '### 【AI 导演任务指令 (Director Mode)】\n<<< 角色档案 START: 甲 (ID: a) >>>\n<<< 角色档案 START: 乙 (ID: b) >>>';
    const snapshots: string[] = [];
    const data = await completeGroupChatWithMcp({
        url: 'https://fake.invalid/v1/chat/completions',
        headers: { 'Content-Type': 'application/json' },
        body: { model: 'fake/demo', stream: true, stream_options: { include_usage: true }, messages: [{ role: 'system', content: system }, { role: 'user', content: '请按以上规则继续本轮群聊。' }] },
        groupId: 'g-fake',
        userName: '用户',
        meta: { appId: 'groupchat', appName: '群聊', purpose: '群聊导演回复' },
        streamHooks: { onDelta: (_delta, fullText) => snapshots.push(JSON.stringify(directorPreviewBubbles(fullText, ['a', 'b']))) },
    });
    const finalActions = parseDirectorActions(readAssistantMessage(data.choices[0].message).content);
    expect(finalActions.map(action => action.charId)).toEqual(['a', 'b']);
    const distinct = [...new Set(snapshots)].map(text => JSON.parse(text));
    expect(distinct.length).toBeGreaterThanOrEqual(3); // 空 → 第一位 → 两位都有
    expect(distinct[0]).toEqual([]);
    expect(distinct[distinct.length - 1].map((bubble: any) => bubble.charId)).toEqual(['a', 'b', 'b']);
});
