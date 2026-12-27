import React, { useId, useRef, useState } from 'react';
import { useLocalBackHandler } from '../../hooks/useLocalBackHandler';
import { trackEvent } from '../../utils/analytics';
import { useUpdateDialog } from './useUpdateDialog';
import './ChristmasUpdatePopup.css';

import { CHRISTMAS_UPDATE_KEY } from '../../utils/novemberNotices';
import { IS_IOS_PACKAGE } from '../../utils/iosPackage';

const version = { 版本: 'changelog-2026-12-21-christmas' };

// Only the selected page is mounted. No live players, scene downloads or lookups
// into the user's wardrobe, photo album or backup history on the launch path.
const pages = [
    {
        label: '彼方日程',
        entries: [
            ['12.21', '圣诞特快开始筹备', '在「彼方 → SAR」开启常驻 NPC，找凯恩和艾文聊聊他们的圣诞计划。'],
            ['12.24', '平安夜的故事', '中午 12 点，两人各有一段新故事。错过前面的也能接着看。'],
            ['12.25', '收下礼物，拍张合照', '当天领齐车票和小恐龙「铃铛」，就能邀请自己的角色合影。活动结束后，合照留在图鉴里。'],
        ],
    },
    {
        label: '节日上新',
        entries: [
            ['01', '彼方下雪了', 'SAR 换上雪景，备好 5 套节日装扮。图鉴新增 6 种常驻鱼、9 种冬季鱼，钓上来的鱼还戴着圣诞帽。'],
            ['02', '小小窝 · 雪夜星铃', '在「我的家」小地图点「圣诞小屋」，按需下载 10 件家具和 6 套新衣。还有 3 个圣诞动作等你试。'],
            ['03', '桌宠的圣诞衣柜', '造型室「衣服 → 整套 → 节日」新增 4 套圣诞装，40 件单品可拆搭、染色。'],
        ],
    },
    {
        label: '更多更新',
        entries: [
            ['01', '换衣服，留住旧造型', '换衣保存会保留旧发型和五官。原来的单件和整套穿搭都能从「导入」选回。'],
            ['02', '桌宠陪你，也能回元气', `桌面陪伴和投喂都能恢复元气。后发浅色层可以关了${IS_IOS_PACKAGE ? '' : '，安卓悬浮时的前发描边也修好了'}。`],
            ['03', '存档与日常修复', '优化存储和备份恢复，减少钓鱼、布告板报错。修复彼方漫游卡住、小屋错位和笔友会旧书稿无法编辑的问题。'],
        ],
    },
] as const;

type Props = { onDone: () => void; onVisit: () => void; preview?: boolean };

export const ChristmasUpdatePopup = React.memo(function ChristmasUpdatePopup({ onDone, onVisit, preview = false }: Props) {
    const [page, setPage] = useState(0);
    const title = useId();
    const finished = useRef(false);
    const dialog = useUpdateDialog(onDone, () => {
        if (!preview) trackEvent('弹出版本更新提醒', version);
    });
    const finish = (action: 'close' | 'read' | 'visit') => {
        if (finished.current) return;
        finished.current = true;
        if (!preview) {
            try { localStorage.setItem(CHRISTMAS_UPDATE_KEY, '1'); } catch { /* Still dismiss. */ }
            try {
                if (action === 'visit') trackEvent('点立刻体验', version);
                else if (action === 'read') trackEvent('查看更新说明', version);
                else trackEvent('跳过本次更新说明', version);
            } catch { /* A tracker failure cannot block the launcher. */ }
        }
        if (action === 'visit') onVisit();
        else onDone();
    };
    useLocalBackHandler(() => { finish('close'); return true; }, 100);
    const current = pages[page];
    return <dialog ref={dialog} className="xmas-express" aria-labelledby={title}
        onCancel={event => { event.preventDefault(); finish('close'); }}>
        <div className="xmas-ticket">
            <header>
                <div className="xmas-imprint" lang="en">SULLYOS · HOLIDAY EXPRESS</div>
                <h2 id={title}>圣诞预热季</h2>
                <div className="xmas-date">12.20 — 12.25</div>
                <button type="button" className="xmas-close" aria-label="关闭圣诞预热季公告" onClick={() => finish('close')}>
                    <svg viewBox="0 0 20 20" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true"><path d="M4 4l12 12M4 16L16 4" /></svg>
                </button>
            </header>
            <div className="xmas-pages" role="group" aria-label="更新分类">
                {pages.map(({ label }, i) => <button type="button" key={label} aria-pressed={i === page} onClick={() => setPage(i)}>{label}</button>)}
            </div>
            <section key={page} className="xmas-entries" aria-label={current.label} tabIndex={0}>
                {current.entries.map(([number, heading, detail]) => <article key={number}>
                    <span>{number}</span>
                    <div><h3>{heading}</h3><p>{detail}</p></div>
                </article>)}
            </section>
            <footer>
                <button type="button" onClick={() => finish('read')}>知道了</button>
                <button type="button" className="xmas-visit" onClick={() => finish('visit')}>去彼方 · SAR
                    <svg viewBox="0 0 20 20" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 10h14m-6-6 6 6-6 6" /></svg>
                </button>
            </footer>
        </div>
    </dialog>;
});
