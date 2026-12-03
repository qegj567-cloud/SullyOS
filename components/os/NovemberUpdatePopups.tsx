import React, { useEffect, useId, useRef, useState } from 'react';
import { ArrowRight, X } from '@phosphor-icons/react';
import { useLocalBackHandler } from '../../hooks/useLocalBackHandler';
import { AMSG_RECENT_UPDATE_KEY, HELP_STICKERS_UPDATE_KEY, SULLY_SUPPORT_NOTICE_KEY } from '../../utils/novemberNotices';
import { SULLY_HELP_DESK_AVATAR } from '../../utils/sullyIdentity';
import { trackEvent } from '../../utils/analytics';
import { shouldOfferRelayNotice } from './RelayUpdatePopup';
import receiptCat from '../../assets/sully-support/receipts/cat.webp';
import silverHaloPreview from '../../assets/presets/silver-halo-preview.webp';
import './NovemberUpdatePopups.css';
import NovemberJournal from '../settings/receipts/NovemberJournal';
import { NovemberWorkStats } from './NovemberWorkStats';
import './SupportSafeDialog.css';

type NoticeActions = { onDone: () => void; onVisit: () => void };

export function NovemberNotice({ noticeKey, title, eyebrow, visitLabel, children, additionalPages = [], onDone, onVisit, onRead = onDone, secondary, support = false }: NoticeActions & {
    noticeKey: string; title: string; eyebrow: string; visitLabel: string; children: React.ReactNode; support?: boolean;
    additionalPages?: { title: string; body: React.ReactNode }[];
    onRead?: () => void;
    secondary?: { label: string; action: () => void };
}) {
    const dialog = useRef<HTMLDialogElement>(null);
    const finished = useRef(false);
    const titleId = useId();
    const [page, setPage] = useState(1);
    const pageCount = 1 + additionalPages.length;
    const currentPage = additionalPages[page - 2];
    const pageTitle = currentPage?.title ?? title;
    useEffect(() => {
        const node = dialog.current;
        node?.showModal();
        return () => node?.close();
    }, []);
    const finish = (action: () => void) => {
        if (finished.current) return;
        finished.current = true;
        try { localStorage.setItem(noticeKey, '1'); } catch { /* Storage failure must not trap the user. */ }
        action();
    };
    const back = () => {
        if (page > 1) setPage(page - 1);
        else finish(onDone);
        return true;
    };
    useLocalBackHandler(back, 100);
    return <dialog ref={dialog} className={`november-notice${support ? ' november-notice--support support-safe-dialog' : ''}`}
        aria-labelledby={titleId} onCancel={event => { event.preventDefault(); back(); }}>
        <div className="november-notice-layout">
            <header className="november-notice-heading">
                <p className="november-notice-eyebrow">{eyebrow}{pageCount > 1 && ` · ${page} / ${pageCount}`}</p>
                <h2 id={titleId} aria-live={pageCount > 1 ? 'polite' : undefined}>{pageTitle}</h2>
                <button type="button" className="november-notice-close" aria-label={`关闭${pageTitle}`} onClick={() => finish(onDone)}><X size={20} /></button>
            </header>
            <div key={page} className="november-notice-body" tabIndex={0} aria-label={`${pageTitle}说明`}>{currentPage?.body ?? children}</div>
            <footer className="november-notice-actions">
                {pageCount > 1 ? <>
                    {page === 1
                        ? <button type="button" onClick={() => finish(onVisit)}>{visitLabel}</button>
                        : <button type="button" onClick={() => setPage(page - 1)}>上一页</button>}
                    {page < pageCount
                        ? <button type="button" className="november-notice-primary" onClick={() => setPage(page + 1)}>下一页<ArrowRight size={16} aria-hidden="true" /></button>
                        : <button type="button" className="november-notice-primary" onClick={() => finish(onRead)}>知道了</button>}
                </> : <>
                    <button type="button" onClick={() => finish(secondary?.action ?? onDone)}>{secondary?.label ?? '知道了'}</button>
                    <button type="button" className="november-notice-primary" onClick={() => finish(onVisit)}>{visitLabel}<ArrowRight size={16} aria-hidden="true" /></button>
                </>}
            </footer>
        </div>
    </dialog>;
}

