import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseCollaborationReply } from '../features/collaboration/reasoning';
import { normalizeAssistantCompletion, readAssistantThinking } from './assistantThinking';
import { parseCallAssistantMessage } from './callReplyFormat';
import { toCloudGenResponse } from './cloudGen/results';
import { extractAssistantText, parseEmotionEvalOutput } from './emotionApply';
import { extractContent, safeResponseJson } from './safeApi';
import { parseSseToCompletion } from './sseCompletion';
import { toolTurnContinuation } from './toolCallCompat';
import { extractJson as extractWorldJson } from './worldHome/prompts';

const completion = (message: object) => ({ choices: [{ message, finish_reason: 'stop' }] });
const messageOf = (data: any) => normalizeAssistantCompletion(data).choices[0].message;

describe('公共请求层去掉正文开头的思考', () => {
    it.each([
        ['<think>想一下</think>\n\n你好', '你好', '想一下'],
        ['<thinking>想一下</thinking>你好', '你好', '想一下'],
        ['\n<think type="x">一</think><thought>二</thought>{"a":1}', '{"a":1}', '一\n\n二'],
        ['<think>还没想完', '', '还没想完'],
    ])('%s', (raw, content, thinking) => {
        const message = messageOf(completion({ content: raw }));
        expect(message.content).toBe(content);
        expect(message.inline_thinking).toBe(thinking);
        expect(readAssistantThinking(message)).toBe(thinking);
    });

    it.each([
        '  你好  ',
        '{"rule":"把思考写进 <think> 标签"}',
        '用法如下：\n```\n<think>示例</think>\n```',
        '用 <think> 包住思考',
    ])('正文中间出现的标签原样保留：%s', raw => {
        expect(messageOf(completion({ content: raw })).content).toBe(raw);
    });

    it('JSON、SSE 和云端代跑三条路结果一致', async () => {
        const raw = '<think>想一下</think>你好';
        const json = await safeResponseJson(new Response(JSON.stringify(completion({ content: raw }))));
        const sse = parseSseToCompletion(['<think>想', '一下</think>', '你好']
            .map(content => `data: ${JSON.stringify({ choices: [{ delta: { content } }] })}`).join('\n'));
        const cloud = toCloudGenResponse({ content: raw, reasoning: '', finishReason: 'stop' });
        for (const data of [json, sse, cloud]) {
            expect(data.choices[0].message).toMatchObject({ content: '你好', inline_thinking: '想一下' });
        }
    });

    it('心象与原生思考合在一起，不丢也不重复', () => {
        const data = completion({ content: '<think>正文里的</think>你好', reasoning_content: '原生的' });
        const once = normalizeAssistantCompletion(data);
        expect(normalizeAssistantCompletion(once)).toEqual(once);
        expect(readAssistantThinking(once.choices[0].message)).toBe('原生的\n\n正文里的');
    });

    it('正文里的思考不随工具轮发回给模型', () => {
        const message = messageOf(completion({ content: '<think>想一下</think>我查查', tool_calls: [{ id: '1' }] }));
        expect(toolTurnContinuation(message)).toEqual({});
    });

    it('电话和协同工作不会把思考当成回答，心象仍然保留', () => {
        for (const extra of [{}, { reasoning_content: '原生的' }]) {
            const message = messageOf(completion({ content: '<think>想一下</think>', ...extra }));
            const call = parseCallAssistantMessage(message, true);
            const collab = parseCollaborationReply(completion(message));
            expect(call.text).toBe('');
            expect(collab.content).toBe('');
            expect(call.thinkingChain).toContain('想一下');
            expect(collab.thinkingChain).toContain('想一下');
        }
        // 没有任何正文标记时，照旧兼容把答案放错字段的中转
        const misplaced = messageOf(completion({ content: '', reasoning_content: '喂？' }));
        expect(parseCallAssistantMessage(misplaced).text).toBe('喂？');
        expect(parseCollaborationReply(completion(misplaced)).content).toBe('喂？');
    });
});

describe('各处解析共用同一套规则', () => {
    it('家园认得没闭合和带属性的思考', () => {
        expect(extractWorldJson('<thinking mode="x">{"a":"草稿"}</thinking>{"a":"正式"}')).toEqual({ a: '正式' });
    });

    it('情绪评估不拿思考里的草稿当结果，整段都在思考里时仍尽力解析', () => {
        const draft = '{"changed":true,"innerState":"草稿"}';
        const final = '{"changed":false,"innerState":"正式"}';
        expect(parseEmotionEvalOutput(`<think>${draft}</think>${final}`)?.innerState).toBe('正式');
        expect(parseEmotionEvalOutput(`<think>${draft}`)?.innerState).toBe('草稿');
    });

    it('正文只有思考时，不拿思考字段里的草稿当情绪评估或好友圈动作', () => {
        const message = messageOf(completion({ content: '<think>草稿</think>', reasoning_content: '{"friendFeedAction":{}}' }));
        expect(extractAssistantText(message)).toBe('');
        expect(extractAssistantText({ content: '', reasoning_content: '{"changed":false}' })).toBe('{"changed":false}');
    });

    it('只有思考字段时正文是空的', () => {
        expect(extractContent(completion({ content: '', reasoning_content: '只是思考' }))).toBe('');
    });

    // 自己写正则容易漏掉 <thinking>、带属性和没闭合的写法；用思考补正文违反 docs/thinking-response.md。
    it('没有另写一份剥思考的正则，也没有拿思考字段补正文', () => {
        const root = join(__dirname, '..');
        const files = (dir: string): string[] => readdirSync(join(root, dir), { withFileTypes: true }).flatMap(entry =>
            entry.isDirectory() ? files(join(dir, entry.name))
                : /\.tsx?$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name) ? [join(dir, entry.name)] : []);
        const offenders = ['apps', 'components', 'context', 'features', 'hooks', 'utils', 'worker/amsg/src'].flatMap(files).filter(file => {
            const source = readFileSync(join(root, file), 'utf8');
            return /<\(?(?:\?:)?think[^\n]{0,60}\[\\s\\S\]/.test(source)
                || /message\??\.content\s*\|\|[^\n]*\.reasoning_content/.test(source);
        });
        expect(offenders).toEqual([]);
    });
});
