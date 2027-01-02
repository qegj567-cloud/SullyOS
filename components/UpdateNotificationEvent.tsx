import React from 'react';
import { useOS } from '../context/OSContext';
import { AppID } from '../types';
import { requestSettingsFocus } from '../utils/settingsNavigation';
import { appShortcutLaunch } from '../utils/appShortcutLaunch';
import { SULLY_HELP_DESK_ID } from '../utils/sullyIdentity';
import { CHRISTMAS_MOMENT_LAUNCH_KEY, CHRISTMAS_UPDATE_KEY, AMSG_RECENT_UPDATE_KEY, SULLY_SUPPORT_NOTICE_KEY, HELP_STICKERS_UPDATE_KEY, GAME_NIGHT_UPDATE_KEY, PET_UPDATE_KEY, RELEASE_V325_UPDATE_KEY } from '../utils/novemberNotices';
import { NovemberNotice, AmsgRecentUpdatePopup, SullySupportNotice, HelpStickersUpdatePopup } from './os/NovemberUpdatePopups';
import { ReleaseV325Popup } from './os/ReleaseV325Popup';
import { packageHas } from '../utils/iosPackage';
import { GameNightUpdatePopup } from './os/GameNightUpdatePopup';
import { DesktopPetUpdatePopup } from './os/DesktopPetUpdatePopup';
import { trackEvent } from '../utils/analytics';
import { ChristmasMomentPopup } from './os/ChristmasMomentPopup';
import { ChristmasUpdatePopup } from './os/ChristmasUpdatePopup';
import { WinterLetter } from './os/WinterLetter';
import { WidgetFaceUpdatePopup } from './os/WidgetFaceUpdatePopup';
import { XHS_LOCAL_NOTICE_KEY, WIDGET_FACE_UPDATE_KEY, WINTER_LETTER_KEY, WINTER_CHANGELOG } from '../utils/novemberNotices';
import { UpdateDialogExit } from './os/useUpdateDialog';
import { UPDATE_QUEUE_KEYS, isNoticePending, supportsDialog } from '../utils/updateNoticeQueue';

export const FAQ_TARGET_SECTION_KEY = 'sullyos_faq_target_section';
export const CHANGELOG_2026_04 = 'changelog-2026-04';
export const CHANGELOG_2026_05 = 'changelog-2026-05';
export const CHANGELOG_2026_05_10 = 'changelog-2026-05-10';
export const CHANGELOG_2026_05_17 = 'changelog-2026-05-17';
export const CHANGELOG_2026_05_27 = 'changelog-2026-05-27';
export const CHANGELOG_2026_06_05 = 'changelog-2026-06-05';
export const CHANGELOG_2026_06_14 = 'changelog-2026-06-14';
export const CHANGELOG_2026_06_21 = 'changelog-2026-06-21';
export const CHANGELOG_2026_06_26 = 'changelog-2026-06-26';
export const CHANGELOG_2026_07_10 = 'changelog-2026-07-10';
export const CHANGELOG_2026_08_03 = 'changelog-2026-08-03';
export const CHANGELOG_2026_08_10 = 'changelog-2026-08-10';
export const CHANGELOG_2026_08_30 = 'changelog-2026-08-30';

/** 关掉公告之后用户接着要做的事。desktop-edit = 去整理桌面：这次启动别再弹开场页，会盖住正在整理的桌面。 */
export type NoticeNext = 'desktop-edit';

interface UpdatePopupProps {
    /** 这条用户自己关掉了 —— 接着弹队列里的下一条。 */
    onDone: () => void;
    /**
     * 用户点了「立刻体验」这类按钮、已经被带去别的 App 了 —— 整串提醒收起来。
     * 后面那几条不标已读，下次启动照弹，免得刚跳过去就被新弹窗盖住。
     */
    onExit: (next?: NoticeNext) => void;
}

const HelpStickersAnnouncement: React.FC<UpdatePopupProps> = ({ onExit }) => {
    const { openApp } = useOS();
    return <HelpStickersUpdatePopup onDone={onExit} onVisit={() => {
        appShortcutLaunch.request({ appId: AppID.FAQ, entryId: SULLY_HELP_DESK_ID });
        openApp(AppID.FAQ);
        trackEvent('打开 Sully-11', { 入口: '更新提醒' });
        onExit();
    }} />;
};

const AmsgRecentUpdateAnnouncement: React.FC<UpdatePopupProps> = ({ onDone, onExit }) => {
    const { openApp } = useOS();
    return <AmsgRecentUpdatePopup onDone={onDone} onVisit={() => {
        requestSettingsFocus('amsg2'); openApp(AppID.Settings); onExit();
    }} />;
};

