// @vitest-environment jsdom
import React, {act} from 'react';
import {createRoot} from 'react-dom/client';
import {expect, it, vi} from 'vitest';
import ContractActivityFooter, {ContractActivityProvider} from '../components/schedule/ContractActivityFooter';
import {hideContractActivity, startContractActivity} from './contractActivity';
import {CLOUD_GEN_JOBS_KEY} from './cloudGen/types';

it('同时进行的请求分别结束，切换页面仍显示；重开时继续显示已接收的云端日程', () => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    const root = createRoot(document.createElement('div'));
    let finishFirst = () => {}, finishSecond = () => {};
    const statuses = () => document.body.querySelectorAll('.sully-contract-activity');
    try {
        localStorage.setItem(CLOUD_GEN_JOBS_KEY, JSON.stringify([{
            jobId:'job', charId:'alex', charName:'阿月', uuid:'job', purpose:'schedule', status:'running',
            submittedAt:Date.now(), snapshotAt:Date.now(), acceptedAt:Date.now(),
        }]));
        act(() => root.render(<ContractActivityProvider><ContractActivityFooter /></ContractActivityProvider>));
        expect(statuses()).toHaveLength(1);
        expect(statuses()[0].textContent).toContain('阿月正在云端安排日程');
        act(() => {
            finishFirst = startContractActivity('小梨正在写留言');
            finishSecond = startContractActivity('凯安正在读待办');
        });
        act(() => root.render(<ContractActivityProvider><div>桌面</div></ContractActivityProvider>));
        expect(statuses()[0].textContent).toContain('小梨正在写留言');
        act(() => { finishFirst(); finishFirst(); });
        expect(statuses()[0].textContent).not.toContain('小梨');
        expect(statuses()[0].textContent).toContain('凯安');
        act(() => {
            localStorage.removeItem(CLOUD_GEN_JOBS_KEY);
            window.dispatchEvent(new StorageEvent('storage', {key:CLOUD_GEN_JOBS_KEY}));
            finishSecond();
        });
        expect(statuses()).toHaveLength(0);
    } finally {
        act(() => { finishFirst(); finishSecond(); root.unmount(); });
        localStorage.removeItem(CLOUD_GEN_JOBS_KEY);
        vi.unstubAllGlobals();
    }
});

it('界面内已显示的条目收起胶囊，离开后仍在进行的再显示', () => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    const root = createRoot(document.createElement('div'));
    const text = () => document.body.querySelector('.sully-contract-activity')?.textContent ?? '';
    let finish = () => {}, show = () => {};
    try {
        act(() => root.render(<ContractActivityFooter />));
        act(() => { finish = startContractActivity('小明正在写留言', 'entry'); show = hideContractActivity('entry'); });
        expect(text()).toBe('');
        act(() => show());
        expect(text()).toContain('小明正在写留言');
        act(() => finish());
        expect(text()).toBe('');
    } finally {
        act(() => { finish(); show(); root.unmount(); });
        vi.unstubAllGlobals();
    }
});
