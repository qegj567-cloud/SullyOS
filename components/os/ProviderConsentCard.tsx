import React, { useEffect, useId, useReducer, useRef, useState, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import { useLocalBackHandler } from '../../hooks/useLocalBackHandler';
import { useModalOpenMarker } from '../../utils/modalOpenMarker';
import {
    answerProviderConsent,
    grantProviderConsent,
    listDeclinedProviders,
    listProviderConsents,
    pendingProviderConsentHost,
    revokeProviderConsent,
    subscribeProviderConsent,
} from '../../utils/providerConsent';
import { ConfirmDialogCard, CONFIRM_CANCEL_BUTTON_CLASS, confirmButtonClass } from './ConfirmDialog';
import { INLINE_BUTTON_CLASS, ROW_CLASS, ROW_SUB_CLASS, ROW_TITLE_CLASS } from './fieldStyles';

// 几家排队时答完一家会立刻换成下一家，卡片也可能在用户点别处时弹出；刚出现的这段时间不收点按，免得误答。
const ANSWER_GUARD_MS = 400;

function ConsentDialog({ host }: { host: string }) {
    const ref = useRef<HTMLDialogElement>(null);
    const [shownAt] = useState(Date.now);
    const titleId = useId();
    const bodyId = useId();
    // 只能二选一：返回键、Esc 和点遮罩都不关闭
    useLocalBackHandler(() => true, 10_000);
    useModalOpenMarker(true);
    // 用原生 showModal 进浏览器顶层：有的 App 自己就开着 <dialog>，再高的 z-index 也盖不住它
    const show = () => { if (ref.current && !ref.current.open) ref.current.showModal(); };
    useEffect(() => {
        show();
        const element = ref.current;
        return () => element?.close();
    }, []);
    const answer = (agreed: boolean) => {
        if (Date.now() - shownAt >= ANSWER_GUARD_MS) answerProviderConsent(host, agreed);
    };
    // 挂在 body 上，不受聊天美化影响；卡片自带浅底深字
    return createPortal(
        <dialog
            ref={ref}
            aria-labelledby={titleId}
            aria-describedby={bodyId}
            onCancel={event => event.preventDefault()}
            onKeyDown={event => { if (event.key === 'Escape') event.preventDefault(); }}
            onClose={show}
            className="fixed inset-0 m-0 h-full max-h-none w-full max-w-none border-0 bg-black/40 p-4 [color-scheme:light] backdrop:bg-transparent open:flex items-center justify-center"
            style={{ paddingTop: 'calc(var(--safe-top, 0px) + 1rem)', paddingBottom: 'calc(var(--safe-bottom, 0px) + 1rem)' }}
        >
            <ConfirmDialogCard
                title={<span id={titleId}>向模型服务商发送内容</span>}
                variant="info"
                actions={<>
                    <button type="button" onClick={() => answer(false)} className={CONFIRM_CANCEL_BUTTON_CLASS}>不同意</button>
                    <button type="button" onClick={() => answer(true)} className={confirmButtonClass('info')}>同意</button>
                </>}
            >
                <div id={bodyId} className="space-y-2 text-left">
                    <p>以下内容中与当前功能相关的部分，将发送至 <b className="break-all font-mono text-slate-800">{host}</b>：</p>
                    <ul className="list-disc space-y-0.5 pl-5 text-slate-700">
                        <li>聊天消息与图片</li>
                        <li>角色设定、世界书与记忆</li>
                        <li>个人资料</li>
                    </ul>
                    <p className="text-xs leading-relaxed">该服务商由你自行配置，内容的处理适用其隐私政策。同意后不再就此服务商询问，可在设置中撤回。</p>
                </div>
            </ConfirmDialogCard>
        </dialog>,
        document.body,
    );
}

/** 向一家模型服务商首次发送内容之前的确认卡，盖在所有 App 之上，一次只问一家。取舍见 docs/in-use-notices.md。 */
export default function ProviderConsentCard() {
    const host = useSyncExternalStore(subscribeProviderConsent, pendingProviderConsentHost);
    return host ? <ConsentDialog key={host} host={host} /> : null;
}

const formatDate = (timestamp: number) => new Date(timestamp).toLocaleDateString('zh-CN', { year: 'numeric', month: 'long', day: 'numeric' });

/** 设置里的模型服务商列表：已同意的可撤回，这次运行里拒绝过的可改为同意。 */
export function ProviderConsentList({ addToast }: { addToast: (message: string, type: 'error') => void }) {
    const [, refresh] = useReducer((count: number) => count + 1, 0);
    useEffect(() => subscribeProviderConsent(refresh), []);
    // 撤回一开始本机记录就没了，云端清理可能还要几秒；这期间行留在原处显示进行中
    const [revoking, setRevoking] = useState<{ host: string; acceptedAt: number }[]>([]);
    const isRevoking = (host: string) => revoking.some(item => item.host === host);

    const revoke = async (item: { host: string; acceptedAt: number }) => {
        setRevoking(list => [...list, item]);
        try {
            await revokeProviderConsent(item.host);
        } catch (error) {
            // 已经弹了提示，日志只记 warn，免得同一次失败出现两处
            console.warn('[provider-consent] 撤回后清理云端凭据失败', error);
            addToast('已撤回。云端存储的模型凭据未能删除，请在主动消息设置中清空云端数据。', 'error');
        } finally {
            setRevoking(list => list.filter(entry => entry.host !== item.host));
        }
    };

    const agreed = [...revoking, ...listProviderConsents().filter(item => !isRevoking(item.host))]
        .sort((a, b) => b.acceptedAt - a.acceptedAt);
    const declined = listDeclinedProviders().filter(host => !isRevoking(host));
    if (!agreed.length && !declined.length) return <p className="text-xs leading-relaxed text-slate-500">尚未向任何模型服务商发送内容</p>;

    return <div>
        {agreed.map(item => (
            <div key={item.host} className={ROW_CLASS}>
                <div className="min-w-0 flex-1">
                    <span className={`${ROW_TITLE_CLASS} break-all`}>{item.host}</span>
                    <span className={ROW_SUB_CLASS}>同意日期：{formatDate(item.acceptedAt)}</span>
                </div>
                <button type="button" aria-label={`撤回对 ${item.host} 的同意`} disabled={isRevoking(item.host)} onClick={() => void revoke(item)} className={INLINE_BUTTON_CLASS}>
                    {isRevoking(item.host) ? '正在撤回…' : '撤回'}
                </button>
            </div>
        ))}
        {declined.map(host => (
            <div key={host} className={ROW_CLASS}>
                <div className="min-w-0 flex-1">
                    <span className={`${ROW_TITLE_CLASS} break-all`}>{host}</span>
                    <span className={ROW_SUB_CLASS}>未同意</span>
                </div>
                <button type="button" aria-label={`同意向 ${host} 发送内容`} onClick={() => grantProviderConsent(host)} className={INLINE_BUTTON_CLASS}>同意</button>
            </div>
        ))}
    </div>;
}