const DesktopPetAnnouncement: React.FC<UpdatePopupProps> = ({ onExit }) => {
    const { openApp } = useOS();
    return <DesktopPetUpdatePopup onDone={onExit} onVisit={() => {
        appShortcutLaunch.request({ appId: AppID.DesktopPet, entryId: 'stage' });
        openApp(AppID.DesktopPet);
        onExit();
    }} />;
};

const ChristmasMomentAnnouncement: React.FC<UpdatePopupProps> = ({ onExit }) => {
    const { openApp } = useOS();
    const visit = React.useCallback(() => {
        onExit();
        appShortcutLaunch.request({ appId: AppID.SpecialMoments, entryId: 'christmas' });
        openApp(AppID.SpecialMoments);
    }, [onExit, openApp]);
    return <ChristmasMomentPopup onDone={onExit} onVisit={visit} />;
};

const ChristmasAnnouncement: React.FC<UpdatePopupProps> = ({ onExit }) => {
    const { openApp } = useOS();
    const visit = React.useCallback(() => {
        // Never wait for the destination (or its optional assets) to dismiss.
        onExit();
        appShortcutLaunch.request({ appId: AppID.VRWorld, entryId: 'sar' });
        openApp(AppID.VRWorld);
    }, [onExit, openApp]);
    return <ChristmasUpdatePopup onDone={onExit} onVisit={visit} />;
};

const XhsLocalAnnouncement: React.FC<UpdatePopupProps> = ({ onDone, onExit }) => {
    const { openApp } = useOS();
    const version = { 版本: 'changelog-2027-01-02-xhs-local' };
    return <NovemberNotice noticeKey={XHS_LOCAL_NOTICE_KEY} eyebrow="小红书 · 接入调整预告"
        title="1 月 9 日将移除旧版本地入口" visitLabel="去小红书设置"
        onShown={() => trackEvent('弹出版本更新提醒', version)}
        secondary={{ label: '知道了', action: () => { trackEvent('查看更新说明', version); onDone(); } }}
        onDone={() => { trackEvent('跳过本次更新说明', version); onDone(); }}
        onVisit={() => {
            trackEvent('点立刻体验', version);
            requestSettingsFocus('xhs');
            openApp(AppID.Settings);
            onExit();
        }}>
        <p>你正在使用「旧版本地接入 · MCP / Skills」。上游更新频繁，我们难以持续适配和测试，计划于 1 月 9 日移除这个入口。</p>
        <p>要继续使用内置的小红书功能，请提前开启「小红书 Lite」，填写 Cookie，测试连接并保存配置。我们不会自动切换。</p>
        <p>你也可以自行部署兼容的 MCP 服务器，在「设置 → 扩展连接 → MCP」中接入。</p>
    </NovemberNotice>;
};

const WidgetFaceAnnouncement: React.FC<UpdatePopupProps> = ({ onDone, onExit }) => (
    // 公告弹出时桌面还没挂上，关掉后桌面挂载时取走这条请求，直接进整理模式
    <WidgetFaceUpdatePopup onDone={onDone} onVisit={() => {
        appShortcutLaunch.request({ appId: AppID.Launcher, entryId: 'edit' });
        onExit('desktop-edit');
    }} />
);

const ReleaseV325Announcement: React.FC<UpdatePopupProps> = ({ onDone, onExit }) => {
    const { openApp } = useOS();
    return <ReleaseV325Popup onDone={onDone} onVisit={() => {
        if (packageHas('customApps')) openApp(AppID.AppMarket);
        else { requestSettingsFocus('amsg2'); openApp(AppID.Settings); }
        onExit();
    }} />;
};

const WinterAnnouncement: React.FC<UpdatePopupProps> = ({ onExit }) => {
    const { openApp } = useOS();
    return <WinterLetter onDone={onExit} onRead={() => {
        onExit();
        try { sessionStorage.setItem(FAQ_TARGET_SECTION_KEY, WINTER_CHANGELOG); } catch { /* 使用帮助仍可手动打开日志。 */ }
        openApp(AppID.FAQ);
    }} onVisit={() => {
        onExit();
        appShortcutLaunch.request({ appId: AppID.Date, entryId: 'story' });
        openApp(AppID.Date);
    }} />;
};

const GameNightAnnouncement: React.FC<UpdatePopupProps> = ({ onDone, onExit }) => {
    const { openApp } = useOS();
    return <GameNightUpdatePopup onDone={onDone} onVisit={() => { openApp(AppID.GroupChat); onExit(); }} />;
};

const SullySupportAnnouncement: React.FC<UpdatePopupProps> = ({ onExit }) => {
    const { openApp } = useOS();
    return <SullySupportNotice onDone={onExit} onDonate={() => {
        requestSettingsFocus('support', 'payment'); openApp(AppID.Settings); onExit();
    }} onVisit={() => {
        requestSettingsFocus('support', 'report'); openApp(AppID.Settings); onExit();
    }} />;
};

