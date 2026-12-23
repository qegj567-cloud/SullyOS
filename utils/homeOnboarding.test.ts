// @vitest-environment jsdom
import React from 'react';
import {act} from 'react-dom/test-utils';
import {createRoot} from 'react-dom/client';
import {afterEach, describe, expect, it, vi} from 'vitest';
import Home3DSetupEntry from '../apps/room3d/Home3DSetupEntry';
import type {CharacterProfile} from '../types';
import catalog from '../public/room3d/catalog.json';
import {validateHome} from '../apps/room3d/model.js';
import {dismissGeneration} from './generationRuns';
const mocks = vi.hoisted(() => ({generate: vi.fn(), load: vi.fn(), user: {name: '用户', chibiStudio: {home3D: {state: {selected: {}}, hair: {layers: {}, extras: []}}}}}));
vi.mock('../context/OSContext', () => ({useOS: () => ({userProfile: mocks.user, apiConfig: {apiKey: 'test', baseUrl: 'https://test.invalid', model: 'test'}})}));
vi.mock('../components/character/HomeFigureStudio', () => ({default: () => null}));
vi.mock('../apps/room3d/Home3DView', () => ({default: () => React.createElement('p', {'data-testid': 'scene'}, '家园')}));
vi.mock('./dailySchedule', () => ({getDailyScheduleForChar: mocks.load}));
vi.mock('./scheduleGenerator', () => ({isScheduleFeatureOn: (char: CharacterProfile) => !!char.scheduleFeatureEnabled, generateDailyScheduleForChar: mocks.generate}));
vi.mock('./amsgStateSync', () => ({markAmsgStateDirty: vi.fn()}));
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
const host = document.createElement('div'); document.body.appendChild(host);
let root: ReturnType<typeof createRoot>;
afterEach(() => {act(() => root.unmount()); dismissGeneration('home-schedule:a'); mocks.generate.mockReset(); mocks.load.mockReset();vi.unstubAllGlobals();});
const character = {id: 'a', name: 'A', scheduleFeatureEnabled: true, homeDefinition: {kind: 'real', notes: ''},
    home3D: {version: 1, activeRoomId: 'r', rooms: [{id: 'r', name: '客厅', level: 0, items: []}]}, chibiStudio: {home3D: {state: {selected: {}}, hair: {layers: {}, extras: []}}}} as unknown as CharacterProfile;
