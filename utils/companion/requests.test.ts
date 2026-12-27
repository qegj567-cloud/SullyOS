import { companionPerformanceFormat, roleCameraReplyFormat, type RoleCameraView } from '../roleCamera';
import { afterEach, expect, it, vi } from 'vitest';
import { DB } from '../db';
import * as palace from '../memoryPalace/pipeline';
import * as api from '../safeApi';
import { createCompanionRequests } from './requests';
import { isChatConversationEntry } from '../memoryPalace/trace';
import { ContextBuilder } from '../context';
import { CompanionSession, type CompanionLine } from './session';
import { loadCharacterContextMessages, loadCharacterContextRange } from '../chatContextRange';
import { CompanionDebugStore } from './debug';
import { readLegacyFullData } from '../../test/fixtures/legacyBackupWriter';

vi.mock('../activeMsgRuntime', () => ({ prepareInboxBeforeChat: vi.fn(async () => {}) }));
afterEach(() => { vi.restoreAllMocks(); localStorage.clear(); });
const line = (text: string): CompanionLine => ({ id: 1, text, heard: text, role: 'user', at: Date.now(), status: 'done' });
const char = (id: string): any => ({ id, name: 'C', systemPrompt: '完整人设标记', contextRangePolicyVersion: 1, contextLimit: 10,
  contextRangeMode: 'manual', memoryPalaceEnabled: true, memoryPalaceInjection: '过期召回',
  dialogueApi: { baseUrl: 'https://character.example/v1', apiKey: 'character-key', model: 'same-model' },
  mountedWorldbooks: [{ id: 'quick-key', title: '关键设定', content: '世界书深度标记', constant: false, key: ['短答关键词'], position: 4, depth: 1, role: 0 }] });
const context = (character: any): any => ({ char: character, user: { name: 'U' }, api: { baseUrl: 'https://global.example', apiKey: 'global-key', model: 'wrong-model' }, style: '轻量语气', observation: () => undefined });

it('uses the optional preset only for quick replies and follows the full route again when cleared', async () => {
  const call = vi.spyOn(api, 'safeFetchJson').mockResolvedValue({ choices: [{ message: { content: '接住了' } }] });
  const quick = { baseUrl: 'https://quick.example/v1', apiKey: 'quick-only', model: 'quick-demo' };
  let slot: typeof quick | undefined = quick;
  const requests = createCompanionRequests({ ...context(char('split')), quickSlot: () => slot });
  const signal = new AbortController().signal;
  await requests.quick([line('好看')], signal);
  await requests.full({ fullMessages: [] } as any, signal);
  slot = undefined;
  await requests.quick([line('下一句')], signal);
  const routes = call.mock.calls.map(([url, init]) => [url, JSON.parse(String(init.body)).model, (init.headers as Record<string,string>).Authorization]);
  expect(routes).toEqual([
    ['https://quick.example/v1/chat/completions', 'quick-demo', 'Bearer quick-only'],
    ['https://character.example/v1/chat/completions', 'same-model', 'Bearer character-key'],
    ['https://character.example/v1/chat/completions', 'same-model', 'Bearer character-key'],
  ]);
});

it('推理强度只认同行自己的配置：对话槽位的强度不带给没单独配模型的接话', async () => {
  const call = vi.spyOn(api, 'safeFetchJson').mockResolvedValue({ choices: [{ message: { content: '接住了' } }] });
  const slot = (model: string, reasoningEffort: string) => ({ baseUrl: 'https://own.example/v1', apiKey: 'k', model, reasoningEffort });
  const base = context({ ...char('effort'), dialogueApi: slot('role', 'high') });
  const efforts = async (own: object) => {
    call.mockClear();
    const requests = createCompanionRequests({ ...base, api: { ...base.api, ...own } }), signal = new AbortController().signal;
    await requests.quick([line('好看')], signal);
    await requests.full({ fullMessages: [] } as any, signal);
    return call.mock.calls.map(([, init]) => JSON.parse(String(init.body)).reasoning_effort);
  };
  expect(await efforts({})).toEqual([undefined, undefined]);
  expect(await efforts({ companionDialogueApi: slot('talk', 'high') })).toEqual([undefined, 'high']);
  expect(await efforts({ companionDialogueApi: slot('talk', 'high'), companionQuickApi: slot('quick', 'low') })).toEqual(['low', 'high']);
});