// 顺序和哪些公告参与由 utils/updateNoticeQueue.ts 决定，这里只管每条怎么画。
const RENDERERS: Record<string, React.FC<UpdatePopupProps>> = {
    [CHRISTMAS_MOMENT_LAUNCH_KEY]: ChristmasMomentAnnouncement,
    [CHRISTMAS_UPDATE_KEY]: ChristmasAnnouncement,
    [XHS_LOCAL_NOTICE_KEY]: XhsLocalAnnouncement,
    [WIDGET_FACE_UPDATE_KEY]: WidgetFaceAnnouncement,
    [RELEASE_V325_UPDATE_KEY]: ReleaseV325Announcement,
    [WINTER_LETTER_KEY]: WinterAnnouncement,
    [SULLY_SUPPORT_NOTICE_KEY]: SullySupportAnnouncement,
    [PET_UPDATE_KEY]: DesktopPetAnnouncement,
    [GAME_NIGHT_UPDATE_KEY]: GameNightAnnouncement,
    [HELP_STICKERS_UPDATE_KEY]: HelpStickersAnnouncement,
    [AMSG_RECENT_UPDATE_KEY]: AmsgRecentUpdateAnnouncement,
};
const UPDATE_QUEUE = UPDATE_QUEUE_KEYS.map(key => {
    const Popup = RENDERERS[key];
    return { key, render: (props: UpdatePopupProps) => <Popup {...props} /> };
});

const isPending = (entry: (typeof UPDATE_QUEUE)[number]) => isNoticePending(entry.key);

// 仅本机的中断留痕，沿用 isTaskTraceKey 的备份排除规则。只记录公告键，不代替用户确认已读。
export const UPDATE_POPUP_PROGRESS = 'sullyos_notice_update_popup_progress_v1';

function clearPopupProgress(key: string) {
    try {
        if (localStorage.getItem(UPDATE_POPUP_PROGRESS) === key) localStorage.removeItem(UPDATE_POPUP_PROGRESS);
    } catch { /* Storage may become unavailable. */ }
}

interface UpdateNotificationControllerProps {
    onClose: (next?: NoticeNext) => void;
}

// The launcher defers mounting behind this notice. A broken notice must not
// unmount the whole phone or leave a wallpaper with no way back.
class UpdatePopupBoundary extends React.Component<React.PropsWithChildren<UpdateNotificationControllerProps>> {
    state = { failed: false };
    static getDerivedStateFromError() { return { failed: true }; }
    componentDidCatch() { this.props.onClose(); }
    render() { return this.state.failed ? null : this.props.children; }
}

export const UpdateNotificationController: React.FC<UpdateNotificationControllerProps> = ({ onClose }) => {
    // 进场时把没看过的挑出来定住。每次渲染重算的话，当前这条一被标记已读就会自己从队列里
    // 消失、直接跳到下一条，用户还没来得及点——推进队列的只能是下面 onDone 那一下。
    const [pending, setPending] = React.useState(() => {
        const queue = UPDATE_QUEUE.filter(isPending);
        // 旧内核没有原生模态框时，让启动继续，避免页面停在不可见的公告后面。
        if (!supportsDialog()) return [];
        try {
            // 上一次在同一条公告上退出或崩溃，本轮整队让路，下一次启动再试。
            if (queue[0]?.key === localStorage.getItem(UPDATE_POPUP_PROGRESS)) return [];
        } catch { return []; }
        return queue;
    });
    const current = pending[0];
    const exited = React.useRef(false);
    const exit = React.useCallback((next?: NoticeNext) => {
        if (exited.current) return;
        exited.current = true;
        if (current) clearPopupProgress(current.key);
        onClose(next);
    }, [current, onClose]);

    React.useLayoutEffect(() => {
        // 在子组件的 showModal 和首帧绘制前写入。正常换页、关闭或卸载时清除。
        // StrictMode may replay this effect after showModal already failed.
        if (exited.current) return;
        try {
            if (!current) {
                localStorage.removeItem(UPDATE_POPUP_PROGRESS);
                return;
            }
            localStorage.setItem(UPDATE_POPUP_PROGRESS, current.key);
        } catch { return; }
        return () => clearPopupProgress(current.key);
    }, [current]);

    React.useEffect(() => {
        if (!current) exit();
    }, [current, exit]);

    if (!current) return null;

    return (
        <UpdatePopupBoundary key={current.key} onClose={exit}>
            <UpdateDialogExit.Provider value={exit}>
                {current.render({
                    onDone: () => setPending((rest) => rest.slice(1).filter(isPending)),
                    onExit: exit,
                })}
            </UpdateDialogExit.Provider>
        </UpdatePopupBoundary>
    );
};
