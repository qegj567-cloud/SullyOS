import React from 'react';
import { NovemberNotice } from './NovemberUpdatePopups';
import { trackEvent } from '../../utils/analytics';
import { packageHas } from '../../utils/iosPackage';
import { RELEASE_V325_UPDATE_KEY } from '../../utils/novemberNotices';
import { RELEASE_V325, RELEASE_V325_HIGHLIGHTS } from '../../utils/releaseV325';

const VERSION = { 版本: RELEASE_V325.id };

export function ReleaseV325Popup({ onDone, onVisit }: { onDone: () => void; onVisit: () => void }) {
    return <NovemberNotice noticeKey={RELEASE_V325_UPDATE_KEY} eyebrow={`${RELEASE_V325.version} · 12 月 27 日`}
        title="本次更新" visitLabel={packageHas('customApps') ? '去应用市场' : '去主动消息设置'}
        onShown={() => trackEvent('弹出版本更新提醒', VERSION)}
        secondary={{ label: '知道了', action: () => { trackEvent('查看更新说明', VERSION); onDone(); } }}
        onDone={() => { trackEvent('跳过本次更新说明', VERSION); onDone(); }}
        onVisit={() => { trackEvent('点立刻体验', VERSION); onVisit(); }}>
        {RELEASE_V325_HIGHLIGHTS.map(({ title, text }) => <section key={title}><h3>{title}</h3><p>{text}</p></section>)}
    </NovemberNotice>;
}
