// @vitest-environment jsdom
// 自动记忆整理问不到 Worker 满三天的提示：角色记忆页和记忆宫殿设置里的维护面板都有，点按钮直达主动消息 2.0 的连接设置。
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({
    openApp: vi.fn(), addToast: vi.fn(), getRemoteTaskStatus: vi.fn(), manualMaintenance: false,
    characters: [
        { id: 'a', name: '阿泽', avatar: '', memoryPalaceEnabled: true, personalityStyle: 'narrative' },
        { id: 'b', name: '小梨', avatar: '', memoryPalaceEnabled: true, personalityStyle: 'narrative' },
    ],
}));
vi.mock('../context/OSContext', () => ({
    useOS: () => ({
        activeCharacterId: 'a', characters: h.characters, updateCharacter: vi.fn(), setActiveCharacterId: vi.fn(), closeApp: vi.fn(), openApp: h.openApp,
        apiPresets: [], userProfile: { name: '小夏' },
        memoryPalaceConfig: { embedding: { baseUrl: 'https://example.com/v1', apiKey: 'k', model: 'm', dimensions: 4 }, lightLLM: { baseUrl: '', apiKey: '', model: '' }, rerank: { enabled: false }, manualMaintenance: h.manualMaintenance },
        updateMemoryPalaceConfig: vi.fn(), remoteVectorConfig: { enabled: false, initialized: false, supabaseUrl: '', supabaseAnonKey: '' }, updateRemoteVectorConfig: vi.fn(),
        addToast: h.addToast, apiConfig: { baseUrl: '', apiKey: '', model: '' }, characterGroups: [], groups: [], realtimeConfig: {},
    }),
}));
vi.mock('../components/os/TokenImg', () => ({ default: () => null }));
vi.mock('./activeMsgClient', async importOriginal => ({
    ...await importOriginal<typeof import('./activeMsgClient')>(), ActiveMsgClient: { getRemoteTaskStatus: h.getRemoteTaskStatus },
}));

import MemoryPalaceApp from '../apps/MemoryPalaceApp';
import MemoryMaintenancePanel from '../components/chat/MemoryMaintenancePanel';
import { AppID } from '../types';
import { CLOUD_GEN_STALLED_MS, putCloudGenJob, sweepStaleCloudGenJobs } from './cloudGen/registry';
import { requestSettingsFocus, useSettingsFocus } from './settingsNavigation';

const TITLE = '无法连接 Worker，自动记忆整理已暂停';
const TITLE_ANY = '无法连接 Worker，部分角色的自动记忆整理已暂停';
let host: HTMLDivElement;
let root: Root;
const stall = (charId = 'a', sinceMs = CLOUD_GEN_STALLED_MS) => {
    const at = Date.now() - sinceMs;
    putCloudGenJob({ jobId: `job-${charId}`, purpose: 'memory-extract', charId, charName: '阿泽', uuid: 'u', submittedAt: at, snapshotAt: at, status: 'running', notify: false, context: null, unreachableSince: at });
};
const render = (node: React.ReactElement) => act(async () => { root.render(node); });
const panel = (char: unknown, manualMaintenance = false) =>
    React.createElement(MemoryMaintenancePanel, { config: { manualMaintenance } as any, update: vi.fn(), char: char as any, userName: '小夏' });
const button = () => [...host.querySelectorAll('button')].find(b => b.textContent === '前往设置');
const openPalace = async (name: string) => {
    await render(React.createElement(MemoryPalaceApp));
    const target = [...host.querySelectorAll<HTMLElement>('*')].reverse().find(el => el.textContent?.trim() === name)!;
    await act(async () => { target.click(); });
};

beforeEach(() => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    localStorage.clear();
    h.openApp.mockClear();
    h.manualMaintenance = false;
    h.getRemoteTaskStatus.mockReset().mockRejectedValue(new Error('offline'));
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    host = document.createElement('div');
    document.body.append(host);
    root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.restoreAllMocks(); });

describe('自动记忆整理已暂停的提示', () => {
    it('角色记忆页：显示提示，按钮打开主动消息 2.0 的设置', async () => {
        stall();
        await openPalace('阿泽');
        expect(host.querySelector('[data-mp-scroll-view="palace"]')?.textContent).toContain(TITLE);
        expect(host.textContent).toContain('请重新连接 Worker，或关闭主动消息 2.0。');
        await act(async () => { button()!.click(); });
        expect(h.openApp).toHaveBeenCalledWith(AppID.Settings);
        const focused = vi.fn();
        const Settings = () => { useSettingsFocus('amsg2', focused); return null; };
        await render(React.createElement(Settings));
        expect(focused).toHaveBeenCalledTimes(1);
    });

    it('维护面板：角色设置里只看这个角色，全局设置里任一角色停住都提示', async () => {
        stall('b');
        await render(panel(h.characters[0]));
        expect(button()).toBeUndefined();
        await render(panel(h.characters[1]));
        expect(host.textContent).toContain(TITLE);
        await render(panel(null));
        expect(host.textContent).toContain(TITLE_ANY);
        await act(async () => { button()!.click(); });
        expect(h.openApp).toHaveBeenCalledWith(AppID.Settings);
        requestSettingsFocus('api'); // 清掉没人接的跳转
    });

    it('没满三天、或开着手动分步维护：不提示', async () => {
        stall('a', CLOUD_GEN_STALLED_MS - 60_000);
        await render(panel(h.characters[0]));
        expect(button()).toBeUndefined();
        stall();
        await render(panel(h.characters[0], true));
        expect(button()).toBeUndefined();
        h.manualMaintenance = true;
        await openPalace('阿泽');
        expect(button()).toBeUndefined();
    });

    it('页面一直开着：到点的那次巡查让它出现，问到一次就消失', async () => {
        stall('a', CLOUD_GEN_STALLED_MS - 60_000);
        await render(panel(h.characters[0]));
        const real = Date.now();
        vi.spyOn(Date, 'now').mockReturnValue(real + 60_001);
        await act(async () => { await sweepStaleCloudGenJobs(); });
        expect(host.textContent).toContain(TITLE);
        h.getRemoteTaskStatus.mockResolvedValue({ state: 'pending', touchedAfterMs: CLOUD_GEN_STALLED_MS });
        await act(async () => { await sweepStaleCloudGenJobs(); });
        expect(button()).toBeUndefined();
    });

    it('显示时就再问一次：已经恢复连接的不用等巡查', async () => {
        stall();
        h.getRemoteTaskStatus.mockResolvedValue({ state: 'pending', touchedAfterMs: CLOUD_GEN_STALLED_MS });
        await render(panel(h.characters[0]));
        await act(async () => { await vi.waitFor(() => expect(button()).toBeUndefined()); });
    });
});
