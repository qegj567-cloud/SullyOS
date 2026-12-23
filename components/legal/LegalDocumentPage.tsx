import React, { useEffect, useMemo, useState } from 'react';
import { parseLegalMarkdown, type LegalInline, type LegalList } from '../../utils/legalMarkdown';
import type { LegalDocId } from '../../utils/legalConsent';

export const LEGAL_DOC_TITLES: Record<LegalDocId, string> = {
    privacy: '隐私政策', terms: '用户协议', 'privacy-en': 'Privacy Policy', 'terms-en': 'User Agreement',
    crisis: '求助提示说明', 'crisis-en': 'About Crisis Support',
};
// 正文约 50KB，大多数启动用不到（老设备不弹确认页），打开阅读页时再加载。
// 两份协议的分包在离线预缓存里（scripts/static-cache-build.ts），断网也能打开。
const SOURCES: Record<LegalDocId, () => Promise<{ default: string }>> = {
    privacy: () => import('../../legal/privacy-policy.md?raw'),
    terms: () => import('../../legal/user-agreement.md?raw'),
    'privacy-en': () => import('../../legal/privacy-policy.en.md?raw'),
    'terms-en': () => import('../../legal/user-agreement.en.md?raw'),
    crisis: () => import('../../legal/crisis-support.md?raw'),
    'crisis-en': () => import('../../legal/crisis-support.en.md?raw'),
};

const renderInline = (parts: (LegalInline | LegalList)[]): React.ReactNode =>
    parts.map((part, i) => {
        if ('items' in part) return <ul key={i} className="mt-1 list-disc space-y-1 pl-5">{renderItems(part)}</ul>;
        return part.bold ? <strong key={i} className="font-semibold text-slate-900">{part.text}</strong> : <React.Fragment key={i}>{part.text}</React.Fragment>;
    });

const renderItems = (list: LegalList) => list.items.map((item, i) => <li key={i}>{renderInline(item)}</li>);

/**
 * 打包在应用里的文档阅读页（协议正文、救援模式指引）。全屏、自带滚动，固定浅色、不继承外层与聊天装扮，
 * 和设置页一个色调；在主界面挂载前也能用。正文只支持 utils/legalMarkdown.ts 认的几种写法。
 * 没有 onBack 时（网址直达）不显示返回。
 */
export const MarkdownDocumentPage: React.FC<{ title: string; source: string; onBack?: () => void; action?: React.ReactNode }> = ({ title, source, onBack, action }) => {
    const blocks = useMemo(() => parseLegalMarkdown(source), [source]);
    return (
        <div role="dialog" aria-modal="true" aria-label={title} className="sully-side-inset fixed inset-0 z-[10000] flex flex-col bg-white text-slate-700 [color-scheme:light]">
            <header className="shrink-0 border-b border-slate-200" style={{ paddingTop: 'var(--safe-top, 0px)' }}>
                <div className="relative flex h-12 items-center justify-center px-12">
                    {onBack && (
                        <button type="button" onClick={onBack} aria-label="返回" className="absolute left-2 rounded-full p-2 text-slate-600 active:bg-black/5">
                            <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={1.8} stroke="currentColor" className="h-6 w-6"><path strokeLinecap="round" strokeLinejoin="round" d="M15.75 19.5 8.25 12l7.5-7.5" /></svg>
                        </button>
                    )}
                    <h1 className="text-base font-semibold text-slate-900">{title}</h1>
                    {action}
                </div>
            </header>
            <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain" style={{ paddingBottom: 'calc(var(--safe-bottom, 0px) + 2.5rem)' }}>
                <article className="mx-auto max-w-2xl select-text px-5 pt-6 text-[15px] leading-7 break-words">
                    {blocks.map((block, i) => {
                        if (block.type === 'heading') {
                            const Tag = (['h2', 'h3', 'h4'] as const)[block.level - 1];
                            const size = ['mb-4 text-xl', 'mt-8 mb-2 text-[17px]', 'mt-5 mb-1 text-[15px]'][block.level - 1];
                            return <Tag key={i} className={`${size} font-semibold leading-snug text-slate-900`}>{renderInline(block.content)}</Tag>;
                        }
                        if (block.type === 'list') {
                            return <ul key={i} className="my-3 list-disc space-y-1 pl-5">{renderItems(block)}</ul>;
                        }
                        return <p key={i} className="my-3">{renderInline(block.content)}</p>;
                    })}
                </article>
            </div>
        </div>
    );
};

// 有中英两份的正文，右上角互相切换
const OTHER_LANGUAGE: Partial<Record<LegalDocId, { doc: LegalDocId; label: string }>> = {
    privacy: { doc: 'privacy-en', label: 'English' },
    'privacy-en': { doc: 'privacy', label: '中文' },
    terms: { doc: 'terms-en', label: 'English' },
    'terms-en': { doc: 'terms', label: '中文' },
    crisis: { doc: 'crisis-en', label: 'English' },
    'crisis-en': { doc: 'crisis', label: '中文' },
};

/** 协议阅读页。正文加载完之前只显示标题栏。 */
const LegalDocumentPage: React.FC<{ doc: LegalDocId; onBack?: () => void }> = ({ doc: opened, onBack }) => {
    const [doc, setDoc] = useState(opened);
    const [loaded, setLoaded] = useState<{ doc: LegalDocId; source: string } | null>(null);
    useEffect(() => {
        let alive = true;
        SOURCES[doc]().then(
            module => { if (alive) setLoaded({ doc, source: module.default }); },
            error => {
                console.warn(`[legal] 加载正文失败：${doc}`, error);
                if (alive) setLoaded({ doc, source: '正文加载失败，请联网后重新打开。' });
            },
        );
        return () => { alive = false; };
    }, [doc]);
    const other = OTHER_LANGUAGE[doc];
    return <MarkdownDocumentPage title={LEGAL_DOC_TITLES[doc]} source={loaded?.doc === doc ? loaded.source : ''} onBack={onBack}
        action={other && <button type="button" onClick={() => setDoc(other.doc)} className="absolute right-2 min-h-[44px] px-2 text-sm text-slate-600 active:opacity-60">{other.label}</button>} />;
};

export default LegalDocumentPage;
