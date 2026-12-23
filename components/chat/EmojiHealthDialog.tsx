import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import type { Emoji } from '../../types';
import { scanEmojiLibrary, type EmojiScan } from '../../utils/emojiHealth';
import Modal, { MODAL_DANGER_BUTTON_CLASS, MODAL_SECONDARY_BUTTON_CLASS } from '../os/Modal';

type Props = {
    emojis: Emoji[];
    onClose: () => void;
    onRemove: (items: Emoji[]) => Promise<number>;
    onRefreshed: () => void;
};

export default function EmojiHealthDialog({ emojis, onClose, onRemove, onRefreshed }: Props) {
    const [progress, setProgress] = useState(0);
    const [report, setReport] = useState<EmojiScan>();
    const [confirming, setConfirming] = useState(false);
    const [removing, setRemoving] = useState(false);
    const [message, setMessage] = useState('');
    const [error, setError] = useState('');
    useEffect(() => {
        const controller = new AbortController();
        scanEmojiLibrary(emojis, controller.signal, setProgress).then(result => {
            if (!controller.signal.aborted) {
                setReport(result);
                onRefreshed();
            }
        });
        return () => controller.abort();
    }, [emojis, onRefreshed]);
    const problemCount = report ? report.missing.length + report.unavailable.length : 0;
    const remove = async () => {
        if (!report || !problemCount || removing) return;
        setRemoving(true);
        setError('');
        try {
            const checked = await scanEmojiLibrary([...report.missing, ...report.unavailable], new AbortController().signal, () => {});
            const failed = [...checked.missing, ...checked.unavailable];
            const count = failed.length ? await onRemove(failed) : 0;
            setReport({ usable: report.usable.concat(checked.usable), unknown: report.unknown.concat(checked.unknown), missing: [], unavailable: [] });
            setMessage(`已从表情库清除 ${count} 张。` + (count < problemCount ? `其余 ${problemCount - count} 张已跳过。` : ''));
            setConfirming(false);
            onRefreshed();
        } catch { setError('未能完成清除，请重试。'); }
        finally { setRemoving(false); }
    };
    const close = () => { if (!removing) onClose(); };
    const footer = confirming || problemCount > 0 ? <>
        {confirming && <button className={`${MODAL_SECONDARY_BUTTON_CLASS} flex-1 sully-chat-dialog-secondary`} disabled={removing} onClick={() => setConfirming(false)}>返回</button>}
        {problemCount > 0 && <button className={`${MODAL_DANGER_BUTTON_CLASS} flex-1 sully-chat-dialog-danger`} disabled={removing}
            onClick={confirming ? remove : () => setConfirming(true)}>{removing ? '正在复查并清除…' : confirming ? `确认清除 ${problemCount} 张` : `一键清理（${problemCount} 张）`}</button>}
    </> : undefined;
    return createPortal(<Modal chatDialog="emoji-health" isOpen title="刷新与排查表情包" onClose={close} footer={footer}>
        <div className="space-y-3 text-sm leading-relaxed text-slate-600">
            <p className="sully-chat-dialog-desc">检查当前用户的全部分类，含其他角色的专属分类。</p>
            {!report ? <div role="status" className="sully-chat-dialog-note">正在检查 {progress} / {emojis.length} 张…</div> : <>
                <p role="status" className="sully-chat-dialog-note">{message || `可用 ${report.usable.length} 张 · 可清理 ${problemCount} 张 · 待重试 ${report.unknown.length} 张`}</p>
                {!!report.missing.length && <details open className="sully-chat-dialog-section">
                    <summary className="font-medium text-slate-800 sully-chat-dialog-section-title">确认失效（{report.missing.length}）</summary>
                    <p className="mt-1 break-words sully-chat-dialog-desc">{report.missing.map(e => e.name).join('、')}</p>
                </details>}
                {!!report.unavailable.length && <details open className="sully-chat-dialog-section">
                    <summary className="font-medium text-slate-800 sully-chat-dialog-section-title">当前无法显示（{report.unavailable.length}）</summary>
                    <p className="mt-1 break-words sully-chat-dialog-desc">{report.unavailable.map(e => e.name).join('、')}</p>
                    <p className="mt-1 text-xs sully-chat-dialog-note">这些图片打开失败。图床恢复后可能重新可用。</p>
                </details>}
                {!!report.unknown.length && <details className="sully-chat-dialog-section">
                    <summary className="font-medium text-slate-800 sully-chat-dialog-section-title">待重试（{report.unknown.length}）</summary>
                    <p className="mt-1 break-words sully-chat-dialog-desc">{report.unknown.map(e => e.name).join('、')}</p>
                    <p className="mt-1 text-xs sully-chat-dialog-note">网络、权限或图床响应暂时无法确认，可稍后重新排查。</p>
                </details>}
                {!!report.usable.length && <details className="sully-chat-dialog-section">
                    <summary className="font-medium text-slate-800 sully-chat-dialog-section-title">可用（{report.usable.length}）</summary>
                    <p className="mt-1 break-words sully-chat-dialog-desc">{report.usable.map(e => e.name).join('、')}</p>
                </details>}
                {confirming && <p className="text-red-600 sully-chat-dialog-note">将复查这 {problemCount} 张表情，并从当前用户的表情库中移除仍无法打开的条目。</p>}
                {error && <p role="alert" className="text-red-600 sully-chat-dialog-note">{error}</p>}
            </>}
        </div>
    </Modal>, document.body);
}
