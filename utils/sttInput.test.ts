// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { useSttInput } from '../hooks/useSttInput';
import { startStt, type SttCallbacks, type SttSession } from './speechToText';

vi.mock('./speechToText', () => ({ startStt: vi.fn() }));

let root: ReturnType<typeof createRoot>;
let stt: ReturnType<typeof useSttInput>;
let runs: Array<{ cb: SttCallbacks; ready: (session: SttSession) => void }>;
const Probe = () => { stt = useSttInput(); return null; };
const session = () => ({ stop: vi.fn(), cancel: vi.fn() });

beforeEach(async () => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    runs = [];
    vi.mocked(startStt).mockImplementation((_lang, cb) => new Promise(ready => { runs.push({ cb, ready }); }));
    root = createRoot(document.createElement('div'));
    await act(async () => root.render(React.createElement(Probe)));
});
afterEach(async () => { await act(async () => root.unmount()); });

it('does not claim to be recording until sound arrives', async () => {
    await act(async () => { void stt.start('zh-CN', {}); });
    expect([stt.isListening, stt.isMicReady]).toEqual([true, false]);
    await act(async () => runs[0].cb.onListening!());
    expect(stt.isMicReady).toBe(true);
});

it('still reports the result when the user finishes before the microphone is ready', async () => {
    const onError = vi.fn();
    await act(async () => { void stt.start('zh-CN', { onError }); });
    await act(async () => stt.finish());
    expect(runs[0].cb.ended!()).toBe('finished');
    await act(async () => { runs[0].cb.onError!('未录到'); runs[0].cb.onEnd!(); });
    expect(onError).toHaveBeenCalledWith('未录到');
    expect(stt.isListening).toBe(false);
});

it('stops a session handed over after the user already finished', async () => {
    const late = session();
    await act(async () => { void stt.start('zh-CN', {}); });
    await act(async () => stt.finish());
    await act(async () => runs[0].ready(late));
    expect(late.stop).toHaveBeenCalledOnce();
});

it('discards the recording on hang-up and ignores whatever arrives later', async () => {
    const active = session(); const onFinal = vi.fn(); const onError = vi.fn();
    await act(async () => { void stt.start('zh-CN', { onFinal, onError }); });
    await act(async () => runs[0].ready(active));
    await act(async () => stt.cancel());
    expect(active.cancel).toHaveBeenCalledOnce();
    expect(active.stop).not.toHaveBeenCalled();
    await act(async () => { runs[0].cb.onFinal!('旧'); runs[0].cb.onError!('旧'); });
    expect(onFinal).not.toHaveBeenCalled();
    expect(onError).not.toHaveBeenCalled();
});

it('keeps an abandoned start from ending the next recording', async () => {
    const old = session(); const next = session();
    await act(async () => { void stt.start('zh-CN', {}); });
    await act(async () => stt.cancel());
    await act(async () => { void stt.start('zh-CN', {}); });
    await act(async () => { runs[1].ready(next); runs[0].cb.onEnd!(); runs[0].ready(old); });
    expect(old.cancel).toHaveBeenCalledOnce();
    expect(stt.isListening).toBe(true);
    await act(async () => stt.finish());
    expect(next.stop).toHaveBeenCalledOnce();
});

it('cancels when the page goes away', async () => {
    const active = session();
    await act(async () => { void stt.start('zh-CN', {}); });
    await act(async () => runs[0].ready(active));
    await act(async () => root.render(null));
    expect(active.cancel).toHaveBeenCalledOnce();
});
