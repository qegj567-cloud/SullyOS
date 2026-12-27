import { trackEvent } from '../utils/analytics';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, ArrowUpRight, BookOpenText, CaretRight, ChatsCircle, ClockCounterClockwise, Compass, NotePencil, Lightning, MagnifyingGlass, Paperclip, PaperPlaneTilt, Smiley, SquaresFour, X } from '@phosphor-icons/react';
import { useOS } from '../context/OSContext';
import { askSullyHelpDesk, automaticScope, helpDeskCatalog, helpTopicLabel, isAvailableHelpScope, type buildHelpDeskKnowledge, type HelpDeskScope } from '../utils/sullyHelpDesk';
import { appendHelpRecord, CONSULTATION_IDLE_MS, currentConsultation, HELP_HISTORY_LIMIT, HELP_QUESTION_LIMIT, loadHelpHistory, newConsultation, recordConsultation, rememberConsultation, sameHelpThread, type HelpRecord, type HelpConsultation } from '../utils/sullyHelpHistory';
import { readHelpDeskSettings } from '../utils/sullyHelpSettings';
import { SULLY_HELP_DESK_AVATAR } from '../utils/sullyIdentity';
import { HelpImageError, helpFileAccept, readHelpFile, type HelpAttachment } from '../utils/sullyHelpAttachments';
import { migrateDataUrlToRef } from '../utils/blobRef';
import { useChatViewportAnchor } from '../utils/useChatViewportAnchor';
import { matchesSearch } from '../utils/textSearch';
import { HelpAttachmentView, HelpStickerPicker } from './SullyHelpAttachments';
import { useGeneration, useGenerationsSettled } from '../hooks/useGeneration';
import GenerationStatus from './os/GenerationStatus';
import SearchField from './os/SearchField';
import './SullyHelpDesk.css';

const categories = { app: '具体 App', system: '跨 App 系统', community: '社区规则' } as const;
type Panel = 'catalog' | 'history' | null;

