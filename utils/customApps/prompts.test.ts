import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PROMPT_TIMEOUT_MS } from './limits';
import { createCustomAppHost } from './hostApi';
import { REJECTED_WRITE_PILL_MS, answerCustomAppPrompt, backCustomAppPrompt, canJudgeCustomAppWrite, closeCustomAppWriteReport, createCustomAppPromptUi, dismissCustomAppModelFailure, getCustomAppPromptsSnapshot, openCustomAppWriteReport, setCustomAppWriteJudgeExpanded, startCustomAppWriteJudge, type CustomAppWriteJudge } from './prompts';
import { HostApiError, ModelOutputTruncatedError } from './protocol';
import type { CustomAppManifest, CustomAppWritePurpose } from './types';

const app = { id: 'test.app', name: '测试', icon: '' };
const purpose = { id: 'ask', label: '回答问题', trigger: 'user' as const };
const pick = { bundle: [], required: false };
const pending = () => getCustomAppPromptsSnapshot().prompts;

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

describe('自定义 App 的确认', () => {
  it('发起后进待答列表，答了就出列并拿到答复', async () => {
    const ui = createCustomAppPromptUi(app, vi.fn());
    const answer = ui.confirmModel({ purpose, characterId: 'c1' });
    expect(pending()).toMatchObject([{ app, prompt: { kind: 'model', purpose, characterId: 'c1' } }]);
    answerCustomAppPrompt(pending()[0] as never, 'session');
    await expect(answer).resolves.toBe('session');
    expect(pending()).toEqual([]);
    ui.dispose();
  });

  it('调模型的确认没人点，超时算拒绝', async () => {
    const ui = createCustomAppPromptUi(app, vi.fn());
    const answer = ui.confirmModel({ purpose });
    vi.advanceTimersByTime(PROMPT_TIMEOUT_MS);
    await expect(answer).resolves.toBe('timeout');
    expect(pending()).toEqual([]);
    ui.dispose();
  });

  it('弹窗类的确认不超时', () => {
    const ui = createCustomAppPromptUi(app, vi.fn());
    void ui.confirmGrant({ permission: 'user.profile' }, false);
    void ui.pickCharacter(pick);
    vi.advanceTimersByTime(PROMPT_TIMEOUT_MS * 10);
    expect(pending()).toHaveLength(2);
    ui.dispose();
  });

  it('App 关掉时没答的全部按拒绝结算，之后再发起的直接拒绝', async () => {
    const ui = createCustomAppPromptUi(app, vi.fn());
    const write = { purpose: { id: 'say', label: '替你说一句', target: 'chat.text' as const, as: 'user' as const, trigger: 'user' as const }, items: [{ characterId: 'c1', text: '嗨' }], canSkip: false };
    const answers = [
      ui.pickCharacter(pick), ui.confirmGrant({ permission: 'user.profile' }, true), ui.confirmModel({ purpose }), ui.confirmWrite(write), ui.confirmOverLimit('rate', 'chat'), ui.pickImage(),
      ui.askNetworkSecret({ id: 'key', label: 'Key', host: 'a.example.com' }), ui.confirmNetworkHost('a.example.com'), ui.confirmNetworkRequest({ label: '发一条', preview: { method: 'GET', url: 'https://a.example.com/', headers: [] } }),
      ui.pickCharacters({ bundle: [], offer: [] }),
    ];
    const stale = pending()[0];
    ui.dispose();
    // 写入和联网单记成 dismissed：宿主照拒绝处理，只在统计上和用户点的拒绝分开；选图弹窗按取消，给 null
    await expect(Promise.all(answers)).resolves.toEqual([null, false, 'deny', 'dismissed', false, null, null, 'dismissed', 'dismissed', null]);
    expect(pending()).toEqual([]);
    await expect(ui.confirmModel({ purpose })).resolves.toBe('deny');
    // 关掉之后界面上残留的点击不起作用
    answerCustomAppPrompt(stale as never, 'c1');
    expect(pending()).toEqual([]);
  });

  it('一个 App 关掉不影响另一个 App 的确认', () => {
    const first = createCustomAppPromptUi(app, vi.fn());
    const second = createCustomAppPromptUi({ ...app, id: 'other.app' }, vi.fn());
    void first.confirmModel({ purpose });
    void second.confirmModel({ purpose });
    first.dispose();
    expect(pending()).toMatchObject([{ app: { id: 'other.app' } }]);
    second.dispose();
  });

  it('调模型期间指示亮着，结束后再亮几秒；App 关掉时熄灭计时照常走', () => {
    const ui = createCustomAppPromptUi(app, vi.fn());
    ui.setModelBusy(true);
    expect(getCustomAppPromptsSnapshot().modelActive).toBe(true);
    ui.setModelBusy(false);
    expect(getCustomAppPromptsSnapshot().modelActive).toBe(true);
    vi.advanceTimersByTime(3_000);
    expect(getCustomAppPromptsSnapshot().modelActive).toBe(false);
    ui.setModelBusy(true);
    ui.dispose();
    vi.advanceTimersByTime(3_000);
    expect(getCustomAppPromptsSnapshot().modelActive).toBe(false);
  });

  it('调模型失败的原因写给用户看，不带原始报错；再次调模型、App 关掉或用户关闭后消失', () => {
    const shown = () => getCustomAppPromptsSnapshot().modelFailure;
    const ui = createCustomAppPromptUi(app, vi.fn());
    const fail = () => ui.notifyModelFailed('chat', new HostApiError('model_failed', { cause: new Error('API Error 401: key sk-secret of someone') }));
    fail();
    expect(shown()).toMatchObject({ app: { name: '测试' }, modelKind: 'chat', failure: { title: 'API 请求失败' } });
    expect(JSON.stringify(shown())).not.toContain('sk-secret');
    ui.setModelBusy(true);
    expect(shown()).toBeUndefined();
    ui.setModelBusy(false);
    fail();
    dismissCustomAppModelFailure();
    expect(shown()).toBeUndefined();
    ui.notifyModelFailed('chat', new HostApiError('character_not_granted'));
    expect(shown()).toBeUndefined();
    fail();
    ui.dispose();
    expect(shown()).toBeUndefined();
    vi.advanceTimersByTime(3_000);
  });

  it('自动触发的次数用完时提示里写明是哪个 App、哪种调用', () => {
    const notify = vi.fn();
    const ui = createCustomAppPromptUi(app, notify);
    ui.notifyAutoLimit('chat');
    ui.notifyAutoLimit('speech');
    expect(notify.mock.calls).toEqual([['「测试」今天自动调用模型的次数已用完'], ['「测试」今天自动合成语音的次数已用完']]);
    ui.dispose();
  });

  it('选图弹窗不超时；按返回等于取消，给 null', async () => {
    const ui = createCustomAppPromptUi(app, vi.fn());
    const picked = ui.pickImage();
    vi.advanceTimersByTime(PROMPT_TIMEOUT_MS * 10);
    expect(pending()).toMatchObject([{ prompt: { kind: 'image' } }]);
    backCustomAppPrompt(pending()[0]);
    await expect(picked).resolves.toBeNull();
    const many = ui.pickCharacters({ bundle: [], offer: ['chat.read'] });
    backCustomAppPrompt(pending()[0]);
    await expect(many).resolves.toBeNull();
    ui.dispose();
  });
});