it('passes confirmed speech tones to both requests for the queued turn only, keeping chat history verbatim', async () => {
  const character = char('queued-speech-tone');
  vi.spyOn(palace, 'injectMemoryPalace').mockResolvedValue({} as any);
  const call = vi.spyOn(api, 'safeFetchJson').mockResolvedValue({ choices: [{ message: { content: '我们去看看。' } }] });
  const requests = createCompanionRequests(context(character));
  const saveLine = vi.spyOn(requests, 'saveLine');
  const session = new CompanionSession({ ...requests, change() {}, play: async () => {}, error(e) { throw e; } });
  session.speechStarted(false);
  await session.send('往右走', true, 'queue');
  await session.send('哇！', true, 'queue', [{ start: 0, end: 2, emotion: 'surprise' }]);
  await session.speechEnded();
  const bodies = call.mock.calls.map(([,init]) => String(init.body));
  expect(bodies).toHaveLength(2);
  for (const body of bodies) expect(body).toContain('第5～6字听起来可能偏惊讶');
  expect(saveLine.mock.calls.find(([line]) => line.role === 'user')?.[0].heard).toBe('往右走\n哇！');
  await session.send('下一条');
  expect(call.mock.calls.slice(2)).toHaveLength(2);
  for (const [, init] of call.mock.calls.slice(2)) expect(String(init.body)).not.toContain('听起来可能偏惊讶');
});

it.each(['none', 'direct', 'helper'] as const)('only attaches matching clip stills to the full request with explicit direct opt-in: %s', async imageMode => {
  vi.spyOn(palace, 'injectMemoryPalace').mockResolvedValue({} as any);
  const calls = vi.spyOn(api, 'safeFetchJson').mockResolvedValue({ choices: [{ message: { content: '短答关键词' } }] });
  const observation = { text: '先看红衣服，再转向蓝外套', from: Date.now() - 8000, to: Date.now(), frames: [{ image: 'data:image/jpeg;base64,MATCHED', at: Date.now() }] };
  const requests = createCompanionRequests({ ...context(char('images-' + imageMode)), imageMode, observation: () => observation });
  const signal = new AbortController().signal;
  const quick = requests.quick([line('A')], signal);
  const payload = await requests.prepare([line('A')], quick, signal);
  await requests.full(payload, signal);
  const first = calls.mock.calls[0][1].body as string, second = calls.mock.calls[1][1].body as string;
  expect(first).not.toContain('image_url');
  expect(second.includes('image_url')).toBe(imageMode === 'direct');
  expect(second.includes('MATCHED')).toBe(imageMode === 'direct');
  expect(second).toContain('先看红衣服，再转向蓝外套');
  expect(second).toContain('完整人设标记'); expect(second).toContain('世界书深度标记');
  expect(second.match(/短答关键词/g)).toHaveLength(1);
  const messages = JSON.parse(second).messages;
  // Gemini drops system messages from contents: it must still end in a user task.
  expect(messages.filter((message: any) => message.role !== 'system').at(-1)).toMatchObject({ role: 'user' });
  expect(JSON.stringify(messages.at(-1).content)).toContain('非用户新增发言');
  expect(JSON.parse(first).messages.at(-1)).toEqual({ role: 'user', content: 'A' });
});

it('sends one direct full-context answer without waiting for a or adding an assistant turn', async () => {
  const recall = vi.spyOn(palace, 'injectMemoryPalace').mockImplementation(async c => { c.memoryPalaceInjection = '本轮召回'; return {} as any; });
  const transport = vi.spyOn(api, 'safeFetchJson').mockResolvedValue({ choices: [{ message: { content: '完整回答' } }] });
  const debug = new CompanionDebugStore(), signal = new AbortController().signal;
  const requests = createCompanionRequests({ ...context(char('direct-full')), debug });
  debug.start(signal, '这件呢', false);
  const payload = await requests.prepare([line('这件呢')], new Promise<string>(() => {}), signal, false);
  expect(await requests.full(payload, signal, false)).toBe('完整回答');
  expect(transport).toHaveBeenCalledOnce();
  expect(recall).toHaveBeenCalledOnce();
  const body = JSON.parse(String(transport.mock.calls[0][1].body));
  expect(body.model).toBe('same-model');
  expect(body.messages.filter((m: any) => m.role === 'assistant')).toEqual([]);
  expect(body.messages.at(-1)).toMatchObject({ role: 'user', content: expect.stringContaining('直接回答') });
  expect(JSON.stringify(body.messages)).toContain('完整人设标记');
  expect(JSON.stringify(body.messages)).toContain('本轮召回');
  expect(debug.getSnapshot()[0].stages.wait_a).toBeUndefined();
});

