// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import { FishVoiceTest } from '../../components/companion/FishVoiceTest';
import { testCompanionVoice } from './apiTests';
vi.mock('./apiTests', async original => ({ ...await original<typeof import('./apiTests')>(), testCompanionVoice: vi.fn(async () => ({ summary: '已合成并完成播放' })) }));
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
it('explicit Fish testing uses the form draft and character voice without switching the saved engine', async () => {
  const host = document.createElement('div'), root = createRoot(host), begin = vi.fn();
  const char = { id: 'a', name: 'A', voiceProfile: { fishReferenceId: 'reference-a', fishModel: 's2-pro' } } as any;
  const api = { ttsProvider: 'minimax', fishAudioApiKey: 'draft-fish-key', fishAudioModel: 's2.1-pro' } as any;
  const before = JSON.stringify({ api, char });
  try {
    await act(async () => root.render(React.createElement(FishVoiceTest, { api, char, begin })));
    expect(testCompanionVoice).not.toHaveBeenCalled();
    expect(host.textContent).toContain('s2-pro'); expect(host.textContent).toContain('reference-a');
    expect(host.textContent).not.toContain('draft-fish-key');
    await act(async () => host.querySelector('button')!.click());
    expect(testCompanionVoice).toHaveBeenCalledWith(expect.objectContaining({ ttsProvider: 'fishaudio', fishAudioApiKey: 'draft-fish-key' }), char, expect.any(AbortSignal), expect.any(Function));
    expect(begin).toHaveBeenCalledOnce(); expect(host.textContent).toContain('测试通过');
    expect(JSON.stringify({ api, char })).toBe(before);
  } finally { await act(async () => root.unmount()); vi.clearAllMocks(); }
});
