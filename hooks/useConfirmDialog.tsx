import React, { useCallback, useEffect, useRef, useState } from 'react';
import ConfirmDialog from '../components/os/ConfirmDialog';

export interface ConfirmRequestOptions {
    title: string;
    message: React.ReactNode;
    confirmText?: string;
    cancelText?: string;
    variant?: 'danger' | 'warning' | 'info';
    confirmDelaySeconds?: number;
}
export interface ChoiceRequestOptions extends ConfirmRequestOptions { alternativeText: string }
export type ConfirmChoice = 'confirm' | 'alternative' | 'cancel';

/**
 * 基于 Promise 的应用内二次确认 Hook。
 * 页面级组件可直接默认渲染（便于限定在家园小手机作用域及常规单测宿主节点内）；
 * 页面离开后一律按取消处理：已弹出的当即结清，之后再请求的不再弹出。
 * 有两种做法可选时用 requestChoice：返回键、点遮罩、「取消」和离开页面都是 'cancel'，不会被当成选了第二种。
 * 若调用方自身位于 <Modal> 或带 transform 的抽屉内部，请传 `{ portal: true }`。
 */
export function useConfirmDialog(options?: { portal?: boolean; zIndex?: number }): {
    requestConfirm: (req: ConfirmRequestOptions) => Promise<boolean>;
    requestChoice: (req: ChoiceRequestOptions) => Promise<ConfirmChoice>;
    confirmDialog: React.ReactNode;
} {
    const [pending, setPending] = useState<(ConfirmRequestOptions & { alternativeText?: string }) | null>(null);
    const resolverRef = useRef<((choice: ConfirmChoice) => void) | null>(null);
    const goneRef = useRef(false);

    // 必须在调用 resolve 前先清空 ref 和状态，否则确认后连续弹第二个确认框时会被旧 settle 清掉。
    const settle = useCallback((choice: ConfirmChoice) => {
        const resolve = resolverRef.current;
        resolverRef.current = null;
        setPending(null);
        resolve?.(choice);
    }, []);

    const ask = useCallback((req: ConfirmRequestOptions & { alternativeText?: string }): Promise<ConfirmChoice> => {
        // 页面已离开，没有地方弹出，按没有同意处理，不能让等结果的任务一直挂着。
        if (goneRef.current) return Promise.resolve('cancel');
        if (resolverRef.current) {
            const prevResolve = resolverRef.current;
            resolverRef.current = null;
            prevResolve('cancel');
        }
        return new Promise<ConfirmChoice>((resolve) => {
            resolverRef.current = resolve;
            setPending(req);
        });
    }, []);
    const requestConfirm = useCallback(async (req: ConfirmRequestOptions) => await ask(req) === 'confirm', [ask]);

    useEffect(() => {
        goneRef.current = false;
        return () => {
            goneRef.current = true;
            const resolve = resolverRef.current;
            resolverRef.current = null;
            resolve?.('cancel');
        };
    }, []);

    const confirmDialog = (
        <ConfirmDialog
            isOpen={!!pending}
            title={pending?.title ?? ''}
            message={pending?.message ?? ''}
            confirmText={pending?.confirmText ?? '确认'}
            cancelText={pending?.cancelText ?? '取消'}
            variant={pending?.variant ?? 'danger'}
            confirmDelaySeconds={pending?.confirmDelaySeconds}
            portal={options?.portal}
            zIndex={options?.zIndex}
            alternativeText={pending?.alternativeText}
            onAlternative={() => settle('alternative')}
            onConfirm={() => settle('confirm')}
            onCancel={() => settle('cancel')}
        />
    );

    return { requestConfirm, requestChoice: ask, confirmDialog };
}
