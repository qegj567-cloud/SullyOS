import { beforeEach, describe, expect, it, vi } from 'vitest';
import { parseCollaborationReply } from '../features/collaboration/reasoning';
import { fetchLlm, fromAnthropicMessage, toAnthropicRequest } from './anthropicApi';
import { parseCallAssistantMessage } from './callReplyFormat';
import { extractAssistantText } from './emotionApply';
import { resetThinkingFallback } from './thinkingCompat';

const RELAY = 'https://relay.example/v1';
const NATIVE = 'https://api.anthropic.com/v1/messages';
const body = (model: string, extra: Record<string, unknown> = {}) =>
  ({ model, messages: [{ role: 'user', content: 'x' }], temperature: 0.8, max_tokens: 8000, ...extra });

describe('Anthropic 原生接口：思考摘要总是要回来', () => {
  const SUMMARY = { type: 'adaptive', display: 'summarized' };
  it.each(['claude-opus-5-6', 'claude-sonnet-5', 'claude-sonnet-5-5', 'claude-haiku-5-5', 'claude-fable-5-2'])('%s 默认就在思考，没请求思考也要摘要', model => {
    expect(toAnthropicRequest(body(model)).thinking).toEqual(SUMMARY);
    expect(toAnthropicRequest(body(model, { thinking: { type: 'enabled', budget_tokens: 4000 } })).thinking).toEqual(SUMMARY);
  });

  it.each(['claude-opus-4-7', 'claude-opus-4-8'])('%s 默认不思考：请求了才要摘要，不替用户打开', model => {
    expect(toAnthropicRequest(body(model))).not.toHaveProperty('thinking');
    expect(toAnthropicRequest(body(model, { thinking: { type: 'enabled', budget_tokens: 4000 } })).thinking).toEqual(SUMMARY);
  });

  it.each(['claude-opus-4-6', 'claude-sonnet-4-5-20250929', 'claude-haiku-4-5', 'deepseek-chat'])('%s 本来就返回，请求不变', model => {
    expect(toAnthropicRequest(body(model))).not.toHaveProperty('thinking');
    expect(toAnthropicRequest(body(model, { thinking: { type: 'enabled', budget_tokens: 4000 } })).thinking).not.toHaveProperty('display');
  });

  it('明确关闭思考时不补', () => {
    expect(toAnthropicRequest(body('claude-sonnet-5', { thinking: { type: 'disabled' } }))).not.toHaveProperty('thinking');
  });

  it('只有思考、没写出正文时，不把思考当成回复', () => {
    const { message } = fromAnthropicMessage({ id: 'm', type: 'message', model: 'claude-opus-5-6', stop_reason: 'end_turn',
      content: [{ type: 'thinking', thinking: '我该怎么回', signature: 's' }], usage: {} }).choices[0];
    expect(parseCallAssistantMessage(message).text).toBe('');
    expect(parseCollaborationReply({ choices: [{ message }] }).content).toBe('');
    expect(extractAssistantText(message)).toBe('');
    // 没有标记的中转响应照旧兜底
    expect(parseCallAssistantMessage({ content: '', reasoning_content: '晚安' }).text).toBe('晚安');
  });
});

