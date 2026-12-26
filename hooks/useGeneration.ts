import { useCallback, useEffect, useMemo, useRef, useSyncExternalStore } from 'react';
import type { ErrorAdvice } from '../utils/errorSelfCheck';
import {
    dismissGeneration, getGenerationState, onGenerationSettled, runGeneration, stopGeneration, subscribeGenerations,
    type GenerationOutcome, type GenerationTurn,
} from '../utils/generationRuns';

/** GenerationStatus 需要的那几项。自己管状态的页面照这个形状拼一份也能用它。 */
export interface GenerationView {
    running: boolean;
    /** 「生成中」那句话；没在跑时为空串。 */
    label: string;
    /** 等自动重试时的「服务繁忙，正在重试（1/2）」，跟在 label 后面显示，不顶掉进度。不用 GenerationStatus 的页面用 generationText 拼。 */
    notice?: string;
    failure: ErrorAdvice | null;
    /** 还能不能停，开始写库后为 false。不传按能停处理。 */
    canStop?: boolean;
    stop: () => void;
    dismiss: () => void;
}

export interface Generation extends GenerationView {
    /** 见 runGeneration：不抛错，成功返回结果，没发起、停止、失败返回 undefined。 */
    run: <T>(label: string, task: (gen: GenerationTurn) => Promise<T>) => Promise<T | undefined>;
}

/** 自己写「生成中」那行文字的页面用：进度在前，等自动重试时接上那句话。 */
export const generationText = ({ label, notice }: Pick<GenerationView, 'label' | 'notice'>): string => [label, notice].filter(Boolean).join(' · ');

/**
 * 订阅一个 key 的生成状态。
 * onSettled：这个 key 的一轮结束（成功、失败、停止）时调用。只放和这一项有关的界面动作（弹出结果、带回输入）：
 * 离开这一项后就收不到了。列表、存档的重新读库用 useGenerationsSettled。
 */
export function useGeneration(key: string, { onSettled }: { onSettled?: (outcome: GenerationOutcome) => void } = {}): Generation {
    const read = () => getGenerationState(key);
    // 第三个参数给 renderToStaticMarkup 用（聊天美化预览），缺了会抛错
    const state = useSyncExternalStore(subscribeGenerations, read, read);
    const settledRef = useRef(onSettled);
    settledRef.current = onSettled;
    useEffect(() => onGenerationSettled((settled, outcome) => { if (settled === key) settledRef.current?.(outcome); }), [key]);

    const run = useCallback<Generation['run']>((label, task) => runGeneration(key, label, task), [key]);
    const stop = useCallback(() => { stopGeneration(key); }, [key]);
    const dismiss = useCallback(() => dismissGeneration(key), [key]);
    return useMemo(() => ({
        running: state.status === 'running',
        label: state.status === 'running' ? state.label : '',
        notice: state.status === 'running' ? state.notice : undefined,
        failure: state.status === 'failed' ? state.failure : null,
        canStop: state.status === 'running' && state.canStop,
        run, stop, dismiss,
    }), [state, run, stop, dismiss]);
}

/**
 * key 以 prefix 开头的任何一轮结束时调用，用来重新读库；读库出错在这里记日志。
 * 由持有列表或存档的那一层订阅：生成途中可以退回列表、关掉弹窗、翻到别的条目，那时已经没有人订阅单个 key，
 * 列表不更新的话，再点开拿到的就是旧内容，会重复请求或把新结果盖掉。
 */
export function useGenerationsSettled(prefix: string, onSettled: (key: string, outcome: GenerationOutcome) => void | Promise<void>): void {
    const settledRef = useRef(onSettled);
    settledRef.current = onSettled;
    useEffect(() => onGenerationSettled(async (key, outcome) => {
        if (!key.startsWith(prefix)) return;
        try { await settledRef.current(key, outcome); }
        catch (error) { console.warn(`[生成] 结束后重新读库失败（${key}）`, error); }
    }), [prefix]);
}
