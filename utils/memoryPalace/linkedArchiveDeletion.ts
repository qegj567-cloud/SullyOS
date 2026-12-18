import type { MemoryFragment } from '../../types';

export type LinkedArchiveDeletionChoice = 'delete' | 'keep';
export const LINKED_ARCHIVE_DELETED = 'sully:linked-archive-deleted';
export interface LinkedArchiveDeletionDetail { charId: string; nodeId: string; choice: LinkedArchiveDeletionChoice }

export function applyLinkedArchiveDeletion(memories: MemoryFragment[], nodeId: string, choice: LinkedArchiveDeletionChoice): MemoryFragment[] {
    if (choice === 'delete') return memories.filter(memory => memory.palaceMemoryId !== nodeId);
    return memories.map(memory => {
        if (memory.palaceMemoryId !== nodeId) return memory;
        // Keep the original archive snapshot, not the current palace text.
        const { palaceMemoryId: _link, ...snapshot } = memory;
        return snapshot;
    });
}

/** A separate cancel action means dismissing the dialog never means “keep and delete”. */
export function askLinkedArchiveDeletion(): Promise<LinkedArchiveDeletionChoice | null> {
    return new Promise(resolve => {
        const previousFocus = document.activeElement;
        const dialog = document.createElement('dialog');
        dialog.setAttribute('aria-label', '同步删除日度记忆');
        dialog.style.cssText = 'max-width:360px;width:calc(100% - 40px);padding:24px;border:1px solid #e2e8f0;border-radius:20px;background:white;color:#334155;box-shadow:0 20px 80px #0005;';
        const message = document.createElement('p');
        message.textContent = '神经链接的日度记忆中，有该记忆的备份，您需要同步删除吗？';
        message.style.cssText = 'font-size:15px;line-height:1.7;margin:0 0 16px;';
        dialog.append(message);
        let settled = false;
        const finish = (choice: LinkedArchiveDeletionChoice | null) => {
            if (settled) return;
            settled = true; dialog.close(); dialog.remove();
            if (previousFocus instanceof HTMLElement && previousFocus.isConnected) previousFocus.focus();
            resolve(choice);
        };
        for (const [label, choice] of [
            ['是，删除', 'delete'],
            ['否，取消链接并保留原始快照', 'keep'],
            ['取消本次删除', null],
        ] as const) {
            const button = document.createElement('button');
            button.textContent = label; button.type = 'button';
            button.style.cssText = `display:block;width:100%;padding:12px;margin-top:8px;border:0;border-radius:12px;font-size:14px;cursor:pointer;background:${choice === 'delete' ? '#fef2f2' : '#f1f5f9'};color:${choice === 'delete' ? '#b91c1c' : '#334155'};`;
            button.onclick = () => finish(choice);
            // Initial focus on cancel avoids accidental Enter deleting a backup.
            if (choice === null) button.autofocus = true;
            dialog.append(button);
        }
        dialog.addEventListener('cancel', event => { event.preventDefault(); finish(null); });
        document.body.append(dialog);
        dialog.showModal();
    });
}
