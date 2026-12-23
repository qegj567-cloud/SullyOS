import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useOS } from '../../context/OSContext';
import { useLocalBackHandler } from '../../hooks/useLocalBackHandler';
import type { Message } from '../../types';
import { trackEvent } from '../../utils/analytics';
import { loadChatInputPreferences, saveChatInputPreferences } from '../../utils/chatInputPreferences';
import { formatChatFloor } from '../../utils/chatMessageSearch';
import { formatRangeTimestamp, loadRangeMessagePage } from '../../utils/memoryPalace/rangeMessagePage';
import { searchTerms } from '../../utils/textSearch';
import BackButton from '../os/BackButton';
import SearchField from '../os/SearchField';
import { FIELD_CLASS } from '../os/fieldStyles';
import SearchHighlight from '../os/SearchHighlight';
import Switch from '../os/Switch';

interface Props {
    /** 同时是统计里的固定值 */
    scene: '私聊' | '群聊';
    charId: string;
    /** 有值时查这个群 */
    groupId?: string;
    userName: string;
    nameOf: (message: Message) => string;
    /** 聊天界面会显示的消息才列出来，列出来的都要能跳过去 */
    accept: (message: Message) => boolean;
    /** 已经跳去看原消息：藏起来但不卸载，返回时关键词、结果和滚动位置都在 */
    hidden: boolean;
    onClose: () => void;
    /** 返回有没有跳成 */
    onJump: (messageId: number) => Promise<boolean>;
}

