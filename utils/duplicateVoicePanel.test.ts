// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import StorageUsagePanel from '../components/settings/StorageUsagePanel';
import { trackEvent } from './analytics';
import { mergeDuplicateChatVoices, scanDuplicateChatVoices } from './duplicateChatVoices';

vi.mock('./analytics', () => ({ trackEvent: vi.fn() }));
vi.mock('./duplicateChatVoices', () => ({ scanDuplicateChatVoices: vi.fn(), mergeDuplicateChatVoices: vi.fn() }));

it('requires confirmation and reports only fixed action and outcome values', async () => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    const host = document.createElement('div');
    const root = createRoot(host);
    const button = (label: string) => Array.from(host.querySelectorAll('button')).find(b => b.textContent === label);
    const scan = { bytes: 12345, duplicates: [{ id: 'voice_msg_913', anchor: 'voice_msg_819', digest: 'private-digest', size: 12345, type: 'audio/wav' }] };
    vi.mocked(scanDuplicateChatVoices).mockResolvedValue(scan);
    vi.mocked(mergeDuplicateChatVoices).mockRejectedValueOnce(new Error('private-message-id')).mockResolvedValue({ count: 1, bytes: scan.bytes });
    try {
        await act(async () => root.render(React.createElement(StorageUsagePanel)));
        expect(button('确认合并重复语音')).toBeUndefined();
        await act(async () => button('扫描重复语音')!.click());
        expect(mergeDuplicateChatVoices).not.toHaveBeenCalled();
        await act(async () => button('确认合并重复语音')!.click());
        expect(button('确认合并重复语音')).toBeUndefined();
        await act(async () => button('扫描重复语音')!.click());
        await act(async () => button('确认合并重复语音')!.click());
        vi.mocked(scanDuplicateChatVoices).mockRejectedValueOnce(new Error('private-file-name'));
        await act(async () => button('扫描重复语音')!.click());
        expect(vi.mocked(trackEvent).mock.calls).toEqual([
            ['整理重复语音', { 操作: '扫描', 结果: '完成' }],
            ['整理重复语音', { 操作: '合并', 结果: '失败' }],
            ['整理重复语音', { 操作: '扫描', 结果: '完成' }],
            ['整理重复语音', { 操作: '合并', 结果: '完成' }],
            ['整理重复语音', { 操作: '扫描', 结果: '失败' }],
        ]);
    } finally {
        act(() => root.unmount());
        vi.unstubAllGlobals();
    }
});
