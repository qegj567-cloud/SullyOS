// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, expect, it, vi } from 'vitest';
import type { VRLetter } from '../../types';
import { PostOfficePanel } from '../../apps/VRWorldApp';
import * as analytics from '../analytics';
import { DB } from '../db';
import { PostOffice } from './postOffice';

afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); localStorage.clear(); });

it('sends the chosen draft independently of other drafts and uses one remaining quota slot', async () => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    const drafts: VRLetter[] = ['留在这里', '寄给远方', '好'.repeat(10000)].map((content, i) => ({
        id: String(i), createdAt: i, pen: '邮差', content, box: 'outbox', status: 'queued',
    }));
    localStorage.setItem('vr_po_send_quota', JSON.stringify({ count: 4, windowStart: Date.now() }));
    vi.spyOn(DB, 'getVRLetters').mockImplementation(async () => drafts);
    const save = vi.spyOn(DB, 'saveVRLetters').mockImplementation(async letters => {
        for (const letter of letters) Object.assign(drafts.find(d => d.id === letter.id)!, letter);
    });
    vi.spyOn(PostOffice, 'fetchMyStats').mockResolvedValue([]);
    const track = vi.spyOn(analytics, 'trackEvent').mockImplementation(() => {});
    const upload = vi.spyOn(PostOffice, 'uploadLetters').mockRejectedValueOnce(Error('offline')).mockResolvedValueOnce(['receipt']);
    const host = document.createElement('div');
    const root = createRoot(host);
    const controls = () => [...host.querySelectorAll('button')].filter(b => b.textContent === '只寄这封');
    try {
        await act(async () => root.render(React.createElement(PostOfficePanel, { characters: [], userName: '测试' })));
        expect(controls()).toHaveLength(3);
        expect(controls()[2].disabled).toBe(true);
        await act(async () => controls()[1].click());
        expect(save).not.toHaveBeenCalled();
        expect(track).not.toHaveBeenCalled();
        await act(async () => { controls()[1].click(); controls()[1].click(); });
        expect(track.mock.calls).toEqual([['单封寄出漂流信']]);
        expect(upload).toHaveBeenCalledTimes(2);
        expect(upload).toHaveBeenLastCalledWith([{ pen: '邮差', content: '寄给远方' }]);
        expect(drafts.map(l => l.status)).toEqual(['queued', 'sent', 'queued']);
        expect(drafts[1].remoteId).toBe('receipt');
        expect(controls()).toHaveLength(2);
        expect(controls().every(button => button.disabled)).toBe(true);
    } finally { await act(async () => root.unmount()); }
});