export function HelpStickersUpdatePopup({ onDone, onVisit }: NoticeActions) {
    const version = { 版本: 'changelog-2026-11-19-help-stickers' };
    const shown = useRef(false);
    useEffect(() => {
        if (shown.current) return;
        shown.current = true;
        trackEvent('弹出版本更新提醒', { 版本: 'changelog-2026-11-19-help-stickers' });
    }, []);
    return <NovemberNotice noticeKey={HELP_STICKERS_UPDATE_KEY} eyebrow="11 月 19 日 · 小更新"
        title="Sully-11 答疑与表情包更新" visitLabel="问 Sully-11"
        additionalPages={[{ title: '新内置白框「银晕」', body: <section>
            <img className="november-silver-halo-preview" src={silverHaloPreview} width="585" height="1266" alt="银晕聊天实装预览，角色用浅银色气泡，自己的回复用深灰色气泡" />
            <p>「银晕」给聊天换上深浅两色的切角气泡，每条消息的时间都显示在圆形头像下方。</p>
            <p>在私聊点「＋」→「聊天装扮」→「白框」。在「内置白框」里选「银晕」，点「立即应用」，再确认要使用的角色。</p>
        </section> }, { title: '点头像，看角色心声', body: <section>
            <p>在私聊里，点<strong>角色消息旁的头像</strong>就能打开名片。手机上也可以滑到最新一条消息，松手，再从<strong>消息区底部向上拉一次</strong>。</p>
            <p>打开名片后，点「设定」可以改角色资料，点「日程」可以看 TA 今天的安排。</p>
            <p>想看心声，先为角色开启「日程与情绪」和「情绪感知」。有了心声，就能在名片的「当前」页读到。</p>
        </section> }]}
        onRead={() => { trackEvent('查看更新说明', version); onDone(); }}
        onDone={() => { trackEvent('跳过本次更新说明', version); onDone(); }}
        onVisit={() => { trackEvent('点立刻体验', version); onVisit(); }}>
        <section>
            <img className="november-help-avatar" src={SULLY_HELP_DESK_AVATAR} width="60" height="60" alt="" />
            <h3>找不到设置？问问值班猫</h3>
            <p>在「使用帮助 → 问 Sully-11」写下问题，也可以附上报错截图。点纸飞机发送，再点闪电，11 号就会翻手册帮你找答案。</p>
        </section>
        <section>
            <h3>把相册里的表情带进聊天</h3>
            <p>在私聊点笑脸，再点铅笔进入表情管理。可以一次选多张图、导入整个 ZIP，或粘贴图床链接。默认沿用文件名，也可以选中一批表情，让主 API 看图起名。</p>
            <p>按文件夹整理后，可以为每个角色勾选可用的分组。导出时，本地图片随包保存，图床表情只保存链接。</p>
        </section>
    </NovemberNotice>;
}

export function AmsgRecentUpdatePopup(props: NoticeActions) {
    const showRelay = typeof location === 'undefined' || shouldOfferRelayNotice(location.href);
    return <NovemberNotice {...props} noticeKey={AMSG_RECENT_UPDATE_KEY} eyebrow="SULLYOS · 近期更新" title="最近的主动消息更新" visitLabel="去主动消息设置">
        <section>
            <h3>见面可以暂时挂起了</h3>
            <p>见面对话时回主页、用悬浮球回桌面，或打开别的 App，顶部会出现粉色返回条。点一下，就能回到原来的见面画面。</p>
            <div className="november-notice-date-bar" aria-label="见面返回条示意"><span aria-hidden="true">♡</span> 见面中 · TA · 点击返回 <ArrowRight size={14} aria-hidden="true" /></div>
            <p className="november-notice-hint">挂起保留在本次打开期间；刷新或关闭 SullyOS 后不会保留。</p>
        </section>
        <section>
            <h3>离开一会儿，TA 会来找你</h3>
            <p>见面设置新增「离开提醒」：离开见面或退出 SullyOS 超过设定时长，角色会在私聊里发来一条消息。</p>
            <ul>
                <li>每个角色单独开启，<strong>默认关闭</strong>。滑块可选 <strong>1–60 分钟</strong>，默认 5 分钟。</li>
                <li>回到见面，或在私聊里跟 TA 说话，就会取消这次提醒。</li>
                <li>已启用并配置主动消息 2.0 时由云端发送；未配置时仅能前台生成，SullyOS 切到后台后无法保证送达。</li>
            </ul>
            <aside className="november-notice-worker"><strong>需要更新主动消息 2.0 Worker</strong><p>已开启自动更新的 Worker 会在 12 小时内陆续更新完毕；想立刻体验，也可以在设置中手动更新。</p></aside>
        </section>
        <section>
            <h3>第一次设置，有了更详细的指引</h3>
            <p>优化了主动消息 2.0 首次进入时的引导，补充了配置步骤与说明。</p>
        </section>
        {showRelay && <section>
            <h3>大陆直连中转上线</h3>
            <p>新增内置的主动消息 2.0 大陆中转服务，希望改善大陆网络连接自己 Worker 的体验。领取令牌与使用方式，详见 DC 相关说明。</p>
            <p className="november-notice-hint">入口：设置 → 主动消息 2.0 → 后端 Worker → 大陆连接优化。开启前请先阅读数据转发说明。</p>
        </section>}
    </NovemberNotice>;
}

export function SullySupportNotice({ onDone, onVisit, onDonate }: NoticeActions & { onDonate: () => void }) {
    const shown = useRef(false);
    useEffect(() => {
        if (!shown.current) trackEvent('打赏报告提醒', { 操作: '展示' });
        shown.current = true;
    }, []);
    return <NovemberNotice support noticeKey={SULLY_SUPPORT_NOTICE_KEY} eyebrow="SULLYOS / NOV. 2026"
        title="11月打赏报告已出，快来看看吧！" visitLabel="查看感谢名单"
        onDone={() => { trackEvent('打赏报告提醒', { 操作: '关闭' }); onDone(); }}
        onVisit={() => { trackEvent('打赏报告提醒', { 操作: '查看名单' }); onVisit(); }}
        secondary={{ label: '我要打赏', action: () => { trackEvent('打赏报告提醒', { 操作: '我要打赏' }); onDonate(); } }}>
        <div className="november-receipt-art"><div><i>Feeding Receipt</i><p>猫儿的十一月成绩单</p></div><img src={receiptCat} alt="抱着爱心的 Sully 黑猫" /></div>
        <NovemberWorkStats />
        <NovemberJournal />
        <p>投喂过猫儿的你，来领一张和角色的合影小票吧。第一次来，也欢迎翻翻我们的十一月。如果糯米机刚好陪过你一程，你愿意给的小鱼干，会用在它接下来的更新和维护上。♥</p>
    </NovemberNotice>;
}
