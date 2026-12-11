// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { APIConfig, AuthoredLive2DMotion } from '../../types';
import { useLive2DMotionAuthor } from '../../components/call/Live2DMotionAuthor';
import { generateLive2DMotion, Live2DMotionClarification } from '../live2dMotionAuthoring';
import { trackEvent } from '../analytics';

vi.mock('../analytics', () => ({ trackEvent: vi.fn() }));
vi.mock('../live2dMotionAuthoring', () => ({
  generateLive2DMotion: vi.fn(),
  Live2DMotionClarification: class extends Error {},
}));

const generate = vi.mocked(generateLive2DMotion);
const play = vi.fn();
const api = { baseUrl: '/fixture', apiKey: 'test', model: 'test' } as APIConfig;
const parameters = [{ id: 'ParamAngleY', min: -30, max: 30, defaultValue: 0 }];
const motion: AuthoredLive2DMotion = {
  Version: 3, Meta: { Duration: 1, Fps: 30, Loop: false, AreBeziersRestricted: true,
    FadeInTime: 0.1, FadeOutTime: 0.1, CurveCount: 1, TotalSegmentCount: 2, TotalPointCount: 3,
    UserDataCount: 0, TotalUserDataSize: 0 },
  Curves: [{ Target: 'Parameter', Id: 'ParamAngleY', Segments: [0, 0, 0, 0.5, -10, 0, 1, 0] }],
};
const result = { name: '轻轻点头', motion };
let author: ReturnType<typeof useLive2DMotionAuthor>;
let root: Root;

function Harness({ character = 'first', asset = 'first-model' }: { character?: string; asset?: string }) {
  author = useLive2DMotionAuthor(asset, character, character, api, parameters, play);
  return null;
}
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(done => { resolve = done; });
  return { promise, resolve };
}
async function type(text: string) {
  await act(async () => author.changeText(text));
}
beforeEach(async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.clearAllMocks();
  generate.mockReset();
  root = createRoot(document.createElement('div'));
  await act(async () => root.render(React.createElement(Harness, {})));
  await act(async () => author.open());
});
afterEach(async () => {
  await act(async () => root.unmount());
  vi.unstubAllGlobals();
});

describe('AI motion draft', () => {
  it('keeps unsent instructions and passes the hand-tuned motion to the next AI revision', async () => {
    await type('点头');
    generate.mockResolvedValue(result);
    await act(async () => author.generate());
    await type('结束时多停一会儿');
    const tuned = { ...motion, Curves: [{ ...motion.Curves[0], Segments: [0, 0, 0, .5, -6, 0, 1, 0] }] };
    await act(async () => author.applyTuning(tuned));
    expect(author.draft?.text).toBe('结束时多停一会儿');
    await act(async () => author.restore());
    expect(author.draft?.action?.authoredMotion).toEqual(motion);
    await act(async () => author.applyTuning(tuned));
    await act(async () => author.generate());
    expect(generate.mock.lastCall![0].previous?.motion).toEqual(tuned);
  });

  it('ignores cancelled generations and late replies after changing character or model', async () => {
    await type('点一下头');
    for (const change of ['cancel', 'character', 'model']) {
      const late = deferred<typeof result>();
      generate.mockReturnValueOnce(late.promise);
      await act(async () => { void author.generate(); });
      const signal = generate.mock.lastCall![0].signal!;
      if (change === 'cancel') await act(async () => author.cancel());
      else await act(async () => root.render(React.createElement(Harness, {
        character: 'second', asset: change === 'model' ? 'second-model' : 'first-model',
      })));
      expect(signal.aborted).toBe(true);
      await act(async () => late.resolve(result));
      expect(play).not.toHaveBeenCalled();
      if (change === 'cancel') expect(author.draft?.text).toBe('点一下头');
      else {
        expect(author.draft).toBeNull();
        await act(async () => author.open());
        await type('再试一次');
      }
    }
    expect(trackEvent).not.toHaveBeenCalledWith('生成 Live2D AI 动作', expect.objectContaining({ 结果: '成功' }));
  });

  it('answers a clarification in context and keeps a playable previous motion on revision failure', async () => {
    await type('朝我眨一只眼');
    generate.mockRejectedValueOnce(new Live2DMotionClarification('哪一侧？'));
    await act(async () => author.generate());
    expect(author.problem).toBe('');
    expect(author.draft?.clarification?.original).toBe('朝我眨一只眼');
    await type('左边');
    generate.mockResolvedValueOnce(result);
    await act(async () => author.generate());
    expect(generate.mock.lastCall![0]).toMatchObject({
      request: '左边', clarification: { request: '朝我眨一只眼', question: '哪一侧？' },
    });
    const first = author.draft!.action;
    expect(play).toHaveBeenCalledWith(first!.id);
    await type('慢一点');
    generate.mockRejectedValueOnce(new Error('网络暂不可用'));
    await act(async () => author.generate());
    expect(generate.mock.lastCall![0].previous).toEqual(result);
    expect(author.draft?.action).toBe(first);
    expect(author.draft?.text).toBe('慢一点');
    expect(author.problem).toBe('网络暂不可用');
    await act(async () => author.replay());
    expect(play).toHaveBeenCalledTimes(2);
  });

  it('keeps the preview on save failure, confirms unsubmitted text, and saves a retried action once', async () => {
    await type('轻轻点头');
    generate.mockResolvedValueOnce(result);
    await act(async () => author.generate());
    await type('再轻一点');
    const confirm = vi.fn().mockResolvedValue(false);
    const persist = vi.fn().mockRejectedValueOnce(new Error('保存失败'));
    const committed = vi.fn();
    await act(async () => author.save(persist, confirm, committed));
    expect(persist).not.toHaveBeenCalled();
    confirm.mockResolvedValue(true);
    await act(async () => author.save(persist, confirm, committed));
    expect(author.problem).toBe('保存失败');
    expect(author.draft?.action?.name).toBe(result.name);
    expect(trackEvent).not.toHaveBeenCalledWith('保存 Live2D AI 动作');
    const write = deferred<void>();
    persist.mockReturnValueOnce(write.promise);
    await act(async () => {
      void author.save(persist, confirm, committed);
      void author.save(persist, confirm, committed);
    });
    expect(persist).toHaveBeenCalledTimes(2);
    expect(committed).not.toHaveBeenCalled();
    await act(async () => write.resolve());
    expect(committed).toHaveBeenCalledTimes(1);
    expect(trackEvent).toHaveBeenCalledWith('保存 Live2D AI 动作');
    expect(author.draft).toBeNull();
  });

  it('leaves the next character’s library alone when a previous save finishes', async () => {
    await type('轻轻点头');
    generate.mockResolvedValueOnce(result);
    await act(async () => author.generate());
    const write = deferred<void>();
    const committed = vi.fn();
    await act(async () => { void author.save(() => write.promise, async () => true, committed); });
    await act(async () => root.render(React.createElement(Harness, { character: 'second' })));
    await act(async () => author.open());
    await type('另一位角色的新动作');
    await act(async () => write.resolve());
    expect(committed).not.toHaveBeenCalled();
    expect(author.draft?.text).toBe('另一位角色的新动作');
    expect(author.saving).toBe(false);
  });
});