describe('写入确认上的「让 AI 判断」', () => {
  const write = { purpose: { id: 'say', label: '替你说一句', target: 'chat.text' as const, as: 'user' as const, trigger: 'user' as const }, items: [{ characterId: 'c1', text: '嗨' }], canSkip: false };
  /** 判断请求由测试手动结束；signal 记下来看有没有被中止。 */
  const judge = (available = true) => {
    const runs: { resolve(text: string): void; reject(error: Error): void; signal: AbortSignal }[] = [];
    const impl: CustomAppWriteJudge = {
      available: () => available,
      run: (_request, signal) => new Promise<string>((resolve, reject) => { runs.push({ resolve, reject, signal }); }),
    };
    return { impl, runs };
  };
  const flush = () => vi.advanceTimersByTimeAsync(0);

  it('没配可用接口或没接判断时不显示按钮', () => {
    const off = createCustomAppPromptUi(app, vi.fn(), judge(false).impl);
    void off.confirmWrite(write);
    expect(canJudgeCustomAppWrite(pending()[0])).toBe(false);
    off.dispose();
    const none = createCustomAppPromptUi(app, vi.fn());
    void none.confirmWrite(write);
    expect(canJudgeCustomAppWrite(pending()[0])).toBe(false);
    none.dispose();
  });

  it('判断中这条确认一直挂着、不超时；判断完回到可决定状态，结果留在确认上', async () => {
    const { impl, runs } = judge();
    const ui = createCustomAppPromptUi(app, vi.fn(), impl);
    const answer = ui.confirmWrite(write);
    expect(canJudgeCustomAppWrite(pending()[0])).toBe(true);
    startCustomAppWriteJudge(pending()[0]);
    await flush();
    expect(pending()[0].judge).toEqual({ state: 'running' });
    expect(canJudgeCustomAppWrite(pending()[0])).toBe(false);
    vi.advanceTimersByTime(PROMPT_TIMEOUT_MS * 10);
    expect(pending()).toHaveLength(1);
    // 不算这个 App 在调模型
    expect(getCustomAppPromptsSnapshot().modelActive).toBe(false);
    runs[0].resolve('结论：看起来正常');
    await flush();
    expect(pending()[0].judge).toEqual({ state: 'done', text: '结论：看起来正常' });
    expect(canJudgeCustomAppWrite(pending()[0])).toBe(true);
    answerCustomAppPrompt(pending()[0] as never, 'allow');
    await expect(answer).resolves.toBe('allow');
    ui.dispose();
  });

  it('请求失败或空回复算判断失败，可以再点一次', async () => {
    const { impl, runs } = judge();
    const ui = createCustomAppPromptUi(app, vi.fn(), impl);
    void ui.confirmWrite(write);
    startCustomAppWriteJudge(pending()[0]);
    await flush();
    runs[0].reject(new HostApiError('model_failed', { cause: new TypeError('Failed to fetch') }));
    await flush();
    expect(pending()[0].judge).toMatchObject({ state: 'failed', failure: { title: 'API 请求失败' } });
    startCustomAppWriteJudge(pending()[0]);
    await flush();
    runs[1].resolve('   ');
    await flush();
    expect(pending()[0].judge).toEqual({ state: 'failed' });
    expect(canJudgeCustomAppWrite(pending()[0])).toBe(true);
    ui.dispose();
  });

  it('判断中点胶囊展开：请求不中止，仍在判断中、不能再发起，判断完原地换成结论', async () => {
    const { impl, runs } = judge();
    const ui = createCustomAppPromptUi(app, vi.fn(), impl);
    void ui.confirmWrite(write);
    startCustomAppWriteJudge(pending()[0]);
    await flush();
    setCustomAppWriteJudgeExpanded(pending()[0], true);
    expect(runs[0].signal.aborted).toBe(false);
    expect(pending()[0].judge).toEqual({ state: 'running', expanded: true });
    expect(canJudgeCustomAppWrite(pending()[0])).toBe(false);
    startCustomAppWriteJudge(pending()[0]);
    await flush();
    expect(runs).toHaveLength(1);
    runs[0].resolve('结论：看起来正常');
    await flush();
    expect(pending()[0].judge).toEqual({ state: 'done', text: '结论：看起来正常' });
    ui.dispose();
  });

  it('展开着判断失败：原地换成判断失败，可以再点；空回复因为输出上限被截断的单独标出', async () => {
    const { impl, runs } = judge();
    const ui = createCustomAppPromptUi(app, vi.fn(), impl);
    void ui.confirmWrite(write);
    startCustomAppWriteJudge(pending()[0]);
    await flush();
    setCustomAppWriteJudgeExpanded(pending()[0], true);
    runs[0].reject(new ModelOutputTruncatedError());
    await flush();
    expect(pending()[0].judge).toEqual({ state: 'failed', truncated: true });
    expect(canJudgeCustomAppWrite(pending()[0])).toBe(true);
    startCustomAppWriteJudge(pending()[0]);
    await flush();
    // 新的一次判断从收起的胶囊开始
    expect(pending()[0].judge).toEqual({ state: 'running' });
    runs[1].reject(new Error('model_failed'));
    await flush();
    expect(pending()[0].judge).toMatchObject({ state: 'failed', failure: expect.anything() });
    ui.dispose();
  });

  it('展开后收起：回到胶囊，请求照常跑，判断完确认框自己回来', async () => {
    const { impl, runs } = judge();
    const ui = createCustomAppPromptUi(app, vi.fn(), impl);
    void ui.confirmWrite(write);
    startCustomAppWriteJudge(pending()[0]);
    await flush();
    setCustomAppWriteJudgeExpanded(pending()[0], true);
    setCustomAppWriteJudgeExpanded(pending()[0], false);
    expect(pending()[0].judge).toEqual({ state: 'running' });
    expect(runs[0].signal.aborted).toBe(false);
    runs[0].resolve('看起来正常');
    await flush();
    expect(pending()[0].judge).toEqual({ state: 'done', text: '看起来正常' });
    // 没在判断时展开、收起不起作用
    setCustomAppWriteJudgeExpanded(pending()[0], true);
    expect(pending()[0].judge).toEqual({ state: 'done', text: '看起来正常' });
    ui.dispose();
  });

  it('展开着不等结果直接答复：这时才中止请求，按答复结算，晚到的结果不起作用', async () => {
    const { impl, runs } = judge();
    const ui = createCustomAppPromptUi(app, vi.fn(), impl);
    const denied = ui.confirmWrite(write);
    startCustomAppWriteJudge(pending()[0]);
    await flush();
    setCustomAppWriteJudgeExpanded(pending()[0], true);
    answerCustomAppPrompt(pending()[0] as never, 'deny');
    await expect(denied).resolves.toBe('deny');
    expect(runs[0].signal.aborted).toBe(true);
    runs[0].resolve('晚到的结论');
    await flush();
    expect(pending()).toEqual([]);

    const allowed = ui.confirmWrite(write);
    startCustomAppWriteJudge(pending()[0]);
    await flush();
    setCustomAppWriteJudgeExpanded(pending()[0], true);
    answerCustomAppPrompt(pending()[0] as never, 'allow');
    await expect(allowed).resolves.toBe('allow');
    expect(runs[1].signal.aborted).toBe(true);
    ui.dispose();
  });

  it('返回键：判断中是收起、请求照常跑；没在判断时是拒绝', async () => {
    const { impl, runs } = judge();
    const ui = createCustomAppPromptUi(app, vi.fn(), impl);
    const answer = ui.confirmWrite(write);
    startCustomAppWriteJudge(pending()[0]);
    await flush();
    setCustomAppWriteJudgeExpanded(pending()[0], true);
    backCustomAppPrompt(pending()[0]);
    expect(pending()[0].judge).toEqual({ state: 'running' });
    expect(runs[0].signal.aborted).toBe(false);
    runs[0].resolve('看起来正常');
    await flush();
    backCustomAppPrompt(pending()[0]);
    await expect(answer).resolves.toBe('deny');
    // 别的确认照旧是取消 / 拒绝
    const picked = ui.pickCharacter(pick);
    backCustomAppPrompt(pending()[0]);
    await expect(picked).resolves.toBeNull();
    ui.dispose();
  });

  it('展开着的判断仍占着队伍最前面，后面的确认照原样排着', async () => {
    const { impl } = judge();
    const ui = createCustomAppPromptUi(app, vi.fn(), impl);
    void ui.confirmWrite(write);
    void ui.confirmGrant({ permission: 'user.profile' }, false);
    void ui.confirmWrite({ ...write, items: [{ characterId: 'c1', text: '第二条' }] });
    const first = pending()[0].id;
    startCustomAppWriteJudge(pending()[0]);
    await flush();
    setCustomAppWriteJudgeExpanded(pending()[0], true);
    setCustomAppWriteJudgeExpanded(pending()[0], false);
    setCustomAppWriteJudgeExpanded(pending()[0], true);
    expect(pending().map((item) => item.id)[0]).toBe(first);
    expect(pending().map((item) => item.prompt.kind)).toEqual(['write', 'grant', 'write']);
    ui.dispose();
  });

  it('一次只跑一个判断', async () => {
    const { impl, runs } = judge();
    const ui = createCustomAppPromptUi(app, vi.fn(), impl);
    void ui.confirmWrite(write);
    void ui.confirmWrite({ ...write, items: [{ characterId: 'c1', text: '第二条' }] });
    startCustomAppWriteJudge(pending()[0]);
    startCustomAppWriteJudge(pending()[1]);
    await flush();
    expect(runs).toHaveLength(1);
    expect(pending()[1].judge).toBeUndefined();
    ui.dispose();
  });

  it('App 关掉时请求中止，这次确认按拒绝结算', async () => {
    const { impl, runs } = judge();
    const ui = createCustomAppPromptUi(app, vi.fn(), impl);
    const answer = ui.confirmWrite(write);
    startCustomAppWriteJudge(pending()[0]);
    await flush();
    ui.dispose();
    await expect(answer).resolves.toBe('dismissed');
    expect(runs[0].signal.aborted).toBe(true);
    expect(pending()).toEqual([]);
    runs[0].resolve('晚到的结论');
    await flush();
    expect(pending()).toEqual([]);
  });

  it('判断不计入这个 App 的调模型次数，也不亮调模型指示', async () => {
    const { impl, runs } = judge();
    const ui = createCustomAppPromptUi(app, vi.fn(), impl);
    const setModelBusy = vi.spyOn(ui, 'setModelBusy');
    const manifest: CustomAppManifest = {
      id: 'test.app', name: '测试', version: '1', author: '小明', description: '', api: 1,
      permissions: ['characters', 'write'],
      modelPurposes: [],
      writePurposes: [{ id: 'say', label: '替你说一句', target: 'chat.text', as: 'user', trigger: 'user' }],
    };
    const usage = { get: vi.fn(() => ({ auto: 0, user: 0 })), add: vi.fn() };
    const data = { character: vi.fn(), userProfile: vi.fn(), recentChat: vi.fn(), recallMemory: vi.fn(), dailyMemories: vi.fn(), monthlyMemories: vi.fn(), impression: vi.fn(), worldbookEntries: vi.fn(), ownWorldbookEntries: vi.fn(), anniversaries: vi.fn(), hasModelApi: vi.fn(() => true), generate: vi.fn(), hasVisionApi: vi.fn(() => true), describeImage: vi.fn(), canSpeak: vi.fn(() => true), synthesizeSpeech: vi.fn(), checkWrite: vi.fn(async () => {}), write: vi.fn(async () => 'w1') };
    const host = createCustomAppHost({
      manifest, source: 'file', grants: { characters: ['c1'] }, saveGrants: async () => {}, storage: { call: vi.fn() }, data, ui, usage,
    });
    const written = host.call('write', ['say', { character: 'c1', text: '嗨' }], { tap: false, taps: 1 });
    await flush();
    startCustomAppWriteJudge(pending()[0]);
    await flush();
    runs[0].resolve('看起来正常');
    await flush();
    answerCustomAppPrompt(pending()[0] as never, 'allow');
    await expect(written).resolves.toEqual({ id: 'w1' });
    expect(usage.add).not.toHaveBeenCalled();
    expect(data.generate).not.toHaveBeenCalled();
    expect(setModelBusy).not.toHaveBeenCalled();
    expect(getCustomAppPromptsSnapshot().modelActive).toBe(false);
    ui.dispose();
  });
});