/** 查找聊天记录，私聊和群聊共用。只搜聊天消息；点一条跳到原处，不碰 AI 的原文读取起点。 */
export default function ChatHistorySearch({ scene, charId, groupId, userName, nameOf, accept, hidden, onClose, onJump }: Props) {
    const { addToast } = useOS();
    const [query, setQuery] = useState('');
    const [fuzzy, setFuzzy] = useState(() => loadChatInputPreferences().fuzzyHistorySearch === true);
    // 结果属于哪个关键词、哪种匹配：新结果回来前旧结果还在屏幕上，高亮要按它自己的条件画
    const [found, setFound] = useState<{ query: string; fuzzy: boolean; rows: Message[]; hasMore: boolean }>({ query: '', fuzzy: false, rows: [], hasMore: false });
    const [status, setStatus] = useState<'ready' | 'loading' | 'failed'>('ready');
    const listRef = useRef<HTMLDivElement>(null);
    const request = useRef<AbortController | null>(null);
    const jumping = useRef(false);
    const source = useRef({ nameOf, accept, userName });
    source.current = { nameOf, accept, userName };
    const active = searchTerms(query).length > 0;

    useLocalBackHandler(() => { onClose(); return true; }, 70, !hidden);
    useEffect(() => {
        trackEvent('打开查找聊天记录', { 场景: scene, 匹配: loadChatInputPreferences().fuzzyHistorySearch ? '模糊' : '精准' });
    }, [scene]);

    const load = useCallback(async (beforeId?: number) => {
        request.current?.abort();
        const controller = new AbortController();
        request.current = controller;
        setStatus('loading');
        try {
            const page = await loadRangeMessagePage(charId, {
                query, fuzzy, beforeId, groupId, signal: controller.signal, searchableOnly: true,
                accept: message => source.current.accept(message),
                namesOf: message => ({ char: source.current.nameOf(message), user: source.current.userName }),
            });
            if (controller.signal.aborted) return;
            const rows = page.messages.reverse(); // 新的在前
            setFound(previous => ({ query, fuzzy, rows: beforeId === undefined ? rows : [...previous.rows, ...rows], hasMore: page.hasMore }));
            if (beforeId === undefined && listRef.current) listRef.current.scrollTop = 0;
            setStatus('ready');
        } catch (error) {
            if (controller.signal.aborted) return;
            console.warn('[查找聊天记录] 读取失败', { 场景: scene }, error);
            setStatus('failed');
        }
    }, [charId, fuzzy, groupId, query, scene]);

    useEffect(() => {
        if (!active) { setFound({ query: '', fuzzy: false, rows: [], hasMore: false }); setStatus('ready'); return; }
        setStatus('loading');
        const timer = window.setTimeout(() => { void load(); }, 250);
        return () => { window.clearTimeout(timer); request.current?.abort(); };
    }, [active, load]);

    const jump = async (messageId: number) => {
        if (jumping.current) return;
        jumping.current = true;
        (document.activeElement as HTMLElement | null)?.blur(); // 收起键盘，免得聊天页定位时高度还在变
        try { if (await onJump(messageId)) trackEvent('从查找结果跳到原消息', { 场景: scene }); } finally { jumping.current = false; }
    };
    const copyFloor = async (messageId: number) => {
        try {
            await navigator.clipboard.writeText(formatChatFloor(messageId));
            addToast(`已复制楼层 ${formatChatFloor(messageId)}`, 'success');
        } catch (error) {
            console.warn('[查找聊天记录] 复制楼层失败', error);
            addToast('复制失败', 'error');
        }
    };

    const { rows } = found;
    const loadMore = () => { void load(rows[rows.length - 1].id); };
    const stale = found.query !== query || found.fuzzy !== fuzzy;
    return (
        <section role="dialog" aria-label="查找聊天记录" data-chat-dialog="history-search" className="sully-side-inset absolute inset-0 z-[110] flex flex-col bg-slate-50 text-slate-800 [color-scheme:light] sully-chat-dialog" style={hidden ? { visibility: 'hidden' } : undefined}>
            <header data-statusbar-tone={hidden ? undefined : 'dark'} className="sully-side-bleed shrink-0 border-b border-slate-200 bg-white px-4 pb-1 sully-chat-dialog-header" style={{ paddingTop: 'var(--chrome-top)' }}>
                <div className="flex h-14 items-center">
                    <BackButton onClick={onClose} className="text-slate-600 sully-chat-dialog-close" />
                    <h1 className="text-lg font-medium text-slate-700 sully-chat-dialog-title">查找聊天记录</h1>
                </div>
                <SearchField inputClassName={`${FIELD_CLASS} sully-chat-dialog-input`} autoFocus value={query} onChange={setQuery} aria-label="搜索聊天内容或日期" placeholder="搜索聊天内容或日期" />
                <label className="mt-1 flex min-h-[44px] items-center justify-between text-sm text-slate-600 sully-chat-dialog-item">模糊匹配
                    <Switch className="sully-chat-dialog-switch" checked={fuzzy} onChange={next => { setFuzzy(next); saveChatInputPreferences({ ...loadChatInputPreferences(), fuzzyHistorySearch: next }); }} aria-label="模糊匹配" />
                </label>
            </header>
            <div ref={listRef} aria-busy={status === 'loading'} className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pt-3 sully-chat-dialog-body" style={{ paddingBottom: 'calc(var(--safe-bottom, 0px) + 1rem)' }}>
                <ul className="space-y-2">
                    {rows.map(message => (
                        <li key={message.id} className="rounded-2xl bg-white p-3 shadow-sm sully-chat-dialog-item">
                            <div className="flex items-center gap-2 text-xs text-slate-500">
                                <span className="min-w-0 truncate font-bold text-slate-700 sully-chat-dialog-item-title">{message.role === 'user' ? '我' : message.role === 'system' ? '系统' : nameOf(message)}</span>
                                <time className="shrink-0 sully-chat-dialog-time">{formatRangeTimestamp(message.timestamp)}</time>
                                {!groupId && <button type="button" aria-label={`复制楼层 ${formatChatFloor(message.id)}`} onClick={() => void copyFloor(message.id)}
                                    className="relative ml-auto shrink-0 rounded-lg bg-slate-100 px-2 py-1 tabular-nums text-slate-600 before:absolute before:-inset-2 before:content-[''] sully-chat-dialog-action">{formatChatFloor(message.id)}</button>}
                            </div>
                            <button type="button" onClick={() => void jump(message.id)} className="mt-1.5 block w-full text-left text-sm leading-6 text-slate-800 sully-chat-dialog-item-desc">
                                <span className="line-clamp-3 [overflow-wrap:anywhere]"><SearchHighlight text={message.content} query={found.query} fuzzy={found.fuzzy} /></span>
                            </button>
                        </li>
                    ))}
                </ul>
                {status === 'failed'
                    ? <div role="alert" className="py-6 text-center text-sm text-slate-600 sully-chat-dialog-note">读取聊天记录失败
                        <button type="button" onClick={() => stale || !rows.length ? void load() : loadMore()} className="ml-3 min-h-[44px] font-bold text-primary-text sully-chat-dialog-action">重试</button>
                    </div>
                    : status === 'loading' ? <p role="status" className="py-6 text-center text-sm text-slate-500 sully-chat-dialog-note">正在查找…</p>
                    : active && !stale && !rows.length ? <p role="status" className="py-6 text-center text-sm text-slate-500 sully-chat-dialog-note">未找到匹配的消息</p>
                    : found.hasMore && <button type="button" onClick={loadMore} className="block min-h-[44px] w-full text-center text-sm font-bold text-primary-text sully-chat-dialog-action">加载更多</button>}
            </div>
        </section>
    );
}
