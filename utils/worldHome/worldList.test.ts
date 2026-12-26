// @vitest-environment jsdom
// 家园：演绎途中退回世界列表，这一轮结束后列表上的进度跟着更新。
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import WorldHomeApp from '../../apps/WorldHomeApp';
import { DB } from '../db';
import { runGeneration } from '../generationRuns';
import { settleTurns } from '../testSettle';
import { worldRunKey } from './worldRuns';

const os = vi.hoisted(() => ({ characters: [], apiConfig: {}, apiPresets: [], userProfile: { name: '小明' }, addToast: vi.fn(), closeApp: vi.fn() }));
vi.mock('../../context/OSContext', () => ({ useOS: () => os }));

it('这一轮结束后列表上的进度跟着更新', async () => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    const world = { id: 'w', name: '镇', worldview: '', mode: 'light', timeMode: 'sim', clockSegs: 4, storyClock: 0, memberIds: [], npcs: [], houses: [], relationships: [], createdAt: 0, updatedAt: 0 } as any;
    await DB.saveWorld(world);
    const host = document.body.appendChild(document.createElement('div')), root = createRoot(host);
    try {
        await act(async () => root.render(createElement(WorldHomeApp))); await act(settleTurns);
        expect(host.textContent).toContain('第1天');
        await act(async () => { await runGeneration(worldRunKey('w'), '世界引擎运转中', () => DB.saveWorld({ ...world, storyClock: 8 })); }); await act(settleTurns);
        expect(host.textContent).toContain('第3天');
    } finally { await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals(); }
});
