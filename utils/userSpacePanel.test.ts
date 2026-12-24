// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import UserSpacePanel from '../components/user/UserSpacePanel';
import { saveUserSpaces } from './userSpaces';

vi.mock('../context/OSContext', () => ({ useOS: () => ({ userProfile: { name: '用户' }, addToast: () => {} }) }));
vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);

it('按钮和管理列表用同一个名字：默认空间没改过名写「默认用户」，其他空间照用户起的', async () => {
    saveUserSpaces([{ id: 'default', name: '用户' }, { id: 'u_other', name: '用户' }]);
    const host = document.createElement('div'), root = createRoot(host);
    await act(async () => root.render(createElement(UserSpacePanel)));
    const button = (text: string) => Array.from(host.querySelectorAll('button')).find(node => node.textContent === text);
    expect(button('默认用户 · 当前')).toBeDefined();
    expect(button('用户')).toBeDefined();
    await act(async () => button('管理用户')!.click());
    expect(Array.from(host.querySelectorAll('span')).map(node => node.textContent)).toEqual(['用户']);
    await act(async () => root.unmount());
});
