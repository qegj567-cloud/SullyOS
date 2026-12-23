import React, { useState } from 'react';
import { LEGAL_CONTACT_EMAIL } from '../../utils/legalConsent';
import type { DatabaseRescueResult } from '../../utils/databaseRescueExport';

const message = (error: unknown) => error instanceof Error && error.message ? error.message : String(error);

/**
 * 年龄说明页上的数据导出：应用没有挂载，用数据库故障页同一套抢救导出（docs/backup-pipeline.md），
 * 范围和密钥也相同。分两步，因为打包要一段时间，系统分享要在新的点按里拉起。这一页不埋点。
 */
const AgeDataExport: React.FC = () => {
    const [busy, setBusy] = useState(false);
    const [file, setFile] = useState<DatabaseRescueResult | null>(null);
    const [status, setStatus] = useState('');

    const run = async (failure: string, action: () => Promise<void>) => {
        setBusy(true);
        try { await action(); }
        catch (error) {
            console.error(`[age-signal] ${failure}`, error);
            setStatus(`${failure}：${message(error)}`);
        } finally { setBusy(false); }
    };
    const generate = () => run('导出失败 Export failed', async () => {
        setStatus('正在导出… Exporting…');
        const { exportDamagedDatabaseRescue } = await import('../../utils/databaseRescueExport');
        const result = await exportDamagedDatabaseRescue(setStatus);
        setFile(result);
        setStatus(result.summaryText);
    });
    const save = (result: DatabaseRescueResult) => run('保存失败 Could not save the file', async () => {
        const { shareOrDownloadBlob } = await import('../../utils/shareExport');
        const outcome = await shareOrDownloadBlob({ blob: result.blob, fileName: result.fileName, shareTitle: 'SullyOS 数据导出', nativeChunked: true });
        setStatus(outcome === 'cancelled' ? '已取消保存。 Not saved.' : '已打开系统分享，请确认文件已保存。 Please check that the file was saved.');
    });

    return (
        <section className="mt-8 border-t border-slate-200 pt-6 text-sm leading-6 dark:border-slate-800">
            <p>可导出此设备上所有用户的聊天、角色与设置。文件含明文 API 密钥，请勿发送给他人。如有疑问，请联系 <span className="select-text">{LEGAL_CONTACT_EMAIL}</span>。</p>
            <p lang="en" className="mt-2">You can export the chats, characters and settings of all users on this device. The file contains API keys in plain text, so do not send it to anyone. For questions, contact <span className="select-text">{LEGAL_CONTACT_EMAIL}</span>.</p>
            <button
                type="button"
                disabled={busy}
                onClick={() => void (file ? save(file) : generate())}
                className="mt-4 w-full rounded-2xl border border-slate-300 py-3 font-bold transition active:scale-[.98] disabled:opacity-50 dark:border-slate-700"
            >
                {file ? <>保存文件 <span lang="en">Save file</span></> : <>导出数据 <span lang="en">Export data</span></>}
            </button>
            {status && <p role="status" className="mt-3 break-words">{status}</p>}
        </section>
    );
};

export default AgeDataExport;
