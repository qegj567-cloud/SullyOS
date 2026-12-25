// @vitest-environment jsdom
import React from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, expect, it, vi } from 'vitest';
import AmsgOwnerConflictNotice from '../components/AmsgOwnerConflictNotice';
import { ActiveMsgClient } from './activeMsgClient';
import { ActiveMsgStore } from './activeMsgStore';
import * as charCleanup from './amsg2CharCleanup';
import { AMSG_OWNER_CHECK_AFTER_IMPORT_LS_KEY as MARK } from './amsgCloudCheckMark';
import * as reconcile from './amsgOwnerReconcile';
import { openSpaceDB } from './db';
import { commitSpaceRows } from './userSpaceData';

vi.mock('../context/OSContext', () => ({ useOS: () => ({ isDataLoaded: true, characters: [{ id: 'a', name: '小明' }], addToast: () => {} }) }));
afterEach(() => { vi.restoreAllMocks(); });

it('恢复后重启：清理云端无主的角色并销账，再按「来自备份」的口径提示停用的角色', async () => {
    await commitSpaceRows(await openSpaceDB('default'), { characters: [{ id: 'a', name: '小明' }] }, true);
    vi.spyOn(ActiveMsgStore, 'getGlobalConfig').mockResolvedValue({ workerUrl: 'https://w.test' } as any);
    vi.spyOn(ActiveMsgClient, 'listAllTasks').mockResolvedValue([{ uuid: 't-a', charId: 'a' }, { uuid: 't-gone', charId: 'gone' }]);
    vi.spyOn(ActiveMsgClient, 'listLlmCredentials').mockResolvedValue([]);
    const cancel = vi.spyOn(ActiveMsgClient, 'cancelTask').mockResolvedValue({ uuid: '', alreadyGone: false });
    vi.spyOn(charCleanup, 'purgeCloudCharById').mockResolvedValue({ status: 'cleared', keys: [] });
    vi.spyOn(reconcile, 'findCloudOwnerConflicts').mockResolvedValue([{ id: 'a', name: '小明', retired: true }]);
    localStorage.setItem(MARK, 'https://w.test');
    const host = document.createElement('div');
    document.body.append(host);
    const root = createRoot(host);
    root.render(React.createElement(AmsgOwnerConflictNotice));
    await vi.waitFor(() => expect(document.body.textContent).toContain('导入的备份包含以下角色'));
    expect(cancel.mock.calls).toEqual([['t-gone']]);
    expect(localStorage.getItem(MARK)).toBeNull();
    root.unmount();
});