it.each([true, false])('samples the newest available clip at dispatch, including after context preparation (a enabled: %s)', async quickEnabled => {
  vi.spyOn(palace, 'injectMemoryPalace').mockResolvedValue({} as any);
  const calls = vi.spyOn(api, 'safeFetchJson').mockResolvedValue({ choices: [{ message: { content: '我们接着看' } }] });
  const clip = (text: string) => ({ text, from: Date.now() - 8000, to: Date.now(), frames: [{ image: 'data:image/jpeg;base64,' + text, at: Date.now() }] });
  let latest = clip('RED_BAG');
  const observation = vi.fn(() => latest);
  const userScene = { text: '发言时看到的橱窗', from: 1000, to: 2000 };
  const requests = createCompanionRequests({ ...context(char('sample-at-send')), imageMode: 'direct', observation,
    observationAt: at => at >= userScene.from && at < userScene.to ? userScene : undefined });
  const signal = new AbortController().signal;
  const a = quickEnabled ? requests.quick([{ ...line('看这边'), cameraTimes: [latest.from] }], signal) : Promise.resolve('');
  const payload = await requests.prepare([line('看这边')], a, signal, quickEnabled);
  expect(observation).toHaveBeenCalledTimes(Number(quickEnabled));
  if (quickEnabled) {
    expect(calls.mock.calls[0][1].body).toContain('RED_BAG');
      expect(calls.mock.calls[0][1].body).toContain('该时刻暂无已解析的对应片段');
    expect(calls.mock.calls[0][1].body).not.toContain('image_url');
    expect(calls.mock.calls[0][1].body).not.toContain('100～180');
  }
  latest = clip('BLUE_SHOES');
  const pending = requests.full(payload, signal, quickEnabled, undefined, false, undefined, [1500]);
  latest = clip('GREEN_SCARF');
  await pending;
  const body = calls.mock.calls.at(-1)![1].body as string;
  expect(body.match(/100～180/g)).toHaveLength(1);
  expect(body.match(/视频通话与真实同行准则/g)).toHaveLength(1);
  expect(body).toContain('秒视频：BLUE_SHOES');
  expect(body).toContain('data:image/jpeg;base64,BLUE_SHOES');
    expect(body).toContain('发言时看到的橱窗');
  expect(body).not.toMatch(/RED_BAG|GREEN_SCARF/);
  expect(observation).toHaveBeenCalledTimes(Number(quickEnabled) + 1);
  expect(calls).toHaveBeenCalledTimes(Number(quickEnabled) + 1);
  await requests.quick([line('再看看')], signal);
  expect(calls.mock.calls.at(-1)![1].body).toContain('GREEN_SCARF');
});

it('does not invent an assistant prefill when quick generation has failed', async () => {
  vi.spyOn(palace, 'injectMemoryPalace').mockResolvedValue({} as any);
  const requests = createCompanionRequests(context(char('quick-failed')));
  const payload = await requests.prepare([line('A')], Promise.resolve(''), new AbortController().signal);
  expect(payload.fullMessages.some(message => message.role === 'assistant' && !message.content.trim())).toBe(false);
});

it('keeps quick history bounded after lengthy continuations without truncating the current question', () => {
  const current = '当前问题'.repeat(500);
  const request = ContextBuilder.buildCompanionQuickRequest({ char: char('bounded'), user: { name: 'U' } as any,
    style: '语气', scene: '现场', history: [
      ...Array.from({ length: 23 }, (_, index) => ({ role: 'assistant' as const, content: '长回复'.repeat(4000) + '[' + index + ']' })),
      { role: 'user', content: current },
    ] });
  expect(request).toHaveLength(21); // system + 19 earlier messages + the complete current question
  expect(request[1].content).toMatch(/\[4\]$/);
  expect(request.at(-1)?.content).toBe(current);
  expect(request.slice(1, -1).every(message => message.content.length === 181)).toBe(true);
});

