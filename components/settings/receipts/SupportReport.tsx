import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useLocalBackHandler } from '../../../hooks/useLocalBackHandler';
import { trackEvent } from '../../../utils/analytics';
import { SUPPORT_RECEIPT_LOOKUP, SUPPORT_RECEIPT_NAMES } from '../../../utils/supportReceiptEndpoint';
import { RECEIPTS_PER_PAGE as PAGE_SIZE, type ReceiptQuery } from '../../../utils/supportReceiptQuery';
import { ReceiptLookupForm } from './ReceiptLookupForm';
import { SupportIcon } from '../SullySupportEntry';
import { ReceiptDialog, type FigureOwners } from './ReceiptDialog';
import cat from '../../../assets/sully-support/receipts/cat.webp';
import './SupportReport.css';
import NovemberJournal from './NovemberJournal';
import { NovemberWorkStats } from '../../os/NovemberWorkStats';

interface DirectoryPage { page: number; total: number; version: string; names: string[] }
function isPage(value: DirectoryPage | undefined): value is DirectoryPage {
    return !!value && Number.isSafeInteger(value.page) && value.page >= 0 && Number.isSafeInteger(value.total) && value.total >= 0
        && typeof value.version === 'string' && Array.isArray(value.names)
        && value.names.length === Math.min(PAGE_SIZE, value.total - value.page * PAGE_SIZE)
        && value.names.every(name => typeof name === 'string' && !!name);
}
const cutoffNote = '这期名单收到了北京时间 11 月 30 日 23:59（含）为止的投喂。如果你是在这之后来的，你的小鱼干可能会记在 12 月。谢谢你惦记着猫儿，我们在 12 月的感谢名单里等你呀。';
type Match = { index: number; memo: string; version: string };
type Failure = '未匹配' | '多笔匹配' | '限流' | '服务不可用' | '版本不一致';
const messages: Record<Failure, string> = {
    未匹配: '没有找到这笔投喂。如果是截止前投的，可以换一组线索再找找，或点「没有我的？」让猫儿帮你补上。' + cutoffNote,
    多笔匹配: '这些线索对应多笔投喂。请换另一种查询方式，或点「没有我的？」找管理员核对。',
    限流: '查询有点频繁，请一分钟后再试。',
    服务不可用: '暂时连不上查询服务。输入已保留，可以稍后重试。',
    版本不一致: '感谢目录已更新，请刷新后再查询。',
};

