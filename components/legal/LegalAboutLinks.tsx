import React, { useState } from 'react';
import { createPortal } from 'react-dom';
import { useLocalBackHandler } from '../../hooks/useLocalBackHandler';
import { LEGAL_CONTACT_EMAIL, LEGAL_OPERATOR, type LegalDocId } from '../../utils/legalConsent';
import LegalDocumentPage, { LEGAL_DOC_TITLES } from './LegalDocumentPage';

const DOCS: LegalDocId[] = ['privacy', 'terms'];

/** 设置页「关于」：两份协议的阅读入口与反馈邮箱。复制按钮沿用装扮库举报入口的做法。 */
const LegalAboutLinks: React.FC = () => {
    const [reading, setReading] = useState<LegalDocId | null>(null);
    const [notice, setNotice] = useState('');
    useLocalBackHandler(() => { setReading(null); return true; }, 30, reading !== null);
    const copyEmail = async () => {
        try { await navigator.clipboard.writeText(LEGAL_CONTACT_EMAIL); setNotice('已复制邮箱'); }
        catch { setNotice('复制失败，请长按文字手动复制'); }
    };

    return (<>
        <div className="divide-y divide-slate-100 text-sm text-slate-700">
            {DOCS.map(doc => (
                <button key={doc} type="button" onClick={() => setReading(doc)} className="flex w-full items-center justify-between py-3 text-left active:opacity-60">
                    <span>《{LEGAL_DOC_TITLES[doc]}》</span>
                    <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor" className="h-4 w-4 text-slate-300"><path strokeLinecap="round" strokeLinejoin="round" d="m8.25 4.5 7.5 7.5-7.5 7.5" /></svg>
                </button>
            ))}
            <div className="py-3">
                <div>反馈与联系</div>
                <div className="mt-2 flex flex-wrap items-center gap-2">
                    <span className="select-text font-mono text-xs text-slate-600">{LEGAL_CONTACT_EMAIL}</span>
                    <button type="button" onClick={() => void copyEmail()} className="rounded-lg bg-slate-100 px-2.5 py-1 text-xs font-bold text-slate-600 active:scale-95">复制</button>
                    <a href={`mailto:${LEGAL_CONTACT_EMAIL}`} className="rounded-lg bg-slate-100 px-2.5 py-1 text-xs font-bold text-slate-600 active:scale-95">写邮件</a>
                </div>
                {notice && <p role="status" className="mt-2 text-xs text-slate-500">{notice}</p>}
                <p className="mt-3 text-xs text-slate-400">{LEGAL_OPERATOR}</p>
            </div>
        </div>
        {/* 挂到 body：留在设置 App 容器里会被外壳的状态栏压住 */}
        {reading && createPortal(<LegalDocumentPage doc={reading} onBack={() => setReading(null)} />, document.body)}
    </>);
};

export default LegalAboutLinks;
