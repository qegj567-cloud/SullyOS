// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it } from 'vitest';
import { StaffPortrait } from '../../components/bank/CafePosterTheme';
import { initialBankState, migrateBankStateToV3 } from './bankMigration';

it('旧系统团子直接画在本地，自定义头像失败可回落，换图后重新加载', async () => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    const old = initialBankState('2026-12-10');
    const original = { ...old.shop.staff[0], inHouseCat: undefined, mochiConfig: undefined, showMochi: false,
        name: '系统', avatar: 'https://sharkpan.xyz/f/gXayCw/XT.png' };
    old.shop.staff = [original];
    const host = document.createElement('div');
    const root = createRoot(host);
    const render = async (staff: typeof old.shop.staff[number]) => act(async () => root.render(React.createElement(StaffPortrait, { staff })));
    try {
        await render(migrateBankStateToV3(old, [], '2026-12-10').shop.staff[0]);
        expect(host.querySelector('svg.cafe-portrait path')).toBeTruthy();
        expect(host.querySelector('img')).toBeNull();
        await render({ ...original, avatar: 'https://example.invalid/portrait.png' });
        await act(async () => host.querySelector('img')!.dispatchEvent(new Event('error')));
        expect(host.querySelector('svg.cafe-portrait path')).toBeTruthy();
        await render({ ...original, avatar: 'https://example.invalid/new.png' });
        expect(host.querySelector('img')?.src).toBe('https://example.invalid/new.png');
    } finally { act(() => root.unmount()); }
});
