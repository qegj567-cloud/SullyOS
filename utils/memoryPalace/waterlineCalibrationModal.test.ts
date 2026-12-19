// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import WaterlineCalibrationModal from '../../components/chat/WaterlineCalibrationModal';
import { DB, openDB } from '../db';
import { getReliableMemoryPalaceHighWaterMark } from './highWaterMark';
import { trackEvent } from '../analytics';

vi.mock('../analytics', () => ({ trackEvent: vi.fn() }));

it('查看三条日期参考、重选、关闭和确认；统计只有固定结果', async () => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    const charId = 'calibration-ui';
    const db = await openDB();
    const tx = db.transaction('memory_nodes', 'readwrite');
    for (let i = 1; i <= 4; i++) tx.objectStore('memory_nodes').put({
        charId, id: 'reverse-' + (5 - i), content: '记忆原文' + i, createdAt: new Date(2026, 9, i).getTime(),
    });
    await new Promise<void>((resolve, reject) => { tx.oncomplete = () => resolve(); tx.onerror = () => reject(tx.error); });
    const end = await DB.saveMessage({ charId, role: 'user', type: 'text', content: '这句已经总结' });
    await DB.saveMessage({ charId, role: 'assistant', type: 'text', content: '这句还要整理' });
    const messages = await DB.getMessagesByCharId(charId, true);
    const onSaved = vi.fn(), onClose = vi.fn();
    const host = document.createElement('div');
    const root = createRoot(host);
    const render = async (key: string) => {
        await act(async () => root.render(React.createElement(WaterlineCalibrationModal, {
            key, charId, name: '角色名字', messages, onSaved, onClose,
        })));
        // Queue a transaction after both reference reads and flush their React updates.
        await act(async () => {
            const reads = db.transaction(['memory_nodes', 'assets'], 'readwrite');
            await new Promise<void>((resolve, reject) => {
                reads.oncomplete = () => resolve();
                reads.onerror = () => reject(reads.error);
            });
        });
        expect(host.querySelectorAll('ol li')).toHaveLength(3);
    };
    const click = async (text: string) => {
        const button = Array.from(host.querySelectorAll('button')).find(el => el.textContent?.includes(text) || el.getAttribute('aria-label') === text);
        expect(button).toBeDefined();
        await act(async () => button!.click());
    };
    try {
        await render('first');
        expect(Array.from(host.querySelectorAll('li p'), el => el.textContent)).toEqual(['记忆原文4', '记忆原文3', '记忆原文2']);
        await click('这句已经总结');
        expect(host.textContent).toContain('共 1 条');
        expect(host.textContent).toMatch(/下一条待整理.*这句还要整理/);
        await click('重新选点');
        await click('关闭');
        expect(onClose).toHaveBeenCalledOnce();
        expect(await getReliableMemoryPalaceHighWaterMark(charId)).toBe(0);
        await render('again');
        await click('这句已经总结');
        await click('已核对范围，继续');
        const finalButton = () => Array.from(document.body.querySelectorAll('button')).find(el => el.textContent?.includes('整段已整理，推进水位'))!;
        expect(document.body.textContent).toContain('需要你手动补记');
        expect(finalButton().disabled).toBe(true);
        await act(async () => finalButton().click());
        expect(await getReliableMemoryPalaceHighWaterMark(charId)).toBe(0);
        await act(async () => { window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })); });
        expect(host.textContent).toContain('最后一条已整理的原文');
        expect(onSaved).not.toHaveBeenCalled();
        expect(await getReliableMemoryPalaceHighWaterMark(charId)).toBe(0);
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
        try {
            await click('已核对范围，继续');
            expect(finalButton().disabled).toBe(true);
            for (let second = 0; second < 3; second++) await act(async () => { vi.advanceTimersByTime(1000); });
            expect(finalButton().disabled).toBe(false);
        } finally { vi.useRealTimers(); }
        await act(async () => { finalButton().click(); });
        await vi.waitFor(() => expect(onSaved).toHaveBeenCalledOnce(), { timeout: 5000 });
        expect(await getReliableMemoryPalaceHighWaterMark(charId)).toBe(end);
        expect(vi.mocked(trackEvent).mock.calls).toEqual([
            ['手动线校准', { 结果: '退出' }], ['手动线校准', { 结果: '已校准' }],
        ]);
    } finally { await act(async () => root.unmount()); }
}, 10000);
