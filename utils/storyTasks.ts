/**
 * 同一条剧情里改归档或原文的操作互斥：归档、重新总结、拆开、删除楼层同一时间只有一件在做。
 * 编辑剧情设置也与它们互斥：要先等它们结束或由用户停止，才能进编辑页；编辑期间不自动归档。
 * 界面怎么询问用户见 hooks/useStoryTaskGuard.tsx。状态只在内存里，刷新后清空。
 */
export interface StoryTask {
    /** archive、floors 会改楼层；regenerate、roleMemory 只改档案内容或回执，期间可以续写。 */
    kind: 'archive' | 'regenerate' | 'floors' | 'roleMemory';
    /** 接在「正在」后面，如「归档剧情」。 */
    label: string;
    /** 同一个信号代表同一轮操作：一轮里分几步做时，里层再占一次算同一件。 */
    signal?: AbortSignal;
    /** 用户可以中途停止时给。 */
    stop?: () => void;
    /** 从编辑页发起、进度也显示在编辑页里的，打开编辑页不用先停它。 */
    inEditor?: boolean;
}

export class StoryBusyError extends Error {
    constructor(task: StoryTask) {
        super(`正在${task.label}，请稍候再操作`);
        this.name = 'StoryBusyError';
    }
}

const STOP_WAIT_MS = 10_000;
const tasks = new Map<string, { task: StoryTask; released: Promise<void> }>();
const editing = new Set<string>();
const listeners = new Set<() => void>();
const notify = () => listeners.forEach(listener => listener());

export const getStoryTask = (entryId: string): StoryTask | undefined => tasks.get(entryId)?.task;
export const isStoryEditing = (entryId: string): boolean => editing.has(entryId);

export function subscribeStoryTasks(listener: () => void): () => void {
    listeners.add(listener);
    return () => { listeners.delete(listener); };
}

/** 占用这条剧情直到 work 结束。已被别的操作占用时抛 StoryBusyError。 */
export async function runStoryTask<T>(entryId: string, task: StoryTask, work: () => Promise<T>): Promise<T> {
    const current = getStoryTask(entryId);
    if (current) {
        if (task.signal && current.signal === task.signal) return work();
        throw new StoryBusyError(current);
    }
    let release!: () => void;
    tasks.set(entryId, { task, released: new Promise(resolve => { release = resolve; }) });
    notify();
    try {
        return await work();
    } finally {
        tasks.delete(entryId);
        release();
        notify();
    }
}

/** 停止占用中的操作并等它真正退出。部分中转不能立即中断请求，等不到时返回 false，由用户稍后再试。 */
export async function stopStoryTask(entryId: string): Promise<boolean> {
    const current = tasks.get(entryId);
    if (!current) return true;
    current.task.stop?.();
    let timer!: ReturnType<typeof setTimeout>;
    const timeout = new Promise<false>(resolve => { timer = setTimeout(() => resolve(false), STOP_WAIT_MS); });
    const stopped = await Promise.race([current.released.then(() => true as const), timeout]);
    clearTimeout(timer);
    return stopped;
}

/** 编辑页开着时调用，离开时调用返回的函数。 */
export function holdStoryEditing(entryId: string): () => void {
    editing.add(entryId);
    return () => { editing.delete(entryId); };
}
