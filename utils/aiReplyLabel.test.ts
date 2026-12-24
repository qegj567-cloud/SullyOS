// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const native = vi.hoisted(() => ({ getIosStoreRegion: vi.fn(), getIosSystemRegion: vi.fn() }));
const pkg = vi.hoisted(() => ({ IS_IOS_PACKAGE: true, IS_PACKAGED_APP: true }));
vi.mock('./iosAppIdentity', () => native);
vi.mock('./iosPackage', () => pkg);

const ZH = '回复由 AI 生成';
const KO = 'AI가 생성한 답변';
let root: Root | undefined;
let renders: string[];
let useAiReplyLabel: typeof import('../hooks/useAiReplyLabel').useAiReplyLabel;

const label = () => renders[renders.length - 1];
/** 挂一次输入框；hook 的模块状态留到下一次挂载，等于在同一次运行里换一个聊天。 */
async function mount() {
    if (root) act(() => root!.unmount());
    renders = [];
    const Probe = () => { renders.push(useAiReplyLabel()); return null; };
    root = createRoot(document.createElement('div'));
    await act(async () => { root!.render(React.createElement(Probe)); });
}

beforeEach(async () => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    pkg.IS_IOS_PACKAGE = true;
    native.getIosStoreRegion.mockReset().mockResolvedValue('KOR');
    native.getIosSystemRegion.mockReset().mockResolvedValue('CN');
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.resetModules();
    ({ useAiReplyLabel } = await import('../hooks/useAiReplyLabel'));
});
afterEach(() => { act(() => root?.unmount()); root = undefined; vi.useRealTimers(); vi.restoreAllMocks(); });

describe('输入框里的 AI 标识', () => {
    it('商店地区是韩国时显示韩语；读到之前是中文，不留空白；换聊天时直接是韩语', async () => {
        await mount();
        expect(renders[0]).toBe(ZH);
        expect(label()).toBe(KO);
        expect(renders).not.toContain('');
        await mount();
        expect(renders[0]).toBe(KO);
    });

    it.each(['CHN', 'USA', 'JPN'])('商店地区是 %s 时显示原文，系统地区是韩国也一样', async store => {
        native.getIosStoreRegion.mockResolvedValue(store);
        native.getIosSystemRegion.mockResolvedValue('KR');
        await mount();
        expect(label()).toBe(ZH);
    });

    it.each([['KR', KO], ['CN', ZH]])('读不到商店地区时按系统地区：%s', async (system, expected) => {
        native.getIosSystemRegion.mockResolvedValue(system);
        native.getIosStoreRegion.mockResolvedValue('');
        await mount();
        expect(label()).toBe(expected);
        native.getIosStoreRegion.mockRejectedValue(new Error('no store'));
        await mount();
        expect(label()).toBe(expected);
    });

    it('首次读取超过 1 秒时先按系统地区，读到韩国后再换', async () => {
        vi.useFakeTimers();
        let answer!: (region: string) => void;
        const slow = new Promise<string>(resolve => { answer = resolve; });
        native.getIosStoreRegion.mockReturnValue(slow);
        await mount();
        await act(async () => { await vi.advanceTimersByTimeAsync(1000); });
        expect(label()).toBe(ZH);
        await act(async () => { answer('KOR'); await vi.advanceTimersByTimeAsync(0); });
        expect(label()).toBe(KO);
    });

    it('启动时已经读到商店地区的，第一次进聊天就是韩语，不先闪中文', async () => {
        const { startupStoreRegions } = await import('./storeRegion');
        await startupStoreRegions();
        await mount();
        expect(renders).not.toContain(ZH);
        expect(label()).toBe(KO);
    });

    it('不是 iOS 安装包时不读地区', async () => {
        pkg.IS_IOS_PACKAGE = false;
        await mount();
        expect(native.getIosStoreRegion).not.toHaveBeenCalled();
    });

    it('私聊和群聊共用的输入框用的就是它', () => {
        expect(readFileSync('components/chat/ChatInputArea.tsx', 'utf8')).toContain("placeholder={IS_IOS_PACKAGE ? aiReplyLabel : '发消息'}");
        for (const page of ['apps/Chat.tsx', 'apps/GroupChat.tsx']) expect(readFileSync(page, 'utf8')).toContain('<ChatInputArea');
    });
});
