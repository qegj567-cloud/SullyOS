import React from 'react';
import { NovemberNotice } from './NovemberUpdatePopups';
import { trackEvent } from '../../utils/analytics';
import { packageHas } from '../../utils/iosPackage';
import { RELEASE_V324_UPDATE_KEY } from '../../utils/novemberNotices';
import { RELEASE_V324, RELEASE_V324_HIGHLIGHTS } from '../../utils/releaseV324';

const VERSION = { 版本: RELEASE_V324.id };

export function ReleaseV324Popup({ onDone, onVisit }: { onDone: () => void; onVisit: () => void }) {
    return <NovemberNotice noticeKey={RELEASE_V324_UPDATE_KEY} eyebrow={`${RELEASE_V324.version} · 12 月 24 日`}
        title="本次更新" visitLabel={packageHas('customApps') ? '去应用市场' : '去主动消息设置'}
        onShown={() => trackEvent('弹出版本更新提醒', VERSION)}
        secondary={{ label: '知道了', action: () => { trackEvent('查看更新说明', VERSION); onDone(); } }}
        onDone={() => { trackEvent('跳过本次更新说明', VERSION); onDone(); }}
        onVisit={() => { trackEvent('点立刻体验', VERSION); onVisit(); }}>
        {RELEASE_V324_HIGHLIGHTS.map(({ title, text }) => <section key={title}><h3>{title}</h3><p>{text}</p></section>)}
    </NovemberNotice>;
}
