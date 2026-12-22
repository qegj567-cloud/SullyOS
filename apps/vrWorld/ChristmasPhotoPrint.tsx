import React, { useEffect, useRef, useState } from 'react';
import { DownloadSimple } from '@phosphor-icons/react';
import { Capacitor } from '@capacitor/core';
import { getBlobForRef } from '../../utils/blobRef';
import { shareOrDownloadBlob } from '../../utils/shareExport';
import { trackChristmasFeature } from '../../utils/sarAnalytics';

export function ChristmasPhotoPrint({ image, collected = false }: {image: string | Blob; collected?: boolean}) {
    const [print, setPrint] = useState<{url: string; blob: Blob}>();
    const [missing, setMissing] = useState(false);
    const [busy, setBusy] = useState(false);
    const [status, setStatus] = useState('');
    const seen = useRef(false);
    useEffect(() => {
        if (collected && !seen.current) trackChristmasFeature('photo-view');
        seen.current = true;
    }, [collected]);
    useEffect(() => {
        let active = true, url = '';
        setPrint(undefined); setMissing(false); setStatus('');
        void (async () => {
            const blob = typeof image === 'string' ? await getBlobForRef(image) : image;
            if (!active) return;
            if (!blob || !blob.type.startsWith('image/')) return setMissing(true);
            url = URL.createObjectURL(blob);
            setPrint({url, blob});
        })().catch(error => { console.warn('[圣诞合照] 原图读取失败', error); if (active) setMissing(true); });
        return () => { active = false; if (url) URL.revokeObjectURL(url); };
    }, [image]);
    const exportPrint = async () => {
        if (!print || busy) return;
        setBusy(true); setStatus('');
        try {
            const result = await shareOrDownloadBlob({
                blob: print.blob, fileName: '彼方圣诞特快-2026.12.25.png', shareTitle: '彼方圣诞特快',
                preferDownloadOnWeb: true, nativeChunked: true,
            });
            trackChristmasFeature(result === 'cancelled' ? 'photo-cancel' : 'photo-export');
            setStatus(result === 'downloaded' ? '已开始下载' : result === 'shared' ? '已交给系统分享' : '已取消分享');
        } catch (error) {
            console.warn('[圣诞合照] 导出失败', error);
            trackChristmasFeature('photo-export-failed');
            setStatus('导出失败，请再试一次。');
        } finally { setBusy(false); }
    };
    if (missing) return <p role="alert">暂时找不到合照原图，请恢复对应的媒体备份。</p>;
    return <div className="kanata-photo-print">
        {print && <img src={print.url} alt="彼方圣诞特快合照" onError={() => setMissing(true)}/>}
        <button type="button" disabled={!print || busy} className="kanata-photo-download" onClick={exportPrint}>
            <DownloadSimple size={18}/>{Capacitor.isNativePlatform() ? '保存或分享合照' : '下载合照'}
        </button>
        {status && <small role="status">{status}</small>}
    </div>;
}