it('quick never recalls; full waits for a once, shares the route and scans worldbooks after a arrives', async () => {
  const character = char('companion-route');
  const depthEntry = character.mountedWorldbooks[0];
  character.mountedWorldbooks = [
    { ...depthEntry, scenes: ['offline.outing'] },
    ...['offline.call', 'offline.companion', 'offline.date', 'chat.private'].map(scene => ({
      ...depthEntry, id: scene, content: '其他场景标记 ' + scene, scenes: [scene],
    })),
  ];
  const calls = vi.spyOn(api, 'safeFetchJson').mockResolvedValue({ choices: [{ message: { content: '短答关键词' } }] });
  const recall = vi.spyOn(palace, 'injectMemoryPalace').mockImplementation(async c => { c.memoryPalaceInjection = '本轮召回'; return {} as any; });
  const debug = new CompanionDebugStore();
  const requests = createCompanionRequests({ ...context(character), debug });
  const signal = new AbortController().signal;
  debug.start(signal, 'A');
  const quick = requests.quick([line('A')], signal);
  expect(recall).not.toHaveBeenCalled();
  const payload = await requests.prepare([line('A')], quick, signal);
  await requests.full(payload, signal);
  expect(recall).toHaveBeenCalledOnce();
  const quickBody = JSON.parse(calls.mock.calls[0][1].body as string);
  expect(JSON.stringify(quickBody)).toContain('轻量语气');
  expect(JSON.stringify(quickBody)).not.toMatch(/完整人设标记|过期召回|本轮召回|世界书深度标记/);
  const long = JSON.stringify(payload.fullMessages);
  expect(long).toContain('完整人设标记'); expect(long).toContain('本轮召回'); expect(long).not.toContain('过期召回');
  expect(long.match(/短答关键词/g)).toHaveLength(1);
  expect(long.match(/世界书深度标记/g)).toHaveLength(1);
  expect(calls.mock.calls[1][1].body).not.toContain('其他场景标记');
  expect(payload.fullMessages.findIndex(message => String(message.content).includes('世界书深度标记')))
    .toBeLessThan(payload.fullMessages.findIndex(message => message.content === '短答关键词'));
  for (const [url, init, , , meta] of calls.mock.calls) {
    expect(url).toBe('https://character.example/v1/chat/completions');
    expect((init.headers as any).Authorization).toBe('Bearer character-key');
    expect(JSON.parse(init.body as string).model).toBe('same-model'); expect(meta?.appId).toBe('companion');
  }
  expect(isChatConversationEntry('companion')).toBe(true);
  expect(character.memoryPalaceInjection).toBe('过期召回');
  const recorded = debug.getSnapshot()[0];
  expect(recorded.requests.quick?.body).toBe(calls.mock.calls[0][1].body);
  expect(recorded.requests.full?.body).toBe(calls.mock.calls[1][1].body);
  expect(recorded.stages.memory?.end).toBeLessThanOrEqual(recorded.stages.prompt!.start);
  expect(recorded.requests.quick?.firstDelta).toBeUndefined();
  expect(JSON.stringify(recorded)).not.toMatch(/character-key|global-key|character\.example/);
});

it('reports a skipped recall and real first content event without changing request messages', async () => {
  vi.spyOn(palace, 'injectMemoryPalace').mockResolvedValue({ outcome: 'skipped_palace_disabled' } as any);
  const calls = vi.spyOn(api, 'safeFetchJson').mockImplementation(async (_url, _init, _retries, _timeout, _meta, hooks) => {
    hooks?.onFirstDelta?.(); return { choices: [{ message: { content: 'a' } }] };
  });
  const debug = new CompanionDebugStore(), signal = new AbortController().signal;
  const requests = createCompanionRequests({ ...context(char('skip-debug')), debug });
  debug.start(signal, 'A');
  await requests.prepare([line('A')], requests.quick([line('A')], signal), signal);
  const turn = debug.getSnapshot()[0];
  expect(turn.stages.memory).toMatchObject({ status: 'skipped', note: '未开启记忆宫殿' });
  expect(turn.requests.quick?.firstDelta).toBeGreaterThanOrEqual(turn.requests.quick!.submitted);
  expect(turn.requests.full).toBeUndefined(); expect(calls).toHaveBeenCalledOnce();
});

