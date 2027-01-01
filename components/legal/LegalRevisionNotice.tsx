import React, { useState } from 'react';
import { createPortal } from 'react-dom';
import { useLocalBackHandler } from '../../hooks/useLocalBackHandler';
import { LEGAL_REVISION, markLegalRevisionSeen } from '../../utils/legalConsent';
import ConfirmDialog from '../os/ConfirmDialog';
import LegalDocumentPage from './LegalDocumentPage';

/** 隐私政策有重大修订时，启动后提示一次改了什么，不要求重新同意。给谁看见 utils/legalConsent.ts 的 isLegalRevisionUnread。 */
const LegalRevisionNotice: React.FC<{ onClose: () => void }> = ({ onClose }) => {
    const [reading, setReading] = useState(false);
    useLocalBackHandler(() => { onClose(); return true; }, 130, reading);

    // 挂到 body：留在外壳里会被状态栏压住
    if (reading) return createPortal(<LegalDocumentPage doc="privacy" onBack={onClose} />, document.body);
    return (
        <ConfirmDialog
            isOpen
            title="隐私政策已更新"
            message={<div className="text-left">
                <p>本次补充说明了以下内容：</p>
                <ul className="my-2 list-disc space-y-1 pl-5">
                    {LEGAL_REVISION.changes.map(change => <li key={change}>{change}</li>)}
                </ul>
                <p>《用户协议》同步更新。两份全文可在「设置 → 关于」中查看。</p>
            </div>}
            confirmText="查看全文"
            cancelText="关闭"
            onConfirm={() => { markLegalRevisionSeen(); setReading(true); }}
            onCancel={() => { markLegalRevisionSeen(); onClose(); }}
        />
    );
};

export default LegalRevisionNotice;
