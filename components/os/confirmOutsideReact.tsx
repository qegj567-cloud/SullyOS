import { createRoot } from 'react-dom/client';
import ConfirmDialog from './ConfirmDialog';
import type { ConfirmRequestOptions } from '../../hooks/useConfirmDialog';

/**
 * 给组件外的流程（utils 里的工具调用等）拉起应用内确认框，组件里照旧用 useConfirmDialog。
 * 每次临时挂一个 React 根到 body 上，选完就卸掉；没有 document 的环境（单测、Worker）按拒绝处理。
 * 层级默认 10010：调用方可能在全屏活动浮层里，浮层更高时传 zIndex，见 docs/destructive-confirmations.md。
 */
export function confirmOutsideReact(req: ConfirmRequestOptions, zIndex = 10010): Promise<boolean> {
    if (typeof document === 'undefined' || !document.body) return Promise.resolve(false);
    const host = document.createElement('div');
    document.body.appendChild(host);
    const root = createRoot(host);
    return new Promise(resolve => {
        let done = false;
        const settle = (confirmed: boolean) => {
            if (done) return;
            done = true;
            // 在点击回调里同步卸载根会触发 React 警告，挪到下一拍
            setTimeout(() => { root.unmount(); host.remove(); resolve(confirmed); }, 0);
        };
        root.render(
            <ConfirmDialog
                isOpen
                title={req.title}
                // 调用方多从 .ts 里传纯文字，保留其中的换行
                message={<div className="whitespace-pre-wrap break-words">{req.message}</div>}
                confirmText={req.confirmText ?? '确认'}
                cancelText={req.cancelText ?? '取消'}
                variant={req.variant ?? 'danger'}
                confirmDelaySeconds={req.confirmDelaySeconds}
                portal
                zIndex={zIndex}
                onConfirm={() => settle(true)}
                onCancel={() => settle(false)}
            />,
        );
    });
}
