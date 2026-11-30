// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import GroupTopicDate from '../../components/chat/GroupTopicDate';
import { DB } from '../db';
import type { Message } from '../../types';

it('从旧盒原消息恢复日期，切到缺原文或不同群的盒子时清掉旧日期', async () => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    const read = vi.spyOn(DB, 'getMessageById').mockImplementation(async id => id > 2 ? null : ({
        id, groupId: 'g', timestamp: new Date(2025, 11, 30 + id).getTime(),
    } as Message));
    const host = document.createElement('div');
    const root = createRoot(host);
    const box = { groupId: 'g', sourceStartMessageId: 1, sourceEndMessageId: 2 };
    try {
        const show = (props: React.ComponentProps<typeof GroupTopicDate>['box']) =>
            act(async () => root.render(React.createElement(GroupTopicDate, { box: props })));
        await show(box);
        expect(host.textContent).toContain('2025-12-31 至 2026-01-01');
        await show({ ...box, groupId: 'other' });
        expect(host.textContent).toBe('');
        await show({ ...box, sourceEndMessageId: 3 });
        expect(host.textContent).toBe('');
        read.mockClear();
        await show({ ...box, sourceDateRange: '2021-01-01' });
        expect(host.textContent).toContain('2021-01-01');
        expect(read).not.toHaveBeenCalled();
    } finally {
        await act(async () => root.unmount());
        read.mockRestore();
        vi.unstubAllGlobals();
    }
});
