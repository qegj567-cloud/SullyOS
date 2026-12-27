// @vitest-environment jsdom
// 彼方会话引擎、家园引擎按需加载：模块没加载到（断网、旧版文件已下线）时，后台调度只记警告、下次到点再试，
// 用户手动触发的提示一句，都不进「查看报错」。规则见 docs/dev-debug.md「哪些失败进查看报错」。
import { getGenerationState } from './generationRuns';
import { vrVisitKey } from './vrWorld/visitRuns';
import { worldRunKey } from './worldHome/worldRuns';
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, expect, it, vi } from 'vitest';

vi.mock('./vrWorld/runSession', () => { throw new Error('chunk 404'); });
vi.mock('./worldHome/engine', () => { throw new Error('chunk 404'); });

import { OSProvider, useOS } from '../context/OSContext';
import { useOSStatus } from '../context/osStatus';
import { VRScheduler } from './vrWorld/scheduler';
import { WorldScheduler } from './worldHome/scheduler';
import { DB } from './db';

vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
vi.stubGlobal('fetch', vi.fn(async () => Response.json({})));

type OS = ReturnType<typeof useOS>;
let unmount: (() => void) | undefined;

afterEach(() => {
    unmount?.();
    unmount = undefined;
    vi.restoreAllMocks();
    localStorage.clear();
});

async function mountOS() {
    const triggers: { vr?: (...args: any[]) => unknown; world?: (worldId: string, trigger: 'observe' | 'tick') => unknown } = {};
    vi.spyOn(VRScheduler, 'onTrigger').mockImplementation(cb => { triggers.vr = cb; });
    vi.spyOn(WorldScheduler, 'onTrigger').mockImplementation(cb => { triggers.world = cb; });
    const ref: { os: OS; toasts: string[] } = { os: undefined as unknown as OS, toasts: [] };
    function Capture() {
        ref.os = useOS();
        ref.toasts = useOSStatus(s => s.toasts).map(toast => toast.message);
        return null;
    }
    const root = createRoot(document.createElement('div'));
    await act(async () => root.render(createElement(OSProvider, { children: createElement(Capture) })));
    await vi.waitFor(() => expect(ref.os.isDataLoaded).toBe(true), { timeout: 5000 });
    await vi.waitFor(() => expect(triggers.vr && triggers.world).toBeTruthy());
    unmount = () => act(() => root.unmount());
    return { ref, triggers };
}

const lazyLoadLogs = (spy: ReturnType<typeof vi.spyOn>) =>
    spy.mock.calls.filter(([label]) => typeof label === 'string' && /模块加载失败|引擎加载失败|runVR error|runWorld error|reroll error/.test(label));

it('彼方会话模块没加载到：自动登入只记警告，手动的在原处写明原因', async () => {
    const { ref, triggers } = await mountOS();
    let charId = '';
    await act(async () => { charId = (await ref.os.addCharacter()).id; });
    // 更新函数推迟到下次渲染才执行，要在 act 外发起
    const enabled = ref.os.updateCharacter(charId, { vrState: { enabled: true, intervalMinutes: 60 } as any });
    await act(async () => { await enabled; });
    const error = vi.spyOn(console, 'error');
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});

    await act(async () => { await triggers.vr!(charId); });
    expect(lazyLoadLogs(warn)).toHaveLength(1);

    await act(async () => { await triggers.vr!(charId, undefined, undefined, true); });
    // 手动的由发起处写明原因，不弹提示条
    expect(getGenerationState(vrVisitKey({ charId }))).toMatchObject({ status: 'failed', failure: { title: '彼方加载失败' } });
    expect(ref.toasts).toEqual([]);
    expect(lazyLoadLogs(error)).toHaveLength(0);
}, 20000);

it('家园引擎没加载到：离线 tick 只记警告，观测和重演在原处写明原因', async () => {
    const { ref, triggers } = await mountOS();
    vi.spyOn(DB, 'getWorld').mockResolvedValue({ id: 'w1' } as any);
    const error = vi.spyOn(console, 'error');
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});

    await act(async () => { await triggers.world!('w1', 'tick'); });
    expect(lazyLoadLogs(warn)).toHaveLength(1);
    expect(getGenerationState(worldRunKey('w1')).status).toBe('idle');

    await act(async () => { await triggers.world!('w1', 'observe'); });
    expect(getGenerationState(worldRunKey('w1'))).toMatchObject({ status: 'failed', failure: { title: '家园加载失败' } });

    await act(async () => {
        window.dispatchEvent(new CustomEvent('world-reroll-request', { detail: { worldId: 'w1', charId: 'c1' } }));
    });
    await vi.waitFor(() => expect(lazyLoadLogs(warn)).toHaveLength(3));
    expect(lazyLoadLogs(error)).toHaveLength(0);
}, 20000);