it.each(['manual', 'adaptive'])('respects %s range and passes exactly the selected rows to recall', async mode => {
  const character = { ...char('companion-range-' + mode), contextRangeMode: mode, autoArchiveEnabled: mode === 'adaptive' };
  const saved: number[] = [];
  for (let i = 0; i < 230; i++) saved.push(await DB.saveMessage({ charId: character.id, role: 'user', type: 'text', content: `历史编号${i}结束`, timestamp: Date.now() - 100000 + i }));
  localStorage.setItem('mp_lastMsgId_' + character.id, String(saved[5]));
  const recall = vi.spyOn(palace, 'injectMemoryPalace').mockResolvedValue({} as any);
  const requests = createCompanionRequests(context(character));
  await requests.saveLine(line('当前A'));
  const payload = await requests.prepare([line('当前A')], Promise.resolve('短答'), new AbortController().signal);
  const text = JSON.stringify(payload.fullMessages);
  expect(text).not.toContain('历史编号5结束');
  expect(text).toContain('历史编号229结束');
  expect(text.includes('历史编号6结束')).toBe(mode === 'adaptive');
  expect(recall.mock.calls[0][1]!.length).toBe(mode === 'adaptive' ? 225 : 10);
  expect(recall.mock.calls[0][1]!.at(-1)?.content).toBe('当前A');
  expect(text.match(/当前A/g)).toHaveLength(1);
});

it('round-trips walking turns through chat, date and backup using the same real message IDs', async () => {
  const character = { ...char('companion-shared-transcript'), memoryPalaceEnabled: false };
  await DB.saveCharacter(character);
  await DB.saveMessage({ charId: character.id, role: 'assistant', type: 'text', content: '见面时约了来逛花市', metadata: { source: 'date' } });
  const calls = vi.spyOn(api, 'safeFetchJson')
    .mockResolvedValueOnce({ choices: [{ message: { content: '我看见了。' } }] })
    .mockResolvedValueOnce({ choices: [{ message: { content: '那盆白花要带回去吗？' } }] });
  const requests = createCompanionRequests(context(character));
  const session = new CompanionSession({ ...requests, play: async (text, _signal, heard) => heard(text), change() {}, error: err => { throw err; } });
  await session.send('你看这盆花。', true); await session.flushHistory();
  const prompt = JSON.parse(String(calls.mock.calls[1][1].body)).messages;
  for (const phrase of ['你看这盆花。', '我看见了。', '见面时约了来逛花市']) expect(JSON.stringify(prompt).split(phrase)).toHaveLength(2);
  const messages = (await loadCharacterContextRange(character)).messages;
  expect(messages.map(row => row.content)).toEqual(['见面时约了来逛花市', '你看这盆花。', '我看见了。', '那盆白花要带回去吗？']);
  expect(await loadCharacterContextMessages(character)).toEqual(messages);
  expect(new Set(messages.map(row => row.id)).size).toBe(4);
  const backup = await readLegacyFullData();
  const exported = backup.messages!.filter(row => row.charId === character.id);
  expect(exported.map(row => row.id)).toEqual(messages.map(row => row.id));
  for (const row of exported) await DB.deleteMessage(row.id);
  await DB.importFullData({ messages: exported } as any);
  expect((await loadCharacterContextMessages(character)).map(row => [row.id, row.content])).toEqual(messages.map(row => [row.id, row.content]));
});

it.each([true, false])('preserves the selected API transport setting for both requests: %s', async stream => {
  vi.spyOn(palace, 'injectMemoryPalace').mockResolvedValue({} as any);
  const calls = vi.spyOn(api, 'safeFetchJson').mockResolvedValue({ choices: [{ message: { content: '短答关键词' } }] });
  const ctx = context(char('stream-setting-' + stream));
  ctx.api.stream = stream;
  const requests = createCompanionRequests(ctx);
  const signal = new AbortController().signal;
  const quick = requests.quick([line('A')], signal);
  await requests.full(await requests.prepare([line('A')], quick, signal), signal);
  expect(calls.mock.calls.map(call => JSON.parse(String(call[1].body)).stream)).toEqual([stream, stream]);
  expect(ctx.api.stream).toBe(stream);
  expect(JSON.parse(String(calls.mock.calls[1][1].body)).messages.at(-1).role).toBe('user');
});

