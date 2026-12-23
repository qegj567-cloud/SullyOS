import React, { useId, useRef } from 'react';
import { useLocalBackHandler } from '../../hooks/useLocalBackHandler';
import { trackEvent } from '../../utils/analytics';
import { getLocalDateKey } from '../../utils/localDate';
import { CHRISTMAS_MOMENT_LAUNCH_KEY } from '../../utils/novemberNotices';
import { Postcard } from '../events/christmas/fifth/Postcard';
import { useUpdateDialog } from './useUpdateDialog';
import './ChristmasMomentPopup.css';

const version = { 版本: 'changelog-2026-12-24-christmas-moment' };
const NIGHT_POSTCARD = <Postcard ornament="星星" />;

type Props = {
    onDone: () => void;
    onVisit: () => void;
    dateKey?: string;
    preview?: boolean;
};

export const ChristmasMomentPopup = React.memo(function ChristmasMomentPopup({
    onDone,
    onVisit,
    dateKey,
    preview = false,
}: Props) {
    const titleId = useId();
    const descId = useId();
    const finished = useRef(false);
    const day = dateKey || getLocalDateKey();
    const isChristmasDay = day === '2026-12-25';

    const dialog = useUpdateDialog(onDone, () => {
        if (!preview) trackEvent('弹出版本更新提醒', version);
    });

    const finish = (action: 'close' | 'visit') => {
        if (finished.current) return;
        finished.current = true;
        if (!preview) {
            try { localStorage.setItem(CHRISTMAS_MOMENT_LAUNCH_KEY, '1'); } catch { /* Still dismiss. */ }
            try {
                if (action === 'visit') trackEvent('点立刻体验', version);
                else trackEvent('跳过本次更新说明', version);
            } catch { /* A tracker failure cannot block the launcher. */ }
        }
        if (action === 'visit') onVisit();
        else onDone();
    };

    useLocalBackHandler(() => { finish('close'); return true; }, 100);

    return (
        <dialog
            ref={dialog}
            className="xmas-moment-launch"
            aria-labelledby={titleId}
            aria-describedby={descId}
            onCancel={event => { event.preventDefault(); finish('close'); }}
        >
            <div className="xmas-moment-card">
                <button
                    type="button"
                    className="xmas-moment-close"
                    aria-label="关闭圣诞限定时光提醒"
                    onClick={() => finish('close')}
                >
                    <svg viewBox="0 0 20 20" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
                        <path d="M4 4l12 12M4 16L16 4" />
                    </svg>
                </button>

                <div className="xmas-moment-art">
                    {NIGHT_POSTCARD}
                </div>

                <div className="xmas-moment-body">
                    <div className="xmas-moment-date">
                        <span>{isChristmasDay ? '圣诞节 · 限定时光' : '平安夜 · 限定时光'}</span>
                        <time>{isChristmasDay ? '2026 · 12 · 25' : '2026 · 12 · 24'}</time>
                    </div>

                    <h2 id={titleId}>{isChristmasDay ? '圣诞夜，好像有人在找你' : '圣诞前夕，好像有人在找你'}</h2>

                    <p id={descId} className="xmas-moment-copy">
                        怪奇圣诞夜市亮灯了，零点前的最后五分钟还留着位子。去「特别时光 · 第五分钟」，选一位此刻想见的人赴约吧。
                    </p>
                </div>

                <footer className="xmas-moment-actions">
                    <button type="button" className="xmas-moment-visit" onClick={() => finish('visit')}>
                        <span>去赴约</span>
                        <svg viewBox="0 0 20 20" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                            <path d="M3 10h14m-6-6 6 6-6 6" />
                        </svg>
                    </button>
                    <button type="button" className="xmas-moment-later" onClick={() => finish('close')}>
                        先把这张票收好
                    </button>
                    <p className="xmas-moment-note">12.24 – 12.25 首次打开提醒一次，之后可随时从桌面「特别时光」进入</p>
                </footer>
            </div>
        </dialog>
    );
});
