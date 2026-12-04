import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PROMPT_TIMEOUT_MS } from './limits';
import { answerCustomAppPrompt, createCustomAppPromptUi, getCustomAppPromptsSnapshot } from './prompts';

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
    const answers = [ui.pickCharacter(pick), ui.confirmGrant({ permission: 'user.profile' }, true), ui.confirmModel({ purpose }), ui.confirmOverLimit('rate')];
    const stale = pending()[0];
    ui.dispose();
    await expect(Promise.all(answers)).resolves.toEqual([null, false, 'deny', false]);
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

  it('自动触发的次数用完时提示里写明是哪个 App', () => {
    const notify = vi.fn();
    const ui = createCustomAppPromptUi(app, notify);
    ui.notifyAutoLimit();
    expect(notify).toHaveBeenCalledWith(expect.stringContaining('测试'));
    ui.dispose();
  });
});
