// @vitest-environment jsdom
import {act, createElement} from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import {createImportProgress} from './backupImportProgress';
import BackupProgressDialog from '../components/settings/BackupProgressDialog';

it('updates just the dialog during import and leaves export controls intact', () => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    const host = document.createElement('div');
    const root = createRoot(host);
    const stream = createImportProgress();
    let renders = 0;
    function Settings() {
        renders++;
        return createElement(BackupProgressDialog, {startedAt:0, message:'', progress:0, importProgress:stream});
    }
    try {
        stream.publish({message:'正在校验备份分片…\n当前部分：聊天记录\n条目：22824/42457', progress:5.26, itemDone:22824,itemTotal:42457});
        act(()=>root.render(createElement(Settings)));
        expect(host.textContent).toContain('本项 53.7%');
        expect(host.textContent).toContain('总进度约 5.2%');
        act(()=>stream.publish({message:'正在恢复素材...\n当前部分：聊天记录\n条目：512/42457\n当前文件：a.jpg', progress:35.14, itemDone:512,itemTotal:42457}));
        expect(host.textContent).toContain('a.jpg');
        expect(host.textContent).toContain('本项 1.2%');
        expect(host.querySelectorAll('[role=progressbar]')).toHaveLength(2);
        expect(renders).toBe(1);
        const cancel = vi.fn();
        act(()=>root.render(createElement(BackupProgressDialog, {startedAt:0, message:'正在导出...', progress:36, onCancel:cancel})));
        act(()=>stream.publish({message:'late',progress:80}));
        expect(host.textContent).not.toContain('late');
        expect(host.querySelectorAll('[role=progressbar]')).toHaveLength(1);
        act(()=>host.querySelector('button')!.click());
        expect(cancel).toHaveBeenCalledOnce();
    } finally {
        act(()=>root.unmount());
        vi.unstubAllGlobals();
    }
});

it('等待用户确认的时间不计入用时，确认完立即反映', async () => {
    vi.useFakeTimers({ toFake: ['performance', 'setInterval', 'clearInterval', 'setTimeout', 'clearTimeout'] });
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    const host = document.createElement('div'), root = createRoot(host), stream = createImportProgress();
    try {
        act(() => root.render(createElement(BackupProgressDialog, { startedAt: 0, message: '', progress: 0, importProgress: stream })));
        await act(async () => { vi.advanceTimersByTime(3000); });
        expect(host.textContent).toContain('已用 00:03');
        let answer!: (ok: boolean) => void;
        const waiting = stream.waitFor(new Promise<boolean>(resolve => { answer = resolve; }));
        await act(async () => { vi.advanceTimersByTime(60_000); });
        await act(async () => { answer(true); expect(await waiting).toBe(true); vi.advanceTimersByTime(1000); });
        expect(host.textContent).toContain('已用 00:04');
    } finally { act(() => root.unmount()); vi.useRealTimers(); vi.unstubAllGlobals(); }
});
