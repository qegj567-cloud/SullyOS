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
 * onSettled：这个 key 的一轮结束（成功、失败、停止）时调用，发起它的可能是已经卸载的那份页面，所以在这里重新读库刷新界面。
 */
export function useGeneration(key: string, { onSettled }: { onSettled?: (outcome: GenerationOutcome) => void } = {}): Generation {
    const read = () => getGenerationState(key);
    // 第三个参数给 renderToStaticMarkup 用（聊天美化预览），缺了会抛错
    const state = useSyncExternalStore(subscribeGenerations, read, read);
    const settledRef = useRef(onSettled);
    settledRef.current = onSettled;
    useEffect(() => onGenerationSettled(key, outcome => settledRef.current?.(outcome)), [key]);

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
