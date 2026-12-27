// @vitest-environment jsdom
import React, { act, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import type { CharacterGroup, CharacterProfile } from '../types';
import { ReceiptCastEditor, type CastStep } from '../components/settings/receipts/ReceiptCastEditor';

it('keeps selected roles across groups and requires a portrait for every member', async () => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    const characters = Array.from({ length: 6 }, (_, i) => ({
        id: String(i), name: '演员' + i, groupId: i === 0 ? 'a' : 'b',
        sprites: i ? { chibi: 'room.png' } : {}, vrState: i ? { chibi: { img:'vr.png' } } : {},
    })) as CharacterProfile[];
    const groups = [{ id:'a', name:'一组' }, { id:'b', name:'二组' }] as CharacterGroup[];
    const apply = vi.fn();
    function Harness() {
        const [step, setStep] = useState<CastStep>('members');
        return React.createElement(ReceiptCastEditor, { owners:{characters, characterGroups:groups}, cast:[], step, setStep, onApply:apply });
    }
    const host = document.createElement('div');
    const root = createRoot(host);
    const button = (prefix: string) => Array.from(host.querySelectorAll('button')).find(b => b.textContent?.startsWith(prefix))!;
    const person = (name: string) => Array.from(host.querySelectorAll<HTMLButtonElement>('.receipt-person')).find(b => b.querySelector('span')?.textContent === name)!;
    const click = (el: HTMLButtonElement) => act(() => el.click());
    try {
        await act(async () => root.render(React.createElement(Harness)));
        click(button('一组')); click(person('演员0'));
        click(button('二组'));
        for (const n of [1,2,3,4]) click(person('演员'+n));
        expect(person('演员5').disabled).toBe(true);
        click(button('下一步：选择形象'));
        expect(host.textContent).toContain('演员0 暂无合影形象');
        expect(button('加入小票合影').disabled).toBe(true);
        expect(host.querySelectorAll('.receipt-look')).toHaveLength(5);
        expect(host.textContent).toContain('小小窝');
        expect(host.textContent).toContain('彼方');
        expect(apply).not.toHaveBeenCalled();
    } finally { act(() => root.unmount()); vi.unstubAllGlobals(); }
});
