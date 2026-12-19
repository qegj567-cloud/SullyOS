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
        return createElement(BackupProgressDialog, {startedAt:stream.startedAt, message:'', progress:0, importProgress:stream});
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
        act(()=>root.render(createElement(BackupProgressDialog, {startedAt:stream.startedAt, message:'正在导出...', progress:36, onCancel:cancel})));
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
