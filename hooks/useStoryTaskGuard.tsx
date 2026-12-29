import { useCallback, useSyncExternalStore } from 'react';
import { useOS } from '../context/OSContext';
import { getStoryTask, stopStoryTask, subscribeStoryTasks, type StoryTask } from '../utils/storyTasks';
import { useConfirmDialog } from './useConfirmDialog';

/** 订阅一条剧情正在进行的互斥操作。 */
export function useStoryTask(entryId: string): StoryTask | undefined {
    const read = () => getStoryTask(entryId);
    return useSyncExternalStore(subscribeStoryTasks, read, read);
}

/**
 * 发起互斥操作前先问一次：空闲返回 true；被占用时请用户选择继续等待，或停止那件事再做这件。
 * action 接在「才能」后面，如「编辑设置」。返回 false 时不要继续。
 */
export function useStoryTaskGuard() {
    const { addToast } = useOS();
    const { requestConfirm, confirmDialog } = useConfirmDialog({ portal: true });
    const ensureStoryFree = useCallback(async (entryId: string, action: string): Promise<boolean> => {
        const task = getStoryTask(entryId);
        if (!task) return true;
        if (!task.stop) {
            addToast(`正在${task.label}，请稍候再操作`, 'info');
            return false;
        }
        const ok = await requestConfirm({
            title: `正在${task.label}`,
            message: `需先停止，才能${action}。已完成的内容会保留，未完成的部分不作更改。`,
            confirmText: '停止', cancelText: '继续等待', variant: 'warning',
        });
        if (!ok) return false;
        // 弹窗开着时那件事可能已经结束，又换成了另一件；只停用户同意停的那件
        if (getStoryTask(entryId) === task && !await stopStoryTask(entryId)) {
            addToast(`${task.label}尚未完全停止，请稍后重试`, 'info');
            return false;
        }
        const next = getStoryTask(entryId);
        if (next) addToast(`正在${next.label}，请稍候再操作`, 'info');
        return !next;
    }, [addToast, requestConfirm]);
    return { ensureStoryFree, storyTaskDialog: confirmDialog };
}