const render = async (char = character) => {root = createRoot(host); await act(async () => {root.render(React.createElement(Home3DSetupEntry, {character: char, onChange: vi.fn(), onDefinitionChange: vi.fn(), onBack: vi.fn()}));});};
describe('first home entry', () => {
    it.each([['鼠尾草绿！','sage'],['淡紫色！','lilac'],['奶油粉！','blush'],['水蓝色！','aqua'],['黑白紫！','cyber']])('creates a complete home from %s on LAN HTTP',async(label,palette)=>{
        const native=globalThis.crypto;
        vi.stubGlobal('crypto',{getRandomValues:native.getRandomValues.bind(native)});
        vi.stubGlobal('fetch',vi.fn().mockResolvedValue({ok:true,json:async()=>catalog}));
        const save=vi.fn();root=createRoot(host);
        await act(async()=>root.render(React.createElement(Home3DSetupEntry,{character:{...character,home3D:undefined,scheduleFeatureEnabled:false},onChange:save,onDefinitionChange:vi.fn(),onBack:vi.fn()})));
        await act(async()=>host.querySelector<HTMLButtonElement>(`[aria-label="${label}"]`)!.click());
        expect(host.querySelector('[role="alert"]')).toBeNull();expect(save).toHaveBeenCalledTimes(1);
        const home=save.mock.calls[0][0];expect(home.homePalette).toBe(palette);expect(home.rooms).toHaveLength(6);
        expect(validateHome(home,catalog)).toEqual(home);
        const ids=home.rooms.flatMap((room:any)=>[room.id,...room.items.map((item:any)=>item.id)]);
        expect(new Set(ids).size).toBe(ids.length);
    });
    it('enters homely without requiring a user avatar', async () => {
        const saved=mocks.user.chibiStudio;
        try {
            mocks.user.chibiStudio=undefined as any;
            root=createRoot(host);
            await act(async()=>root.render(React.createElement(Home3DSetupEntry,{presentation:'homely',character:{...character,scheduleFeatureEnabled:false},onChange:vi.fn(),onDefinitionChange:vi.fn(),onBack:vi.fn()})));
            expect(host.querySelector('[data-testid="scene"]')).not.toBeNull();
            expect(host.textContent).not.toContain('选择形象');
        } finally {mocks.user.chibiStudio=saved;}
    });
    it('reminds for legacy schedules without automatically calling the API and allows postponing', async () => {
        mocks.load.mockResolvedValue({slots: [{activity: '休息'}]});
        await render();
        expect(host.textContent).toContain('重新生成并补全位置');
        expect(mocks.generate).not.toHaveBeenCalled();
        const skip = [...host.querySelectorAll('button')].find(button => button.textContent?.includes('稍后'))!;
        act(() => skip.click()); expect(host.querySelector('[data-testid="scene"]')).not.toBeNull();
    });
    it('does not prompt for a disabled schedule', async () => {
        await render({...character, scheduleFeatureEnabled: false});
        expect(mocks.load).not.toHaveBeenCalled();
        expect(host.querySelector('[data-testid="scene"]')).not.toBeNull();
    });
    it('keeps the reminder visible when regeneration fails', async () => {
        mocks.load.mockResolvedValue(null); mocks.generate.mockRejectedValue(new Error('返回的日程不完整。原日程已保留，请重新生成。'));
        await render();
        await act(async () => {host.querySelector<HTMLButtonElement>('.home-definition-submit')!.click();});
        expect(host.querySelector('[role="alert"]')?.textContent).toContain('返回的日程不完整');
        expect(host.querySelector('[data-testid="scene"]')).toBeNull();
    });
    it('asks to wait when the cloud is still generating this character', async () => {
        mocks.load.mockResolvedValue(null); mocks.generate.mockResolvedValue(null);
        await render();
        await act(async () => {host.querySelector<HTMLButtonElement>('.home-definition-submit')!.click();});
        expect(host.querySelector('[role="alert"]')?.textContent).toContain('请稍后再试');
    });
    it('keeps asking when the shared round has no room positions', async () => {
        mocks.load.mockResolvedValue(null); mocks.generate.mockResolvedValue({slots: [{startTime: '08:00', activity: '休息'}]});
        await render();
        await act(async () => {host.querySelector<HTMLButtonElement>('.home-definition-submit')!.click();});
        expect(host.querySelector('[role="alert"]')?.textContent).toContain('缺少房间');
        expect(host.querySelector('[data-testid="scene"]')).toBeNull();
    });
    it('still shows the running round after leaving and coming back, then enters without a second request', async () => {
        let finish!: (value: unknown) => void;
        mocks.load.mockResolvedValue(null); mocks.generate.mockReturnValue(new Promise(resolve => {finish = resolve;}));
        await render();
        await act(async () => {host.querySelector<HTMLButtonElement>('.home-definition-submit')!.click();});
        act(() => root.unmount());
        await render();
        expect(host.querySelector<HTMLButtonElement>('.home-definition-submit')!.disabled).toBe(true);
        const schedule = {slots: [{startTime: '08:00', activity: '休息', homePosition: {kind: 'home', roomId: 'r'}}]};
        mocks.load.mockResolvedValue(schedule);
        await act(async () => {finish(schedule);});
        expect(mocks.generate).toHaveBeenCalledTimes(1);
        expect(host.querySelector('[data-testid="scene"]')).not.toBeNull();
    });
    it('stops the round without reporting a failure', async () => {
        mocks.load.mockResolvedValue(null); mocks.generate.mockReturnValue(new Promise(() => {}));
        await render();
        await act(async () => {host.querySelector<HTMLButtonElement>('.home-definition-submit')!.click();});
        const now = vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 1000);
        await act(async () => {[...host.querySelectorAll('button')].find(button => button.textContent === '停止')!.click();});
        now.mockRestore();
        expect(mocks.generate.mock.calls[0][4].aborted).toBe(true);
        expect(host.querySelector('[role="alert"]')).toBeNull();
        expect(host.querySelector<HTMLButtonElement>('.home-definition-submit')!.disabled).toBe(false);
    });
    it('requires a dedicated confirmed home figure instead of silently adopting the old chibi', async () => {
        mocks.load.mockResolvedValue(null);
        await render({...character, chibiStudio: {room: {state: {selected: {}}}}});
        expect(host.querySelector('[aria-label="A的形象 · 去捏人"]')).not.toBeNull();
        expect(host.querySelector('[data-testid="scene"]')).toBeNull();
    });
});
