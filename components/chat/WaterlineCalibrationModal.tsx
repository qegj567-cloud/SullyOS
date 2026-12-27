import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { Message } from '../../types';
import { trackEvent } from '../../utils/analytics';
import { getReliableMemoryPalaceHighWaterMark } from '../../utils/memoryPalace/highWaterMark';
import { formatRangeTimestamp } from '../../utils/memoryPalace/rangeMessagePage';
import { calibrateWaterline, loadCalibrationMemories, WaterlineBusyError, WaterlineChangedError, type CalibrationMemory } from '../../utils/memoryPalace/waterlineCalibration';
import { createChatMessageMatcher, readableChatMessageText as preview, searchableChatMessageText } from '../../utils/chatMessageSearch';
import Modal from '../os/Modal';
import SearchField from '../os/SearchField';
import { useConfirmDialog } from '../../hooks/useConfirmDialog';

interface Props {
    charId: string;
    name: string;
    messages: Message[];
    onClose: () => void;
    onSaved: () => void;
}

export default function WaterlineCalibrationModal({ charId, name, messages, onClose, onSaved }: Props) {
    const [references, setReferences] = useState<CalibrationMemory[]>([]);
    const [hwm, setHwm] = useState<number | null>(null);
    const [query, setQuery] = useState('');
    const [page, setPage] = useState(0);
    const [selected, setSelected] = useState<Message | null>(null);
    const [error, setError] = useState('');
    const [stale, setStale] = useState(false);
    const [saving, setSaving] = useState(false);
    const [confirming, setConfirming] = useState(false);
    const { requestConfirm, confirmDialog } = useConfirmDialog({ portal: true });
    const busy = useRef(false);
    const mounted = useRef(false);
    useEffect(() => {
        let active = true;
        mounted.current = true;
        Promise.all([loadCalibrationMemories(charId), getReliableMemoryPalaceHighWaterMark(charId)])
            .then(([nodes, boundary]) => {
                if (active) { setReferences(nodes); setHwm(boundary); }
            }).catch(() => {
                if (!active) return;
                setError('读取宫殿记忆失败，请关闭后重试。');
                trackEvent('手动线校准', { 结果: '失败', 原因: '读取失败' });
            });
        return () => { active = false; mounted.current = false; };
    }, [charId]);
    const pending = useMemo(() => hwm === null ? [] : messages.filter(m =>
        m.charId === charId && !m.groupId && m.id > hwm
    ).sort((a, b) => a.id - b.id), [charId, hwm, messages]);
    const matches = useMemo(() => {
        const matchesQuery = createChatMessageMatcher(query);
        return (query.trim() ? pending.filter(m => matchesQuery(searchableChatMessageText(m), m.timestamp)) : pending.slice()).reverse();
    }, [pending, query]);
    const through = selected ? pending.findIndex(m => m.id === selected.id) + 1 : 0;
    const describe = (m: Message) => formatRangeTimestamp(m.timestamp) + ' · ' +
        (m.role === 'user' ? '我' : m.role === 'system' ? '系统' : name);
    const save = async () => {
        if (!selected || !through || hwm === null || busy.current || stale) return;
        busy.current = true;
        const reviewedMessages = pending.slice(0, through);
        setConfirming(true);
        const confirmed = await requestConfirm({
            title: '确定推进记忆水位线？',
            variant: 'danger',
            message: <div className="space-y-2">
                <p><b>{name}</b> 的这 <b>{through} 条</b>聊天将全部标为已处理。最后一条是：</p>
                <blockquote className="border-l-2 pl-3 break-words">{describe(selected)}<br />{preview(selected).slice(0, 160)}</blockquote>
                <p>聊天原文会保留。自动整理会从下一条继续。如中间有遗漏，遗漏部分也会被跳过，需手动补记。此工具仅可向前推进水位。</p>
            </div>,
            cancelText: '返回核对',
            confirmText: '整段已整理，推进水位',
            confirmDelaySeconds: 3,
        });
        if (!mounted.current) return;
        setConfirming(false);
        if (!confirmed) { busy.current = false; return; }
        setSaving(true);
        setError('');
        try {
            await calibrateWaterline(charId, hwm, reviewedMessages);
        } catch (e) {
            const changed = e instanceof WaterlineChangedError;
            const locked = e instanceof WaterlineBusyError;
            trackEvent('手动线校准', { 结果: '失败', 原因: changed ? '范围变化' : locked ? '整理中' : '保存失败' });
            if (mounted.current) {
                setStale(changed);
                setError(changed || locked ? e.message : '保存失败，请稍后重试。');
                setSaving(false);
            }
            busy.current = false;
            return;
        }
        trackEvent('手动线校准', { 结果: '已校准' });
        onSaved();
    };
    const close = () => {
        if (busy.current) return;
        trackEvent('手动线校准', { 结果: '退出' });
        onClose();
    };
    return <><Modal isOpen={!confirming} title="手动线校准" chatDialog="waterline" onClose={close} footer={selected ? <button type="button" disabled={saving || stale || !through} onClick={save}
        className="w-full py-3 rounded-2xl bg-violet-700 text-white font-bold disabled:opacity-40 sully-chat-dialog-primary">{saving ? '保存中…' : '已核对范围，继续'}</button> : undefined}>
        <div className="space-y-3 text-sm text-slate-700">
            <h4 className="font-bold sully-chat-dialog-section-title">{name} · 日期最新的宫殿记忆</h4>
            {error && <p role="alert" className="text-red-700 sully-chat-dialog-note">{error}</p>}
            {hwm === null ? !error && <p className="sully-chat-dialog-note">正在读取记忆…</p> : references.length === 0 ? <p className="sully-chat-dialog-note">宫殿内暂无可供核对的记忆。</p> :
                <ol className="space-y-2">{references.map(m => <li key={m.id} className="rounded-xl bg-violet-50 p-3 sully-chat-dialog-item">
                    <div className="text-xs text-violet-700 sully-chat-dialog-time">{new Date(m.createdAt).toLocaleDateString('zh-CN')}</div>
                    <p className="mt-1 whitespace-pre-wrap break-words sully-chat-dialog-item-desc">{m.content}</p>
                </li>)}</ol>}
            {references.length > 0 && (selected ? <section className="space-y-2 sully-chat-dialog-section">
                <h4 className="font-bold sully-chat-dialog-section-title">最后一条已整理的原文</h4>
                <p className="text-xs sully-chat-dialog-time">{describe(selected)}</p>
                <p className="whitespace-pre-wrap break-words sully-chat-dialog-desc">{preview(selected)}</p>
                <p className="sully-chat-dialog-desc">从旧水位到该条（含）共 {through} 条，将全部标为已处理。请确认中间的原文都已整理。</p>
                <p className="text-xs sully-chat-dialog-note">{pending[through] ? '下一条待整理 · ' + describe(pending[through]) + ' · ' + preview(pending[through]).slice(0, 100) : '已选到当前末尾，下次从新消息继续。'}</p>
                <button type="button" disabled={saving || stale} onClick={() => { setSelected(null); setError(''); }} className="relative before:absolute before:-inset-2 before:content-[''] text-violet-700 underline sully-chat-dialog-action">重新选点</button>
            </section> : <section className="space-y-2 sully-chat-dialog-section">
                <h4 className="font-bold sully-chat-dialog-section-title">选择最后一条已整理的聊天消息</h4>
                <p className="text-xs sully-chat-dialog-section-desc">请对照上方的日期和内容选点。确认后，自动整理从下一条开始，仍按原档位触发。</p>
                <SearchField value={query} onChange={value => { setQuery(value); setPage(0); }} aria-label="搜索聊天日期或原文"
                    placeholder="搜索日期或原文" inputClassName="w-full rounded-xl bg-slate-50 text-slate-800 border px-3 py-2 sully-chat-dialog-input"/>
                {matches.slice(page * 25, (page + 1) * 25).map(m => <button type="button" key={m.id} onClick={() => setSelected(m)}
                    className="w-full rounded-xl border bg-white text-left px-3 py-2 sully-chat-dialog-item">
                    <span className="block text-xs text-slate-500 sully-chat-dialog-time">{describe(m)}</span>
                    <span className="line-clamp-2 break-words sully-chat-dialog-item-desc">{preview(m).slice(0, 200)}</span>
                </button>)}
                {!matches.length && <p className="sully-chat-dialog-note">{pending.length ? '未找到匹配的消息' : '当前水位之后暂无聊天消息。'}</p>}
                {matches.length > 25 && <div className="flex justify-between items-center text-xs">
                    <button disabled={page === 0} className="p-2 disabled:opacity-40 sully-chat-dialog-action" onClick={() => setPage(page - 1)}>较新一页</button>
                    <span className="sully-chat-dialog-note">{page + 1} / {Math.ceil(matches.length / 25)}</span>
                    <button disabled={(page + 1) * 25 >= matches.length} className="p-2 disabled:opacity-40 sully-chat-dialog-action" onClick={() => setPage(page + 1)}>较早一页</button>
                </div>}
            </section>)}
        </div>
    </Modal>{confirmDialog}</>;
}