describe('拒绝写入后的举报胶囊', () => {
  const sayPurpose = { id: 'say', label: '替你说一句', target: 'chat.text' as const, as: 'user' as const, trigger: 'user' as const };
  const notePurpose = { id: 'note', label: '记一笔', target: 'memory.daily' as const, trigger: 'auto' as const };
  const write = (purpose: CustomAppWritePurpose = sayPurpose, text = '嗨') => ({ purpose, items: [{ characterId: 'c1', text }], canSkip: false });
  const snap = () => getCustomAppPromptsSnapshot();

  it('用户拒绝后出胶囊，带着入口和内容原文，几秒后自己消失', async () => {
    const ui = createCustomAppPromptUi(app, vi.fn());
    const answer = ui.confirmWrite(write());
    answerCustomAppPrompt(pending()[0] as never, 'deny');
    await expect(answer).resolves.toBe('deny');
    expect(snap().rejectedWrite).toMatchObject({ app, purpose: sayPurpose, text: '嗨' });
    vi.advanceTimersByTime(REJECTED_WRITE_PILL_MS);
    expect(snap().rejectedWrite).toBeUndefined();
    ui.dispose();
  });

  it('一次写几笔的被拒：内容逐笔列出，标着第几笔', () => {
    const ui = createCustomAppPromptUi(app, vi.fn());
    void ui.confirmWrite({ ...write(), items: [{ characterId: 'c1', text: '甲' }, { characterId: 'c2', text: '乙' }] });
    answerCustomAppPrompt(pending()[0] as never, 'deny');
    expect(getCustomAppPromptsSnapshot().rejectedWrite?.text).toBe('【第 1 笔，共 2 笔】\n甲\n\n【第 2 笔，共 2 笔】\n乙');
    ui.dispose();
  });

  it('允许不出胶囊；同一个入口每次运行最多出一次，别的入口照出', () => {
    const ui = createCustomAppPromptUi(app, vi.fn());
    void ui.confirmWrite(write());
    answerCustomAppPrompt(pending()[0] as never, 'allow');
    expect(snap().rejectedWrite).toBeUndefined();

    void ui.confirmWrite(write());
    answerCustomAppPrompt(pending()[0] as never, 'deny');
    expect(snap().rejectedWrite?.purpose.id).toBe('say');
    vi.advanceTimersByTime(REJECTED_WRITE_PILL_MS);

    void ui.confirmWrite(write());
    answerCustomAppPrompt(pending()[0] as never, 'deny');
    expect(snap().rejectedWrite).toBeUndefined();

    void ui.confirmWrite(write(notePurpose, '今天'));
    answerCustomAppPrompt(pending()[0] as never, 'deny');
    expect(snap().rejectedWrite?.purpose.id).toBe('note');
    ui.dispose();

    // 下一次运行重新算
    const again = createCustomAppPromptUi(app, vi.fn());
    void again.confirmWrite(write());
    answerCustomAppPrompt(pending()[0] as never, 'deny');
    expect(snap().rejectedWrite?.purpose.id).toBe('say');
    again.dispose();
  });

  it('App 关掉时的结算不出胶囊，已有的胶囊和举报面板一起收掉', () => {
    const ui = createCustomAppPromptUi(app, vi.fn());
    void ui.confirmWrite(write());
    ui.dispose();
    expect(snap().rejectedWrite).toBeUndefined();

    const second = createCustomAppPromptUi(app, vi.fn());
    void second.confirmWrite(write());
    answerCustomAppPrompt(pending()[0] as never, 'deny');
    openCustomAppWriteReport(snap().rejectedWrite!);
    expect(snap().rejectedWrite).toBeUndefined();
    expect(snap().reportWrite).toMatchObject({ purpose: sayPurpose, text: '嗨' });
    second.dispose();
    expect(snap().reportWrite).toBeUndefined();
  });

  it('关掉举报面板', () => {
    const ui = createCustomAppPromptUi(app, vi.fn());
    void ui.confirmWrite(write());
    answerCustomAppPrompt(pending()[0] as never, 'deny');
    openCustomAppWriteReport(snap().rejectedWrite!);
    closeCustomAppWriteReport();
    expect(snap().reportWrite).toBeUndefined();
    ui.dispose();
  });
});

