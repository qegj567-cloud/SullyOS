// @vitest-environment jsdom
// iOS 安装包不带邮局与信号坠落处（docs/ios-package.md）：房间池选不到、请求出口不发请求。
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

vi.mock('../iosPackage', () => ({ IS_IOS_PACKAGE: true, IS_PACKAGED_APP: true, packageHas: () => false }));

import type { CharacterProfile } from '../../types';
import { ORDINARY_ACTIVITIES } from './activityChoices';
import { rollRoom } from './runSession';
import { vrRoomInPackage } from './constants';
import { PostOffice } from './postOffice';
import { Signal } from './signal';
import { recoverSignalOwnership } from './signalRecovery';
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { VRActivityRestrictions } from '../../apps/vrWorld/VRActivityPicker';
import type { VRWorldCharState } from '../../types';

vi.mock('../../context/OSContext', () => ({ useOS: () => ({}) }));

const char = (state: Record<string, unknown> = {}): CharacterProfile => ({ id: 'ios', vrState: { enabled: true, intervalMinutes: 120, ...state } } as CharacterProfile);
let fetcher: ReturnType<typeof vi.fn>;
beforeEach(() => {
    localStorage.clear();
    fetcher = vi.fn(async () => Response.json({ ok: true, completed: true }));
    vi.stubGlobal('fetch', fetcher);
});
afterEach(() => { vi.unstubAllGlobals(); });

it('自动活动选不到邮局，手动指定邮局或信号坠落处也落空而不改投别的房间', () => {
    for (let i = 0; i < 100; i++) expect(rollRoom(char(), [], null, undefined, () => i / 100)).not.toBe('postoffice');
    // 只剩邮局可去时（其余都被排除）跳过本轮，不调用模型。
    const onlyPostOffice = char({ excludedAutoRooms: ['guestbook', 'gym', 'theater', 'sar'] });
    expect(rollRoom(onlyPostOffice, [], null, undefined, () => 0.99, { sarAvailable: false })).toBeNull();
    expect(rollRoom(char(), [], null, 'postoffice', Math.random, { manual: true })).toBeNull();
    expect(rollRoom(char(), [], null, 'signal', Math.random, { manual: true })).toBeNull();
    expect(ORDINARY_ACTIVITIES.map(a => a.id)).not.toContain('postoffice');
    expect(vrRoomInPackage('postoffice')).toBe(false); expect(vrRoomInPackage('signal')).toBe(false);
    expect(vrRoomInPackage('guestbook')).toBe(true);
});

it('邮局与诗集的请求出口不发请求，导入的身份原样保留', async () => {
    localStorage.setItem('vr_po_device', 'imported-id');
    await expect(PostOffice.fetchReplies()).rejects.toThrow();
    await expect(PostOffice.uploadLetters([{ pen: '小明', content: '你好' }])).rejects.toThrow();
    expect(await PostOffice.health()).toBe(false);
    await expect(Signal.current()).rejects.toThrow();
    await expect(Signal.lock()).rejects.toThrow();
    await expect(Signal.feed()).rejects.toThrow();
    expect(await recoverSignalOwnership()).toBe(false);
    expect(fetcher).not.toHaveBeenCalled();
    expect(localStorage.getItem('vr_po_device')).toBe('imported-id');
    expect(localStorage.getItem('signal_ownership_recovery')).toBeNull();
});

it('「恢复全部可去」只清掉看得到的排除项，邮局的排除项留着', async () => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    const state = { enabled: true, intervalMinutes: 120, excludedAutoRooms: ['postoffice', 'gym'], excludedAutoSARActivities: ['fishing'] } as unknown as VRWorldCharState;
    let saved: VRWorldCharState | undefined;
    const host = document.createElement('div');
    const root = createRoot(host);
    await act(async () => root.render(createElement(VRActivityRestrictions, { char: char(state as any), onChange: update => { saved = update(state); } })));
    const reset = [...host.querySelectorAll('button')].find(b => b.textContent === '恢复全部可去')!;
    await act(async () => reset.click());
    expect(saved?.excludedAutoRooms).toEqual(['postoffice']);
    expect(saved?.excludedAutoSARActivities).toEqual([]);
    await act(async () => root.unmount());
});