export function SullyHelpDesk({ knowledge }: { knowledge: ReturnType<typeof buildHelpDeskKnowledge> }) {
    const os = useOS();
    const [rows, setRows] = useState<HelpRecord[]>([]);
    const [session, setSession] = useState(newConsultation);
    const [visibleCount, setVisibleCount] = useState(50);
    function activate(next: HelpConsultation) { rememberConsultation(next); setSession(next); }
    function touch() {
        const now = Date.now();
        if (ready && !working.current && now - session.lastActive < CONSULTATION_IDLE_MS)
            activate({ ...session, lastActive: now });
    }
    function startNew(manual: boolean) {
        activate(newConsultation());
        if (manual) { setDraft(''); setAttachment(undefined); trackEvent('新建客服咨询'); }
        setPanel(null); setStickers(false); setError(''); setImageFailed(false);
        setScope(automaticScope); setSelected(null); setVisibleCount(50);
    }
    const [ready, setReady] = useState(false);
    const [scope, setScope] = useState(automaticScope);
    const [selected, setSelected] = useState<string | null>(null);
    const previousCharacter = useRef('');
    const [panel, setPanel] = useState<Panel>(null);
    const [filter, setFilter] = useState('');
    const [category, setCategory] = useState<HelpDeskScope['category']>('app');
    const [draft, setDraft] = useState('');
    const [attachment, setAttachment] = useState<HelpAttachment>();
    const [stickers, setStickers] = useState(false);
    const [imageFailed, setImageFailed] = useState(false);
    const fileInput = useRef<HTMLInputElement>(null);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const [attempt, setAttempt] = useState(0);
    const working = useRef(false);
    const alive = useRef(false);
    const log = useRef<HTMLDivElement>(null);
    const charId = scope.category === 'community' ? '' : selected ?? os.activeCharacterId ?? '';
    const char = os.characters.find(c => c.id === charId);
    const preferredCharacter = os.characters.find(c => c.id === previousCharacter.current)
        ?? os.characters.find(c => c.id === os.activeCharacterId) ?? os.characters[0];
    const thread = useMemo(() => rows.filter(row => recordConsultation(row) === session.id && sameHelpThread(row, scope, charId)), [rows, session.id, scope, charId]);
    const last = thread[thread.length - 1];
    // 每段咨询各跑各的：回复期间可以翻目录、看别的咨询或离开，答复写回原来那段。rows 是全部咨询的记录，哪一段答完都重读
    useGenerationsSettled('sully-help:', async () => {
        const saved = await loadHelpHistory();
        // 正在发送的那句写完时会带回最新的全部记录
        if (alive.current && !working.current) setRows(saved);
    });
    const generation = useGeneration(['sully-help', session.id, scope.category, scope.topic, charId].join(':'), {
        onSettled: outcome => { if (outcome === 'done') activate({ ...session, lastActive: Date.now() }); },
    });
    const generating = generation.running;
    const pendingImages = useMemo(() => {
        const recent = thread.slice(-HELP_HISTORY_LIMIT);
        return recent.slice(recent.map(row => row.role).lastIndexOf('assistant') + 1).some(row => row.attachment?.kind === 'image' && row.attachment.url);
    }, [thread]);
    const topic = helpDeskCatalog.find(page => page.title === scope.topic);
    const configured = !!os.apiConfig.baseUrl.trim() && !!os.apiConfig.model.trim();
    useChatViewportAnchor(log, scope.topic + ':' + charId, !panel && ready);

    useEffect(() => {
        alive.current = true;
        let current = true;
        loadHelpHistory().then(saved => {
            if (!current) return;
            setRows(saved);
            const active = currentConsultation(saved);
            activate(active);
            const latest = [...saved].reverse().find(row => recordConsultation(row) === active.id && isAvailableHelpScope(row.scope));
            if (latest) {
                setScope(latest.scope);
                if (latest.scope.category !== 'community') setSelected(latest.characterId);
            }
            setReady(true);
            setError('');
        }).catch(() => { if (current) setError('本机客服记录暂时无法打开。'); });
        const refresh = () => {
            if (!working.current) void loadHelpHistory().then(saved => { if (current && !working.current) setRows(saved); }).catch(() => {});
        };
        window.addEventListener('focus', refresh);
        return () => {
            alive.current = false;
            current = false;
            window.removeEventListener('focus', refresh);
        };
    }, [attempt]);

    useEffect(() => {
        if (!ready || busy || generating || !rows.some(row => recordConsultation(row) === session.id)) return;
        const expire = () => { if (Date.now() - session.lastActive >= CONSULTATION_IDLE_MS) startNew(false); };
        const timer = window.setTimeout(expire, Math.max(0, session.lastActive + CONSULTATION_IDLE_MS - Date.now()));
        window.addEventListener('focus', expire);
        return () => { window.clearTimeout(timer); window.removeEventListener('focus', expire); };
    }, [session, ready, busy, generating, rows]);

    useEffect(() => {
        if (!panel && log.current) log.current.scrollTop = last ? log.current.scrollHeight : 0;
    }, [panel, last?.id, generation.label, generation.failure]);

    function choose(next: HelpDeskScope, characterId?: string) {
        setVisibleCount(50);
        if (characterId !== undefined) trackEvent('重开最近咨询');
        else if (next.category === 'community') trackEvent('选择客服咨询方向', { 方向: '社区' });
        else if (next.category === 'system') trackEvent('选择客服咨询方向', { 方向: '系统' });
        else if (next.category === 'app') trackEvent('选择客服咨询方向', { 方向: next.topic === automaticScope.topic ? '帮我找入口' : 'App' });
        setScope(next);
        if (characterId !== undefined && next.category !== 'community') setSelected(characterId);
        setPanel(null);
        setStickers(false);
        setImageFailed(false);
        setError('');
        setFilter('');
    }
    function browse(type: HelpDeskScope['category']) {
        setCategory(type);
        setFilter('');
        setPanel('catalog');
    }
    function selectConfig(characterId: string) {
        if (char) previousCharacter.current = char.id;
        setSelected(characterId);
        setError('');
        setImageFailed(false);
    }
    async function selectFile(file?: File) {
        if (!file || working.current) return;
        working.current = true;
        setBusy(true);
        setError('');
        setStickers(false);
        try {
            const item = await readHelpFile(file);
            if (alive.current) setAttachment(item);
        } catch (cause) {
            if (alive.current) setError(cause instanceof Error ? cause.message : '读取附件失败，请重新选择。');
        } finally {
            working.current = false;
            if (alive.current) setBusy(false);
        }
    }
    const makeRecord = (role: HelpRecord['role'], content: string, consultationId: string): HelpRecord => ({
        id: Array.from(crypto.getRandomValues(new Uint32Array(4)), word => word.toString(16).padStart(8, '0')).join(''),
        scope, characterId: charId, role, content, consultationId, sentAt: Date.now(),
    });
    async function send() {
        const question = draft.trim();
        if (!ready || working.current || generating || (!question && !attachment)) return;
        const active = Date.now() - session.lastActive >= CONSULTATION_IDLE_MS ? newConsultation() : { ...session, lastActive: Date.now() };
        activate(active);
        working.current = true;
        setBusy(true);
        setError('');
        setImageFailed(false);
        setStickers(false);
        generation.dismiss();
        try {
            const record = makeRecord('user', question, active.id);
            if (attachment) record.attachment = attachment.kind !== 'file' && attachment.url.startsWith('data:image/')
                ? { ...attachment, url: await migrateDataUrlToRef(attachment.url) } : attachment;
            const saved = await appendHelpRecord(record);
            if (attachment?.kind === 'file') trackEvent('发送客服附件', { 类型: '文件' });
            else if (attachment?.kind === 'image') trackEvent('发送客服附件', { 类型: '图片' });
            else if (attachment?.kind === 'sticker') trackEvent('发送客服附件', { 类型: '表情包' });
            if (alive.current) { setRows(saved); setDraft(''); setAttachment(undefined); }
        } catch (cause) {
            console.warn('[使用帮助] 问题写入失败', cause);
            if (alive.current) setError('问题未能保存，请重试。');
        } finally {
            working.current = false;
            if (alive.current) setBusy(false);
        }
    }
    async function generate(textOnly = false) {
        if (!ready || working.current || !configured || last?.role !== 'user') return;
        if (Date.now() - session.lastActive >= CONSULTATION_IDLE_MS) { startNew(false); return; }
        activate({ ...session, lastActive: Date.now() });
        setError('');
        setImageFailed(false);
        setStickers(false);
        await generation.run('11 号在翻手册…', async gen => {
            const saved = await loadHelpHistory();
            const turns = saved.filter(row => recordConsultation(row) === session.id).slice(-HELP_HISTORY_LIMIT).filter(row => sameHelpThread(row, scope, charId));
            const pending = turns[turns.length - 1];
            if (pending?.role !== 'user') return;
            const settings = scope.category === 'community' ? null : await readHelpDeskSettings(os, char);
            try {
                const answer = await askSullyHelpDesk(os.apiConfig, knowledge, turns, settings, gen.signal, scope,
                    titles => { if (titles.length) gen.progress('正在查 ' + titles.join('、')); }, textOnly);
                gen.commit();
                const record = makeRecord('assistant', answer, session.id);
                const updated = await appendHelpRecord(record, pending.id);
                if (!updated.some(row => row.id === record.id)) throw new Error('这段咨询已有新的内容。请重新生成。');
            } catch (cause) {
                if (cause instanceof HelpImageError && !gen.signal.aborted) setImageFailed(true);
                throw cause;
            }
        });
    }

    const historyThreads = useMemo(() => {
        const list: HelpRecord[] = [];
        const seen = new Set<string>();
        for (let i = rows.length - 1; i >= 0; i--) {
            const row = rows[i];
            const key = JSON.stringify([recordConsultation(row), row.scope.category, row.scope.topic, row.scope.category === 'community' ? '' : row.characterId]);
            if (seen.has(key) || !isAvailableHelpScope(row.scope)) continue;
            seen.add(key);
            list.push(row);
        }
        return list;
    }, [rows]);
    const catalogMatches = helpDeskCatalog.filter(page => filter.trim()
        ? matchesSearch(helpTopicLabel(page.title) + ' ' + page.areas.map(a => a.label).join(' '), filter)
        : page.category === category);
    const welcome = <div className={'s11-welcome' + (topic ? ' s11-topic' : '') + (thread.length ? ' s11-compact' : '')} aria-label="当前咨询">
        <div><span>{topic ? 'Sully-11 · 当前正在咨询' : thread.length ? 'Sully-11 · 当前咨询' : '糯米机答疑'}</span>
            <h2>{topic ? helpTopicLabel(topic.title) : thread.length ? '自动找入口' : 'Sully-11'}</h2>
            {!thread.length && <p>{topic ? '想问「' + topic.areas.slice(0, 2).map(a => a.label).join('」或「') + '」？也可以直接说你卡在哪一步。' : <>卡在哪一步啦？<br />你说，我去翻手册。</>}</p>}
        </div><img src={SULLY_HELP_DESK_AVATAR} alt="戴墨镜的 11 号黑猫" />
    </div>;

    // Let controlled fields update their values before activity tracking can re-render them.
    return <section className="s11" aria-label="Sully-11 答疑" onPointerDownCapture={touch} onChange={touch}>
        <div className="s11-bar">
            <button type="button" disabled={busy || !ready} onClick={() => panel ? setPanel(null) : browse(scope.category)}>
                {panel ? <ArrowLeft /> : <Compass />} {panel ? '返回咨询' : '功能目录'}
            </button>
            <button type="button" disabled={busy || !ready} aria-pressed={panel === 'history'} onClick={() => setPanel(panel === 'history' ? null : 'history')}>
                <ClockCounterClockwise /> 最近咨询
            </button>
            <button type="button" disabled={busy || !ready} onClick={() => startNew(true)}><NotePencil /> 新咨询</button>
        </div>
        {panel ? <div className="s11-scroll s11-sheet">
            <h2>{panel === 'catalog' ? '功能目录' : '最近咨询'}</h2>
            {panel === 'catalog' ? <>
                <label className="s11-search"><MagnifyingGlass /><SearchField className="flex-1" inputClassName="" icon={false} aria-label="搜索功能目录" value={filter} onChange={setFilter} placeholder="搜索 App、开关或玩法" /></label>
                {filter.trim() ? <p>全部目录中找到 {catalogMatches.length} 个主题</p> : <div className="s11-tabs" role="group" aria-label="目录分类">{(Object.keys(categories) as (keyof typeof categories)[]).map(k =>
                    <button key={k} aria-pressed={category === k} onClick={() => { setCategory(k); setFilter(''); }}>{categories[k]}</button>)}</div>}
                <button className="s11-row" onClick={() => choose(automaticScope)}><Compass /><span>说不准，帮我找入口</span><CaretRight /></button>
                {catalogMatches.map(page => <button className="s11-catalog-row" key={page.title} onClick={() => choose({ category: page.category, topic: page.title })}>
                    <span><strong>{helpTopicLabel(page.title)}</strong><small>{page.areas.map(a => a.label).join(' · ')}</small></span><em>{page.areas.length} 区</em><CaretRight />
                </button>)}
                {!catalogMatches.length && <p>未找到匹配的主题，可选择「帮我找入口」直接提问。</p>}
            </> : <>
                <p>20 分钟没有互动或开启新咨询后归档。点开记录可以续聊，11 号仅读取该段咨询最近 {HELP_HISTORY_LIMIT} 条。</p>
                {historyThreads.map(row => <button key={row.id} className="s11-catalog-row" onClick={() => {
                    activate({ id: recordConsultation(row), lastActive: Date.now() }); setDraft(''); setAttachment(undefined); choose(row.scope, row.characterId);
                }}>
                    <span><strong>{helpTopicLabel(row.scope.topic)}{row.scope.category !== 'community' && ' · ' + (row.characterId ? (os.characters.find(c => c.id === row.characterId)?.name ?? '原角色已移除') : '所有角色')}</strong><small>{recordConsultation(row) === session.id ? '进行中' : '已归档'}{row.sentAt ? ' · ' + new Date(row.sentAt).toLocaleString() : ''}</small><small>{(row.content || row.attachment?.name || '').slice(0, 60)}</small></span><CaretRight />
                </button>)}
                {!historyThreads.length && <p>发送第一个问题后，可在此继续咨询。</p>}
            </>}
        </div> : <>
            {thread.length > 0 && welcome}
            <div ref={log} className="s11-scroll s11-log" role="log" aria-live="polite">
                {thread.length > visibleCount && <button type="button" className="s11-row" onClick={() => setVisibleCount(count => count + 50)}>查看更早消息</button>}
                {!thread.length ? <>
                    {welcome}
                    {!topic && <div className="s11-routes" role="group" aria-label="咨询方向">
                        <button className="s11-row" disabled={busy || !ready} onClick={() => browse('app')}><SquaresFour /><span>具体 App</span><ArrowUpRight /></button>
                        <button className="s11-row" disabled={busy || !ready} onClick={() => browse('system')}><BookOpenText /><span>跨 App 系统</span><ArrowUpRight /></button>
                        <button className="s11-row" disabled={busy || !ready} onClick={() => choose({ category: 'community', topic: 'Discord 社区规则' })}><ChatsCircle /><span>社区规则</span><ArrowUpRight /></button>
                    </div>}
                </> : thread.slice(-visibleCount).map(row => <div key={row.id} className={'s11-turn ' + row.role}>
                    {row.role === 'assistant' && <img src={SULLY_HELP_DESK_AVATAR} alt="11 号" />}
                    <div className="s11-bubble" aria-label={row.role === 'user' ? '你' : 'Sully-11'}>
                        {row.attachment && <HelpAttachmentView item={row.attachment} />}
                        {row.content && <p>{row.content}</p>}
                    </div>
                </div>)}
                <GenerationStatus generation={generation} layout="inline" onRetry={() => void generate()} />
                {imageFailed && generation.failure && <button type="button" className="s11-row" onClick={() => void generate(true)}><span>仅用文字回复</span></button>}
            </div>
            <form className="s11-dock" onSubmit={e => { e.preventDefault(); void send(); }}>
                {error && <div role="alert" className="s11-error">{error} {!ready && <button type="button" onClick={() => setAttempt(n => n + 1)}>重新读取</button>}</div>}
                <input type="file" ref={fileInput} hidden accept={helpFileAccept} aria-label="选择附件" onChange={e => { const file = e.target.files?.[0]; e.target.value = ''; void selectFile(file); }} />
                {stickers && <HelpStickerPicker onClose={() => setStickers(false)} onPick={item => { setAttachment(item); setStickers(false); setError(''); }} />}
                {attachment && <div className="s11-pending"><HelpAttachmentView item={attachment} /><button type="button" disabled={busy} aria-label="移除待发附件" onClick={() => setAttachment(undefined)}><X /></button></div>}
                {scope.category !== 'community' && <div className="s11-config" role="group" aria-label="询问配置">
                    <div className="s11-config-row">
                        <strong>询问配置：</strong>
                        <div className="s11-config-modes">
                            <button type="button" aria-pressed={!charId} disabled={busy || !ready} onClick={() => selectConfig('')}>所有角色</button>
                            <button type="button" aria-pressed={!!charId} disabled={busy || !ready || !os.characters.length} onClick={() => { if (!charId && preferredCharacter) selectConfig(preferredCharacter.id); }}>指定角色</button>
                        </div>
                        {charId && <select aria-label="选择要询问配置的角色" value={charId} disabled={busy || !ready} onChange={e => selectConfig(e.target.value)}>
                            {!char && <option value={charId}>原角色已移除</option>}
                            {os.characters.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
                        </select>}
                    </div>
                    <p>{char ? `查看共用设置和「${char.name}」的角色设置，如记忆宫殿。`
                        : charId ? '原角色已不在当前空间，本次仅可查看共用设置。'
                        : '仅查看所有角色共用的设置，如主 API、自动回复。'}</p>
                </div>}
                <div className="s11-meta">
                    <div className="s11-tools"><button type="button" disabled={busy || !ready} onClick={() => fileInput.current?.click()}><Paperclip />附件</button>
                        <button type="button" disabled={busy || !ready} aria-expanded={stickers} onClick={() => setStickers(s => !s)}><Smiley />表情包</button></div>
                </div>
                <div className="s11-inputline">
                    <textarea aria-label="你的糯米机问题" placeholder="描述你遇到的问题…" rows={1} maxLength={HELP_QUESTION_LIMIT} value={draft} onChange={e => setDraft(e.target.value)} disabled={busy || !ready}
                        onKeyDown={e => {
                            if (e.key !== 'Enter' || e.shiftKey || e.nativeEvent.isComposing || e.nativeEvent.keyCode === 229) return;
                            e.preventDefault();
                            if (!e.repeat) e.currentTarget.form?.requestSubmit();
                        }} />
                    <button className="s11-send" type="submit" aria-label={attachment ? '发送附件' : '发送文字'} title="发送消息" disabled={busy || generating || !ready || (!draft.trim() && !attachment)}><PaperPlaneTilt weight="fill" /></button>
                    <button className="s11-generate" type="button" aria-label="生成回复" title="让 11 号回复已发送的消息" disabled={busy || generating || !ready || !configured || last?.role !== 'user'} onClick={() => void generate()}><Lightning weight="fill" /></button>
                </div>
                <p className="s11-disclosure">{!configured ? '生成前请在设置中配置对话 API' : last?.role === 'user'
                    ? '点击闪电回复时，你的 API 会收到相关对话、附件、手册和' + (scope.category === 'community' ? '社区规则。' : '设置摘要。')
                    : '点击闪电，由 11 号回复'}{(pendingImages || attachment?.kind === 'image') && (os.apiConfig.visionApi?.enabled ? ' 图片由独立识图 API 读取。' : ' 图片需要支持识图的对话模型。')}</p>
            </form>
        </>}
    </section>;
}
