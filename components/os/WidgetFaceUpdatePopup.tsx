import React from 'react';
import { NovemberNotice } from './NovemberUpdatePopups';
import { trackEvent } from '../../utils/analytics';
import { WIDGET_FACE_UPDATE_KEY } from '../../utils/novemberNotices';
import './WidgetFaceUpdatePopup.css';

const VERSION = { 版本: 'changelog-2027-01-02-widget-face' };

/** 一个 2×2 组件和旁边四个图标的示意。对齐时组件下沿和图标下沿齐平，铺满时落在图标和名字之间。 */
const Example = ({ label, fill = false }: { label: string; fill?: boolean }) => (
    <figure>
        <svg viewBox="0 0 126 80" aria-hidden="true">
            <rect className="widget-face-card" {...(fill ? { x: 2, width: 62, height: 62 } : { x: 5, width: 56, height: 56 })} y="8" rx="11" />
            {[68, 98].flatMap(x => [8, 44].map(y => <g key={`${x}-${y}`} className="widget-face-icon">
                <rect x={x} y={y} width="20" height="20" rx="6.5" /><rect x={x + 3} y={y + 24} width="14" height="3" rx="1.5" />
            </g>))}
        </svg>
        <figcaption>{label}</figcaption>
    </figure>
);

/** 桌面组件改为与图标对齐后，告诉用户怎么换回原来的大小（docs/launcher-widgets.md「显示大小」）。 */
export function WidgetFaceUpdatePopup({ onDone, onVisit }: { onDone: () => void; onVisit: () => void }) {
    return <NovemberNotice noticeKey={WIDGET_FACE_UPDATE_KEY} eyebrow="桌面 · 1 月 2 日"
        title="桌面组件已与应用图标对齐" visitLabel="去整理桌面"
        onShown={() => trackEvent('弹出版本更新提醒', VERSION)}
        secondary={{ label: '知道了', action: () => { trackEvent('查看更新说明', VERSION); onDone(); } }}
        onDone={() => { trackEvent('跳过本次更新说明', VERSION); onDone(); }}
        onVisit={() => { trackEvent('点立刻体验', VERSION); onVisit(); }}>
        <div className="widget-face-examples"><Example label="对齐图标" /><Example label="铺满格子" fill /></div>
        <p>组件边缘现与应用图标对齐，部分组件略小于以前。</p>
        <p>如需使用原来的大小，请长按桌面进入整理模式，点击组件，在「显示大小」中选择「铺满格子」。点击「应用到全部组件」可一次更改全部组件。</p>
    </NovemberNotice>;
}
