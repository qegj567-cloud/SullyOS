// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ reroll: vi.fn(), dirty: vi.fn() }));
vi.mock('./worldHome/engine', () => ({ rerollWorldCharBeat: mocks.reroll }));
vi.mock('./amsgStateSync', async original => ({ ...await original<typeof import('./amsgStateSync')>(), markAmsgStateDirty: mocks.dirty }));

import { OSProvider, useOS } from '../context/OSContext';
import { DB } from './db';

vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
vi.stubGlobal('fetch', vi.fn(async () => Response.json({})));

it('重演期间改过的人设进入云端快照，不用请求前的旧资料', async () => {
    let os!: ReturnType<typeof useOS>;
    const Capture = () => { os = useOS(); return null; };
    const root = createRoot(document.createElement('div'));
    await act(async () => root.render(createElement(OSProvider, { children: createElement(Capture) })));
    await vi.waitFor(() => expect(os.isDataLoaded).toBe(true), { timeout: 5000 });
    let charId = '';
    await act(async () => { charId = (await os.addCharacter()).id; });
    vi.spyOn(DB, 'getWorld').mockResolvedValue({ id: 'w1' } as any);
    let finish!: (result: any) => void;
    mocks.reroll.mockImplementation(() => new Promise(resolve => { finish = resolve; }));
    act(() => { window.dispatchEvent(new CustomEvent('world-reroll-request', { detail: { worldId: 'w1', charId, episodeId: 'e1' } })); });
    await vi.waitFor(() => expect(mocks.reroll).toHaveBeenCalled());
    const edited = os.updateCharacter(charId, { systemPrompt: '新人设' });
    await act(async () => { await edited; });
    mocks.dirty.mockClear();
    await act(async () => { finish({ ok: true }); await new Promise(r => setTimeout(r)); });
    await vi.waitFor(() => expect(mocks.dirty).toHaveBeenCalled());
    expect(mocks.dirty.mock.calls.at(-1)![0].char.systemPrompt).toBe('新人设');
    await act(async () => root.unmount());
}, 20000);
