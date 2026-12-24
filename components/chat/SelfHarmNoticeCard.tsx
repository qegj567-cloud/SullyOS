import React, { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { ArrowUpRight, X } from '@phosphor-icons/react';
import type { SelfHarmNoticeView } from '../../hooks/useSelfHarmNotice';
import { useLocalBackHandler } from '../../hooks/useLocalBackHandler';
import { SELF_HARM_DIRECTORY_URL, SELF_HARM_REGION_HELP, selfHarmHelpFor, type SelfHarmHelpline } from '../../utils/selfHarmHelplines';
import { SELF_HARM_OTHER_REGION, loadManualRegion, saveManualRegion, selfHarmDisplayRegion, type SelfHarmRegions } from '../../utils/selfHarmRegion';
import { readStoreRegions } from '../../utils/storeRegion';
import LegalDocumentPage from '../legal/LegalDocumentPage';

const LINK_CLASS = "relative font-bold text-slate-900 underline before:absolute before:-inset-x-1 before:-inset-y-1.5 before:content-['']";
const ENGLISH_REGIONS = new Set(['US', 'CA', 'GB', 'AU', 'NZ']);
const REGION_NAMES: Record<string, string> = {
    CN: '中国大陆', HK: '中国香港', MO: '中国澳门', TW: '中国台湾', JP: '日本', KR: '韩国', SG: '新加坡', MY: '马来西亚',
    US: '美国', CA: '加拿大', GB: '英国', AU: '澳大利亚', NZ: '新西兰', DE: '德国', FR: '法国',
};
const LANGUAGE_NAMES: Record<string, string> = {
    zh: '中文', yue: '粤语', en: '英语', es: '西班牙语', fr: '法语', de: '德语', pt: '葡萄牙语', ja: '日语', ko: '韩语', ms: '马来语',
    hi: '印地语', ne: '尼泊尔语', ur: '乌尔都语', pa: '旁遮普语', id: '印尼语', tl: '他加禄语', vi: '越南语', bn: '孟加拉语', th: '泰语',
};
const dial = (contact: string) => contact.replace(/[^\d+]/g, '');

/** 同一条热线的电话和短信并成一行：名称或号码相同，并且时段、语言一样。 */
const groupLines = (lines: SelfHarmHelpline[]) => lines.reduce<SelfHarmHelpline[][]>((groups, line) => {
    const same = groups.find(([first]) => (first.name === line.name || first.contact === line.contact)
        && first.hours === line.hours && first.languages.join() === line.languages.join());
    if (same) same.push(line);
    else groups.push([line]);
    return groups;
}, []);

/** 一个地区的热线、急救电话、地区选择和功能说明入口。聊天里的卡片和设置里的「心理援助」共用。 */
function SelfHarmHelp({ regions }: { regions: SelfHarmRegions }) {
    const [manual, setManual] = useState(loadManualRegion);
    const [reading, setReading] = useState(false);
    useLocalBackHandler(() => { setReading(false); return true; }, 30, reading);
    const help = selfHarmHelpFor(selfHarmDisplayRegion(regions, manual));
    const auto = selfHarmHelpFor(selfHarmDisplayRegion(regions, ''));
    const choose = (region: string) => { setManual(region); saveManualRegion(region); };

    return <>
        {help ? <ul className="space-y-2 text-sm">
            {groupLines(help.helplines).map(lines => <li key={lines[0].contact}>
                <span className="break-words">{lines[0].nameZh ?? lines[0].name}</span>
                {lines.map(line => <React.Fragment key={line.kind}>
                    {' '}<span className="whitespace-nowrap">{(lines.length > 1 || line.kind === 'text') && (line.kind === 'text' ? '短信 ' : '电话 ')}
                        <a href={`${line.kind === 'text' ? 'sms' : 'tel'}:${dial(line.contact)}`} className={LINK_CLASS}>{line.contact}</a></span>
                </React.Fragment>)}
                {/* 外链由系统浏览器打开 */}
                {lines[0].url && <>{' '}<a href={lines[0].url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-0.5 whitespace-nowrap underline">官网<ArrowUpRight size={12} aria-hidden="true" /></a></>}
                <span className="block text-xs leading-relaxed text-slate-500">{[
                    ...(lines[0].nameZh ? new Set(lines.map(line => line.name)) : []),
                    lines[0].hours === '24h' ? '24 小时' : lines[0].hours,
                    lines[0].languages.map(code => LANGUAGE_NAMES[code] ?? code).join('、'),
                ].join(' · ')}</span>
            </li>)}
            <li>情况紧急请拨急救电话 <a href={`tel:${dial(help.emergency)}`} className={LINK_CLASS}>{help.emergency}</a></li>
        </ul> : <div className="space-y-2 text-sm leading-relaxed">
            <p>请联系当地急救电话或心理援助热线。</p>
            <a href={SELF_HARM_DIRECTORY_URL} target="_blank" rel="noreferrer" className={`inline-flex items-center gap-0.5 ${LINK_CLASS}`}>国际求助热线目录<ArrowUpRight size={14} aria-hidden="true" /></a>
        </div>}
        {/* 放在号码后面：键盘弹起、卡片被压矮时先露出号码 */}
        {help && ENGLISH_REGIONS.has(help.region) && <p lang="en" className="mt-3 text-sm leading-relaxed">If you are going through a difficult time, support is available.</p>}
        <div className="mt-3 flex items-center justify-between gap-3 border-t border-slate-100 pt-2 text-xs text-slate-600">
            <label className="flex min-w-0 items-center gap-2">
                <span className="shrink-0">显示地区</span>
                {/* 16px：字号再小，iOS 点开选择时会放大整个页面 */}
                <select value={manual} onChange={event => choose(event.target.value)}
                    className="min-h-[36px] min-w-0 flex-1 truncate rounded-xl bg-slate-100 px-2 text-[16px] text-slate-700 [color-scheme:light]">
                    <option value="">自动（{auto ? REGION_NAMES[auto.region] : '其他地区'}）</option>
                    {Object.keys(SELF_HARM_REGION_HELP).map(code => <option key={code} value={code}>{REGION_NAMES[code] ?? code}</option>)}
                    <option value={SELF_HARM_OTHER_REGION}>其他地区</option>
                </select>
            </label>
            <button type="button" onClick={() => setReading(true)} className="min-h-[36px] shrink-0 underline">功能说明</button>
        </div>
        {/* 挂到 body：说明页全屏，留在卡片里会被卡片的范围裁掉 */}
        {reading && createPortal(<LegalDocumentPage doc="crisis" onBack={() => setReading(false)} />, document.body)}
    </>;
}

/** 设置里的「心理援助」：随时能看到当前地区的热线。不计数。 */
export function SelfHarmHelpSection() {
    const [regions, setRegions] = useState<SelfHarmRegions | null>(null);
    useEffect(() => {
        let alive = true;
        void readStoreRegions().then(next => { if (alive) setRegions(next); });
        return () => { alive = false; };
    }, []);
    return regions && <div className="text-slate-700"><SelfHarmHelp regions={regions} /></div>;
}

const TOP = 'calc(var(--safe-top, 0px) + 64px)';
const CARD_TEXT = '如果你正在经历很难熬的时刻，可以找人说说，有人愿意听。';
const HINT_TEXT = '如需心理援助，可查看求助热线';

/** 消息列表至少留出这么高：贴底时正好露出最后一条短消息和它的时间。 */
const LIST_MIN = 100;
const CARD_MIN = 120;
const GAP = 8;

/**
 * 提示浮在聊天页上方，消息列表用上边距让出它占的位置，刚发的消息不会被盖住。
 * 提示不能放进 .sully-chat-root 的文档流（会吃到用户的美化），所以量好高度直接写在列表上；
 * 列表变矮后由 useChatViewportAnchor 保持贴底。
 */
function useListClearance(noticeRef: RefObject<HTMLElement>, listRef: RefObject<HTMLElement>, view: SelfHarmNoticeView | null) {
    useLayoutEffect(() => {
        const notice = noticeRef.current;
        const list = listRef.current;
        if (!notice || !list) return;
        let margin = 0;
        const fit = () => {
            const rect = list.getBoundingClientRect();
            // 用 offsetTop 而不是 getBoundingClientRect：淡入动画期间后者带着位移
            const top = notice.offsetTop + (notice.offsetParent?.getBoundingClientRect().top ?? 0);
            // 键盘或面板打开时空间不够，先压矮卡片（内部滚动），列表和输入栏照常露出来
            if (view?.kind === 'card') notice.style.maxHeight = `${Math.max(CARD_MIN, rect.bottom - LIST_MIN - top)}px`;
            const naturalTop = rect.top - margin;
            const next = Math.max(0, Math.min(top + notice.offsetHeight + GAP - naturalTop, rect.bottom - naturalTop - LIST_MIN));
            if (Math.abs(next - margin) < 1) return;
            margin = next;
            list.style.setProperty('margin-top', `${margin}px`, 'important');
        };
        fit();
        const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(fit);
        observer?.observe(notice);
        observer?.observe(list);
        return () => {
            observer?.disconnect();
            list.style.removeProperty('margin-top');
        };
    }, [noticeRef, listRef, view]);
}

/**
 * 聊天里的求助提示：完整卡片，或一行轻提示。挂在 .sully-chat-root 之外，自带浅底深字，任何聊天美化下都清晰可读。
 * 不进聊天记录、不发给模型；热线的核实来源见 docs/in-use-notices.md。
 * view 为空时也要挂着：读屏只播报已经在页面里的节点的变化，连同内容一起插入的常常不念。
 */
export default function SelfHarmNoticeCard({ view, listRef, onExpand, onClose }: {
    view: SelfHarmNoticeView | null;
    /** 聊天页的消息列表（滚动容器）。 */
    listRef: RefObject<HTMLElement>;
    onExpand: () => void;
    onClose: () => void;
}) {
    const cardRef = useRef<HTMLElement>(null);
    useListClearance(cardRef, listRef, view);
    const expanded = useRef(false);
    // 从轻提示展开后按钮没了，焦点接到卡片上。自动弹出的卡片不抢焦点，否则会收起正在用的键盘
    useEffect(() => {
        if (view?.kind === 'card' && expanded.current) cardRef.current?.focus({ preventScroll: true });
        expanded.current = false;
    }, [view]);

    return <>
        <div role="status" className="sr-only">{view && (view.kind === 'card' ? CARD_TEXT : HINT_TEXT)}</div>
        {view?.kind === 'hint' && <section
            ref={cardRef}
            role="region"
            aria-label="求助提示"
            className="sully-system-ui absolute inset-x-3 z-[190] mx-auto flex w-fit max-w-full items-center rounded-full border border-slate-200 bg-white text-xs text-slate-600 shadow-sm animate-fade-in"
            style={{ top: TOP }}
        >
            <button type="button" onClick={() => { expanded.current = true; onExpand(); }} className="min-h-[36px] min-w-0 truncate pl-4 pr-1 underline underline-offset-2">{HINT_TEXT}</button>
            {/* 伪元素把可点范围扩到 44px */}
            <button type="button" aria-label="关闭求助提示" onClick={onClose}
                className="relative flex h-9 w-9 shrink-0 items-center justify-center text-slate-500 before:absolute before:-inset-1 before:content-['']"><X size={14} /></button>
        </section>}
        {view?.kind === 'card' && <section
            ref={cardRef}
            tabIndex={-1}
            role="region"
            aria-label="求助信息"
            className="sully-system-ui absolute inset-x-3 z-[190] mx-auto flex max-w-sm flex-col rounded-2xl border border-slate-200 bg-white p-4 text-slate-800 shadow-xl outline-none animate-fade-in"
            // 高度上限由 useListClearance 按列表和输入栏的实际位置写
            style={{ top: TOP }}
        >
            <div className="flex shrink-0 items-start gap-3">
                <p className="flex-1 text-sm leading-relaxed">{CARD_TEXT}</p>
                <button type="button" aria-label="关闭求助信息" onClick={onClose}
                    className="-m-3 flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-slate-500">
                    <X size={18} />
                </button>
            </div>
            <div className="mt-3 min-h-0 overflow-x-hidden overflow-y-auto overscroll-contain">
                <SelfHarmHelp regions={view.regions} />
            </div>
        </section>}
    </>;
}