describe('接口不认思考参数时去掉重发', () => {
  beforeEach(() => { resetThinkingFallback(); vi.spyOn(console, 'warn').mockImplementation(() => {}); });
  const send = (transport: any, payload = body('gpt-5', { reasoning_effort: 'high' })) =>
    fetchLlm(`${RELAY}/chat/completions`, { method: 'POST', body: JSON.stringify(payload) }, transport, false);
  const refuse = (message: string, status = 400) => new Response(JSON.stringify({ error: { message } }), { status });
  const sentBodies = (transport: any) => transport.mock.calls.map(([, init]: any) => JSON.parse(init.body));

  it('去掉后成功；同一组合之后直接不带，换一档仍会再试', async () => {
    const transport = vi.fn(async (_url: any, init: any) => JSON.parse(init.body).reasoning_effort
      ? refuse("Unsupported value: 'reasoning_effort'") : new Response('{"choices":[]}'));
    expect((await send(transport)).status).toBe(200);
    expect(sentBodies(transport).map((b: any) => b.reasoning_effort)).toEqual(['high', undefined]);
    expect(console.warn).toHaveBeenCalledTimes(1);
    await send(transport);
    expect(transport).toHaveBeenCalledTimes(3);
    await send(transport, body('gpt-5', { reasoning_effort: 'low' }));
    expect(transport).toHaveBeenCalledTimes(5);
  });

  it('只说参数无效、没说是哪一个时也去掉重发，工具留着', async () => {
    const transport = vi.fn(async (_url: any, init: any) => JSON.parse(init.body).reasoning_effort
      ? new Response(JSON.stringify([{ error: { code: 400, message: 'Request contains an invalid argument.', status: 'INVALID_ARGUMENT' } }]), { status: 400 })
      : new Response('{"choices":[]}'));
    const tools = [{ type: 'function', function: { name: 'f' } }];
    expect((await send(transport, body('gemini-3.8-flash', { reasoning_effort: 'low', tools }))).status).toBe(200);
    expect(sentBodies(transport)).toEqual([
      expect.objectContaining({ reasoning_effort: 'low', tools }),
      expect.not.objectContaining({ reasoning_effort: expect.anything() }),
    ]);
    expect(sentBodies(transport)[1].tools).toEqual(tools);
  });

  it('状态名同样是 INVALID_ARGUMENT、但原因是密钥无效的不重发', async () => {
    const transport = vi.fn(async () => new Response(JSON.stringify({ error: { code: 400,
      message: 'API key not valid. Please pass a valid API key.', status: 'INVALID_ARGUMENT' } }), { status: 400 }));
    expect((await send(transport)).status).toBe(400);
    expect(transport).toHaveBeenCalledTimes(1);
  });

  it('跟思考参数无关的 400、其他状态码、没带这些参数的请求都不重发', async () => {
    for (const [response, payload] of [
      [() => refuse('prompt is too long'), undefined],
      [() => refuse('reasoning service overloaded', 503), undefined],
      [() => refuse('reasoning_effort is required'), body('gpt-5')],
    ] as const) {
      const transport = vi.fn(async () => response());
      const result = await send(transport, payload as any);
      expect(result.ok).toBe(false);
      expect(await result.text()).toContain('message');
      expect(transport).toHaveBeenCalledTimes(1);
    }
  });

  it('原生接口不认 display 时去掉整个 thinking 重发，历史里的思考块留着', async () => {
    const transport = vi.fn(async (_url: any, init: any) => JSON.parse(init.body).thinking
      ? refuse('thinking.adaptive.display: Extra inputs are not permitted')
      : new Response(JSON.stringify({ id: 'm', type: 'message', model: 'm', stop_reason: 'end_turn', content: [{ type: 'text', text: '好' }], usage: {} })));
    const history = [{ type: 'thinking', thinking: '想过', signature: 's' }, { type: 'text', text: '嗯' }];
    const response = await fetchLlm(`${NATIVE}/chat/completions`, { method: 'POST', headers: { Authorization: 'Bearer k' }, body: JSON.stringify({
      ...body('claude-opus-5-6', { reasoning_effort: 'high', thinking: { type: 'adaptive' } }),
      messages: [{ role: 'user', content: 'x' }, { role: 'assistant', content: '嗯', anthropic_content: history }, { role: 'user', content: 'y' }],
    }) }, transport as any, false);
    expect((await response.json()).choices[0].message.content).toBe('好');
    const [, second] = sentBodies(transport);
    expect(second).not.toHaveProperty('thinking');
    expect(second).not.toHaveProperty('output_config');
    expect(second.messages[1].content[0]).toMatchObject({ type: 'thinking', thinking: '想过' });
  });

  it('去掉后仍失败时交回第二次的错误，不记住', async () => {
    const transport = vi.fn(async (_url: any, init: any) => JSON.parse(init.body).reasoning_effort ? refuse('bad effort') : refuse('bad key', 401));
    expect((await send(transport)).status).toBe(401);
    await send(transport);
    expect(transport).toHaveBeenCalledTimes(4);
  });
});