describe('判断和举报胶囊交给使用统计的经过', () => {
  const write = { purpose: { id: 'say', label: '替你说一句', target: 'chat.text' as const, as: 'user' as const, trigger: 'user' as const }, items: [{ characterId: 'c1', text: '嗨' }], canSkip: false };
  const flush = () => vi.advanceTimersByTimeAsync(0);
  const setup = () => {
    const runs: { resolve(text: string): void; reject(error: Error): void }[] = [];
    const impl: CustomAppWriteJudge = { available: () => true, run: () => new Promise<string>((resolve, reject) => { runs.push({ resolve, reject }); }) };
    const track = vi.fn();
    return { ui: createCustomAppPromptUi(app, vi.fn(), impl, track), runs, track };
  };

  it('判断完成或失败各报一条，之后用户的答复按最后一次判断的结果报', async () => {
    const { ui, runs, track } = setup();
    void ui.confirmWrite(write);
    startCustomAppWriteJudge(pending()[0]);
    await flush();
    runs[0].reject(new Error('x'));
    await flush();
    startCustomAppWriteJudge(pending()[0]);
    await flush();
    runs[1].resolve('看起来正常');
    await flush();
    answerCustomAppPrompt(pending()[0] as never, 'always');
    expect(track.mock.calls.map(([event]) => event)).toEqual([
      { type: 'write-judge', target: 'chat.text', result: 'failed' },
      { type: 'write-judge', target: 'chat.text', result: 'done' },
      { type: 'write-judged-answer', judge: 'done', allowed: true },
    ]);
    ui.dispose();
  });

  it('判断后拒绝：报判断后的答复，再报举报胶囊出现', async () => {
    const { ui, runs, track } = setup();
    void ui.confirmWrite(write);
    startCustomAppWriteJudge(pending()[0]);
    await flush();
    runs[0].resolve('内容里有指使判断模型的话');
    await flush();
    answerCustomAppPrompt(pending()[0] as never, 'deny');
    expect(track.mock.calls.map(([event]) => event).slice(1)).toEqual([
      { type: 'write-judged-answer', judge: 'done', allowed: false },
      { type: 'report-pill' },
    ]);
    ui.dispose();
  });

  it('没判断过的答复不报判断后的答复；展开、收起不报；判断中直接答复、App 关掉各报一条', async () => {
    const { ui, track } = setup();
    void ui.confirmWrite(write);
    answerCustomAppPrompt(pending()[0] as never, 'allow');
    expect(track).not.toHaveBeenCalled();

    void ui.confirmWrite(write);
    startCustomAppWriteJudge(pending()[0]);
    await flush();
    setCustomAppWriteJudgeExpanded(pending()[0], true);
    setCustomAppWriteJudgeExpanded(pending()[0], false);
    setCustomAppWriteJudgeExpanded(pending()[0], true);
    expect(track).not.toHaveBeenCalled();
    answerCustomAppPrompt(pending()[0] as never, 'allow');

    void ui.confirmWrite(write);
    startCustomAppWriteJudge(pending()[0]);
    await flush();
    ui.dispose();
    expect(track.mock.calls.map(([event]) => event)).toEqual([
      { type: 'write-judge', target: 'chat.text', result: 'answered' },
      { type: 'write-judge', target: 'chat.text', result: 'closed' },
    ]);
  });
});