function ReceiptActions({ children, onMemoSearch, busy }: { children: React.ReactNode; onMemoSearch?: () => void; busy?: boolean }) {
    const [help, setHelp] = useState(false);
    const helpId = React.useId();
    return <div className="feeding-actions">
        {children}
        <button type="button" className="feeding-missing" aria-expanded={help} aria-controls={helpId}
            onClick={() => {
                if (!help) trackEvent('查看投喂补录说明');
                setHelp(!help);
            }}>没有我的？</button>
        <aside id={helpId} hidden={!help} className="feeding-help">
            {onMemoSearch && <>
                <strong>记得那天给猫儿留过什么话吗？</strong>
                <p>哪怕付款时间对不上，也可以用原始留言的前两个字，再配上实付金额或完整留言署名，找回你的小票。</p>
                <button type="button" disabled={busy} onClick={() => { setHelp(false); onMemoSearch(); }}>用留言再查一次 →</button>
            </>}
            <p>{cutoffNote}</p>
            <p>截止前投了小鱼干，却还是找不到自己的名字？猫儿很抱歉，让你翻了这么久。请把这笔打赏的截图私信给 DC（Discord）管理员。核实后，我们会为你补上记录、补发小票，把这声谢谢好好送到你手里。</p>
        </aside>
    </div>;
}
export default function SupportReport({ onClose, ...owners }: FigureOwners & { onClose: () => void }) {
    const [searchMode, setSearchMode] = useState<'time' | 'memo' | null>(null);
    const searching = searchMode !== null;
    const [directory, setDirectory] = useState<DirectoryPage | null>(null);
    const [listBusy, setListBusy] = useState(true);
    const [failedPage, setFailedPage] = useState<number | null>(null);
    const page = directory?.page ?? 0;
    const pages = Math.ceil((directory?.total ?? 0) / PAGE_SIZE);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const [match, setMatch] = useState<Match | null>(null);
    const [receipt, setReceipt] = useState(false);
    const searchButton = useRef<HTMLButtonElement>(null);
    const heading = useRef<HTMLHeadingElement>(null);
    const hit = useRef<HTMLButtonElement>(null);
    const list = useRef<HTMLOListElement>(null);
    const autoOpen = useRef(false);
    const request = useRef<AbortController | null>(null);
    const listRequest = useRef<AbortController | null>(null);

    async function loadPage(next: number) {
        listRequest.current?.abort();
        const controller = new AbortController();
        listRequest.current = controller;
        setListBusy(true); setFailedPage(null);
        const timer = window.setTimeout(() => controller.abort(), 15000);
        try {
            const r = await fetch(SUPPORT_RECEIPT_NAMES + '?page=' + next, { cache: 'no-store', credentials: 'omit',
                redirect: 'error', referrerPolicy: 'no-referrer', signal: controller.signal });
            if (!r.ok) throw new Error();
            const data = await r.json();
            if (!isPage(data) || data.page !== next) throw new Error();
            if (listRequest.current !== controller) return;
            setDirectory(data);
            setMatch(old => old?.version === data.version ? old : null);
        } catch {
            if (listRequest.current === controller) setFailedPage(next);
        } finally {
            clearTimeout(timer);
            if (listRequest.current === controller) { listRequest.current = null; setListBusy(false); }
        }
    }
    useEffect(() => {
        void loadPage(0);
        return () => { listRequest.current?.abort(); listRequest.current = null; };
    }, []);

    function cancelLookup() {
        if (!request.current) return;
        request.current.abort(); request.current = null;
        trackEvent('查询投喂小票', { 结果: '取消查询' });
    }
    useEffect(() => cancelLookup, []);
    useLayoutEffect(() => { heading.current?.focus({ preventScroll: true }); }, [searching]);
    useEffect(() => {
        if (!match || searching || !autoOpen.current) return;
        hit.current?.scrollIntoView({ block: 'nearest' });
        const timer = window.setTimeout(() => { autoOpen.current = false; setReceipt(true); }, 600);
        return () => window.clearTimeout(timer);
    }, [match, searching]);

    function back() {
        autoOpen.current = false;
        if (searching) {
            cancelLookup();
            setBusy(false); setSearchMode(null); setError('');
            requestAnimationFrame(() => searchButton.current?.focus());
        } else onClose();
        return true;
    }
    useLocalBackHandler(back, 55, !receipt);
    function openSearch(mode: 'time' | 'memo') {
        if (!searching) trackEvent('打开投喂小票查询');
        autoOpen.current = false;
        setError('');
        setSearchMode(mode);
    }
    function changePage(next: number) {
        autoOpen.current = false; void loadPage(next);
        list.current?.scrollIntoView({ block: 'start' });
    }
    async function lookup(query: ReceiptQuery) {
        if (request.current) return;
        setError('');
        const controller = new AbortController();
        request.current = controller;
        const timer = window.setTimeout(() => controller.abort(), 15000);
        setBusy(true);
        let failure: Failure = '服务不可用';
        try {
            const response = await fetch(SUPPORT_RECEIPT_LOOKUP, { method: 'POST', credentials: 'omit', referrerPolicy: 'no-referrer', redirect: 'error',
                cache: 'no-store', body: JSON.stringify(query), signal: controller.signal });
            if (response.status === 429) failure = '限流';
            if (!response.ok) throw new Error();
            const data = await response.json();
            if (data.matched === false) { failure = data.ambiguous ? '多笔匹配' : '未匹配'; throw new Error(); }
            if (!isPage(data.directory)) { failure = '版本不一致'; throw new Error(); }
            if (data.matched !== true || !Number.isSafeInteger(data.index) || Math.floor(data.index / PAGE_SIZE) !== data.directory.page
                || !data.directory.names[data.index % PAGE_SIZE] || typeof data.memo !== 'string') throw new Error();
            if (controller.signal.aborted || request.current !== controller) return;
            autoOpen.current = true;
            listRequest.current?.abort(); listRequest.current = null;
            setListBusy(false); setFailedPage(null); setDirectory(data.directory);
            setMatch({ index: data.index, memo: data.memo, version: data.directory.version });
            setSearchMode(null);
            trackEvent('查询投喂小票', { 结果: '命中' });
        } catch {
            if (request.current !== controller) return;
            setError(messages[failure]); trackEvent('查询投喂小票', { 结果: '失败', 原因: failure });
        } finally {
            clearTimeout(timer);
            if (request.current === controller) { request.current = null; setBusy(false); }
        }
    }

    return <section className="feeding-report" aria-label="11 月打赏报告" onKeyDown={e => {
        if (e.key === 'Escape' && !receipt) { e.preventDefault(); e.stopPropagation(); back(); }
    }}>
        <header className="support-header"><button type="button" className="header-back" aria-label={searching ? '返回感谢名单' : '返回打赏页面'} onClick={back}><SupportIcon name="back" /></button>
            <h1>{searching ? '查找我的小票' : '11 月打赏报告'}</h1><span /></header>
        <div className="support-scroll" key={searching ? 'search' : 'directory'}>
            <div className="feeding-content">
                {searching ? <div className="feeding-cover">
                    <span className="feeding-code">SULLYOS / NOV. 2026</span>
                    <h2 tabIndex={-1} ref={heading}>认领投喂小票</h2>
                    <i>Feeding Receipt</i>
                    <img src={cat} alt="" />
                </div> : <section className="feeding-letter" aria-labelledby="feeding-letter-title">
                    <div className="feeding-letter-register"><span>SULLYOS</span><span>Nº 2026.11</span></div>
                    <div className="feeding-letter-art">
                        <div><i lang="en">With love,</i>
                            <h2 tabIndex={-1} ref={heading} id="feeding-letter-title">致十一月<br />投喂过的你</h2>
                        </div>
                        <img src={cat} alt="Sully 黑猫把一颗粉色爱心抱在怀里" />
                    </div>
                    <div className="feeding-letter-note">
                        <p>有时候翻到一句「给猫猫加餐」，我们会在屏幕这头偷偷笑很久。也有的小鱼干安安静静，什么话都没留。猫儿都收到啦。</p>
                        <NovemberWorkStats />
                        <p>谢谢在 DC 答疑区贴截图、一起试办法的你。这个月的好多改动，就从这样一个帖子开始。</p>
                        <NovemberJournal />
                        <p>这一页给你留了位置。等你找到自己的名字，就挑几个喜欢的小家伙，拍张合照带回家吧。</p>
                        <p className="feeding-letter-sign">用爪爪按个印，Sully 猫儿 <span aria-hidden="true">♥</span></p>
                    </div>
                </section>}
                {searching ? <ReceiptLookupForm byMemo={searchMode === 'memo'} onChangeMethod={() => openSearch(searchMode === 'memo' ? 'time' : 'memo')}
                    busy={busy} error={error} clearError={() => setError('')} onLookup={lookup}>
                    <ReceiptActions busy={busy} onMemoSearch={searchMode === 'time' ? () => openSearch('memo') : undefined}>
                        <button className="feeding-primary" disabled={busy}>{busy ? '正在核对…' : '查找我的小票'}</button>
                    </ReceiptActions>
                </ReceiptLookupForm> : <>
                    <ReceiptActions onMemoSearch={() => openSearch('memo')}><button type="button" ref={searchButton} className="feeding-search" onClick={() => openSearch('time')}>
                        <span>查找我的小票</span><SupportIcon name="arrow" /></button></ReceiptActions>
                    <div className="feeding-list-title"><strong>饲养员感谢名单</strong><span>{directory && directory.total + ' 份心意 · '}按时间排列</span></div>
                    {listBusy && <p role="status">正在翻开感谢名单…</p>}
                    {failedPage !== null && <p role="alert">名单暂时没有载入。<button onClick={() => void loadPage(failedPage)}>重新加载</button></p>}
                    <ol className="feeding-list" ref={list} start={page * PAGE_SIZE + 1}>{directory?.names.map((name, offset) => {
                        const index = page * PAGE_SIZE + offset;
                        const mine = match?.index === index;
                        return <li key={index} className={mine ? 'feeding-hit' : undefined}>
                            <small>{String(index + 1).padStart(3, '0')}</small><strong>{name}</strong>
                            {mine && <button ref={hit} onClick={() => { autoOpen.current = false; setReceipt(true); }}>我的小票 ↗</button>}</li>;
                    })}</ol>
                    {directory && <nav aria-label="感谢名单分页"><button disabled={listBusy || page === 0} onClick={() => changePage(page - 1)}>上一页</button>
                        <span aria-live="polite">{page + 1} / {pages}</span><button disabled={listBusy || page >= pages - 1} onClick={() => changePage(page + 1)}>下一页</button></nav>}
                </>}
            </div>
        </div>
        {receipt && match && directory && <ReceiptDialog {...owners} name={directory.names[match.index % PAGE_SIZE]} memo={match.memo} onClose={() => {
            setReceipt(false); requestAnimationFrame(() => hit.current?.focus());
        }} />}
    </section>;
}