it('observes headers and first text from the real streaming parser before a′ has completed', async () => {
  vi.spyOn(palace, 'injectMemoryPalace').mockResolvedValue({} as any);
  const debug = new CompanionDebugStore(), signal = new AbortController().signal;
  const trace = debug.start(signal, 'A');
  let finish!: () => void, firstText!: () => void;
  const first = new Promise<void>(resolve => { firstText = resolve; });
  const seenFirst = vi.spyOn(trace, 'firstDelta').mockImplementation(phase => {
    // Keep actual trace mutation while signalling the test after the first chunk.
    Object.getPrototypeOf(trace).firstDelta.call(trace, phase);
    firstText();
  });
  const transport = vi.spyOn(globalThis, 'fetch').mockImplementation(async (_url, init) => {
    expect(JSON.parse(String(init!.body)).stream).toBe(true);
    return new Response(new ReadableStream({ start(controller) {
      controller.enqueue(new TextEncoder().encode('data: {"choices":[{"delta":{"content":"我记得"}}]}\n\n'));
      finish = () => {
        controller.enqueue(new TextEncoder().encode('data: {"choices":[{"delta":{"content":"你的偏好。"},"finish_reason":"stop"}]}\n\n'));
        controller.close();
      };
    } }), { headers: { 'content-type': 'text/event-stream' } });
  });
  const ctx = context(char('real-stream')); ctx.api.stream = true;
  const requests = createCompanionRequests({ ...ctx, debug });
  const payload = await requests.prepare([line('A')], Promise.resolve('短答关键词'), signal);
  const result = requests.full(payload, signal);
  await first;
  expect(debug.getSnapshot()[0].requests.full?.headers).toMatchObject({ status: 200, streaming: true });
  expect(debug.getSnapshot()[0].requests.full?.firstDelta).toBeDefined();
  expect(debug.getSnapshot()[0].requests.full?.response).toBeUndefined();
  finish(); expect(await result).toBe('我记得你的偏好。');
  expect(seenFirst).toHaveBeenCalledOnce(); expect(transport).toHaveBeenCalledOnce();
});

it('records an actual 524 without retrying generation or claiming the connection produced text', async () => {
  const debug = new CompanionDebugStore(), signal = new AbortController().signal;
  debug.start(signal, 'A');
  const transport = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(
    '{"error":{"message":"openai_error"}}', { status: 524, headers: { 'content-type': 'application/json' } }));
  const requests = createCompanionRequests({ ...context(char('timeout')), debug });
  await expect(requests.full({ fullMessages: [{ role: 'user', content: 'A' }] } as any, signal)).rejects.toThrow('524');
  expect(debug.getSnapshot()[0].requests.full?.headers?.status).toBe(524);
  expect(debug.getSnapshot()[0].requests.full?.firstDelta).toBeUndefined();
  expect(debug.getSnapshot()[0].stages.full_request?.status).toBe('error');
  expect(transport).toHaveBeenCalledOnce();
});

it('uses the active role camera format for each outgoing request when switching modes mid-turn', async () => {
  const character = char('camera-format');
  character.sprites = { normal: 'normal', happy: 'happy', chibi: 'chibi' };
  let view: RoleCameraView = 'date';
  const calls = vi.spyOn(api, 'safeFetchJson').mockResolvedValue({ choices: [{ message: { content: '嗯' } }] });
  vi.spyOn(palace, 'injectMemoryPalace').mockResolvedValue({} as any);
  const requests = createCompanionRequests({ ...context(character), replyFormat: () => roleCameraReplyFormat(view, character) });
  const signal = new AbortController().signal;
  const quick = requests.quick([line('试试')], signal, 'en');
  const payload = await requests.prepare([line('试试')], quick, signal);
  view = 'chibi';
  await requests.full(payload, signal, true, 'en');
  const [first, second] = calls.mock.calls.map(call => JSON.parse(call[1].body as string).messages);
  expect(first[0].content).toContain('English');
  expect(first[0].content).toContain('<语音>');
  expect(second.at(-1).content).toContain('语音语种翻译');
  expect(first[0].content).toContain('emotion=happy');
  expect(first[0].content).not.toContain('emotion=angry');
  expect(second.at(-1).content).toContain('固定 Chibi');
  expect(second.at(-1).content).not.toContain('[[AVATAR');
  expect(roleCameraReplyFormat('off', character)).not.toContain('[[AVATAR');
  character.videoAvatar = { format: 'live2d', actions: [
    { id: 'wave', permission: 'ai' }, { id: 'outfit', permission: 'ai', wardrobe: true }, { id: 'manual', permission: 'manual' },
  ] };
  const dynamic = roleCameraReplyFormat('model', character);
  expect(dynamic).toContain('wave'); expect(dynamic).not.toMatch(/outfit|manual/);
  character.videoAvatar.actions[0].name = '挥手';
  expect(companionPerformanceFormat('model', character, true)).toContain('wave: 挥手');
  expect(companionPerformanceFormat('model', character, true)).not.toMatch(/outfit|manual/);
  expect(companionPerformanceFormat('model', character, false)).not.toContain('AVATAR');
  expect(companionPerformanceFormat('date', character, true)).toContain('emotion=happy');
  expect(companionPerformanceFormat('chibi', character, true)).not.toContain('AVATAR');
});
