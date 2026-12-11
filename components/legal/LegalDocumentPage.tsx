import React, { useMemo } from 'react';
import privacyPolicy from '../../legal/privacy-policy.md?raw';
import userAgreement from '../../legal/user-agreement.md?raw';
import { parseLegalMarkdown, type LegalInline } from '../../utils/legalMarkdown';
import type { LegalDocId } from '../../utils/legalConsent';

export const LEGAL_DOC_TITLES: Record<LegalDocId, string> = { privacy: '隐私政策', terms: '用户协议' };
const SOURCES: Record<LegalDocId, string> = { privacy: privacyPolicy, terms: userAgreement };

const renderInline = (parts: LegalInline[]) =>
    parts.map((part, i) => part.bold ? <strong key={i} className="font-semibold text-slate-900">{part.text}</strong> : <React.Fragment key={i}>{part.text}</React.Fragment>);

/**
 * 打包在应用里的文档阅读页（协议正文、救援模式指引）。全屏、自带滚动，固定浅色、不继承外层与聊天装扮，
 * 和设置页一个色调；在主界面挂载前也能用。正文只支持 utils/legalMarkdown.ts 认的几种写法。
 * 没有 onBack 时（网址直达）不显示返回。
 */
export const MarkdownDocumentPage: React.FC<{ title: string; source: string; onBack?: () => void }> = ({ title, source, onBack }) => {
    const blocks = useMemo(() => parseLegalMarkdown(source), [source]);
    return (
        <div role="dialog" aria-modal="true" aria-label={title} className="fixed inset-0 z-[10000] flex flex-col bg-white text-slate-700 [color-scheme:light]">
            <header className="shrink-0 border-b border-slate-200" style={{ paddingTop: 'var(--safe-top, 0px)' }}>
                <div className="relative flex h-12 items-center justify-center px-12">
                    {onBack && (
                        <button type="button" onClick={onBack} aria-label="返回" className="absolute left-2 rounded-full p-2 text-slate-600 active:bg-black/5">
                            <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={1.8} stroke="currentColor" className="h-6 w-6"><path strokeLinecap="round" strokeLinejoin="round" d="M15.75 19.5 8.25 12l7.5-7.5" /></svg>
                        </button>
                    )}
                    <h1 className="text-base font-semibold text-slate-900">{title}</h1>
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
                            return <ul key={i} className="my-3 list-disc space-y-1 pl-5">{block.items.map((item, j) => <li key={j}>{renderInline(item)}</li>)}</ul>;
                        }
                        return <p key={i} className="my-3">{renderInline(block.content)}</p>;
                    })}
                </article>
            </div>
        </div>
    );
};

/** 协议阅读页。 */
const LegalDocumentPage: React.FC<{ doc: LegalDocId; onBack?: () => void }> = ({ doc, onBack }) =>
    <MarkdownDocumentPage title={LEGAL_DOC_TITLES[doc]} source={SOURCES[doc]} onBack={onBack} />;

export default LegalDocumentPage;
