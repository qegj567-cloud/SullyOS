import React, { useState } from 'react';
import { acceptLegalConsent, type LegalDocId } from '../../utils/legalConsent';
import LegalDocumentPage, { LEGAL_DOC_TITLES } from './LegalDocumentPage';
import Checkbox from '../os/Checkbox';

const DocLink: React.FC<{ doc: LegalDocId; onOpen: (doc: LegalDocId) => void }> = ({ doc, onOpen }) => (
    // 书名号自带半格空白，下划线只画在标题文字下面，不然看着像链接前多了个空格
    <button type="button" onClick={() => onOpen(doc)} className="font-medium text-primary">
        《<span className="underline underline-offset-2">{LEGAL_DOC_TITLES[doc]}</span>》
    </button>
);

/**
 * 首次启动确认页。确认之前不挂载应用本身，所以来源提醒、统计告知、通知权限申请等都排在它之后。
 * 没有「不同意」按钮：iOS 不允许应用自己退出，不勾选就停在这一页。见 docs/legal-consent.md。
 */
const LegalConsentGate: React.FC<{ needed: boolean; children: React.ReactNode }> = ({ needed, children }) => {
    const [pending, setPending] = useState(needed);
    const [checked, setChecked] = useState(false);
    const [reading, setReading] = useState<LegalDocId | null>(null);

    if (!pending) return <>{children}</>;

    return (
        <div className="sully-side-inset fixed inset-0 z-[10000] overflow-y-auto overscroll-contain bg-white text-slate-700 [color-scheme:light] dark:bg-slate-950 dark:text-slate-300 dark:[color-scheme:dark]">
            <div
                className="mx-auto flex min-h-full max-w-md flex-col px-6 pt-[calc(var(--safe-top,0px)+4rem)] pb-[calc(var(--safe-bottom,0px)+1.5rem)] short:max-w-2xl short:pt-[calc(var(--safe-top,0px)+1.25rem)] short:pb-[calc(var(--safe-bottom,0px)+0.75rem)]"
                {...(reading ? { inert: '' } : {})}
            >
                <h1 className="text-2xl font-bold text-slate-900 dark:text-white">使用前请确认</h1>
                <ul className="mt-8 space-y-5 short:mt-3 short:space-y-1 text-[15px] leading-7">
                    <li>本应用仅面向年满 18 周岁的用户。</li>
                    <li>角色的回复由 AI 模型生成，不是真人，内容可能不准确。</li>
                    <li>聊天内容保存在本机，并发送给你自己配置的模型服务商。项目方不接收你的聊天内容。</li>
                </ul>
                <p className="mt-5 short:mt-1 text-[15px] leading-7">
                    详细说明见<DocLink doc="terms" onOpen={setReading} />和<DocLink doc="privacy" onOpen={setReading} />。
                </p>

                <div className="mt-auto pt-10 short:pt-3">
                    <Checkbox
                        checked={checked}
                        onChange={setChecked}
                        className="items-start gap-3 text-sm leading-6 [&>span:first-child]:mt-1"
                        label="我已年满 18 周岁，并已阅读并同意《用户协议》和《隐私政策》"
                    />
                    <button
                        type="button"
                        disabled={!checked}
                        onClick={() => { acceptLegalConsent(); setPending(false); }}
                        className="mt-5 short:mt-3 w-full rounded-2xl bg-primary-fill py-3.5 text-sm font-bold text-on-primary transition active:scale-[.98] disabled:bg-slate-200 disabled:text-slate-400 disabled:active:scale-100 dark:disabled:bg-slate-800 dark:disabled:text-slate-500"
                    >
                        同意并继续
                    </button>
                </div>
            </div>
            {reading && <LegalDocumentPage doc={reading} onBack={() => setReading(null)} />}
        </div>
    );
};

export default LegalConsentGate;
