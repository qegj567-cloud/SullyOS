// 角色发起自定义 App 快捷方式的卡片，私聊和群聊共用。设计见 docs/custom-apps.md「供角色使用」。
// App 的名字、快捷方式名和参数都来自作者或角色，只当纯文字放进节点。
import React, { useState } from 'react';
import { useOptionalOS } from '../../context/OSContext';
import { trackCustomAppShortcutOpened } from '../../utils/customAppAnalytics';
import { useInstalledCustomApps } from '../../utils/customApps/installed';
import { customAppShortcutCardView, customAppShortcutLaunch, type CustomAppChat } from '../../utils/customApps/shortcuts';
import CustomAppIcon from '../customApps/CustomAppIcon';

interface AppShortcutCardProps {
    /** 消息上的 metadata.appShortcut，按不可信的形状读。 */
    data: unknown;
    /** 这条消息的编号：让使用统计不重复数同一张卡片，也给没记下编号的旧卡片当编号。 */
    messageId: number;
    scene: CustomAppChat['scene'];
    /** 发言者的标识。没挑给这个 App 的角色和群友不会传给 App，由 customAppShortcutLaunch 判断。 */
    initiatorId: string | null;
    /** 发言者显示在聊天里的名字，群友按它交给 App。 */
    initiatorName: string;
    selectionMode?: boolean;
}

// shortcut: 按字数判断要不要能展开，不量实际行数；白框会把卡片收窄，取窄卡片上三行也放得下的字数，略长的可能点了没有变化。
const EXPANDABLE_LENGTH = 20;

/** 参数的值默认最多三行，长的点一下展开、再点收起。 */
const ArgValue: React.FC<{ value: string; disabled: boolean }> = ({ value, disabled }) => {
    const [expanded, setExpanded] = useState(false);
    const text = <span className={`${expanded ? 'block' : 'line-clamp-3'} whitespace-pre-wrap [overflow-wrap:anywhere] sully-chat-card-value`}>{value}</span>;
    if (value.length <= EXPANDABLE_LENGTH && !value.includes('\n')) return <span className="min-w-0 flex-1">{text}</span>;
    return (
        <button type="button" aria-expanded={expanded} disabled={disabled} className="min-w-0 flex-1 text-left" onClick={(event) => { event.stopPropagation(); setExpanded(!expanded); }}>
            {text}
        </button>
    );
};

const AppShortcutCard: React.FC<AppShortcutCardProps> = ({ data, messageId, scene, initiatorId, initiatorName, selectionMode = false }) => {
    // 装扮预览在没有 OSContext 的静态渲染里画卡片
    const os = useOptionalOS();
    const { apps, loaded } = useInstalledCustomApps();
    const view = customAppShortcutCardView(data, apps);
    if (!view) return null;
    // 列表还没读完时先按能打开的样子画，读完再定，免得每次进聊天都闪一下灰色
    const unavailable = loaded && !view.canOpen;
    return (
        <div className="sully-chat-card-face w-64 rounded-2xl overflow-hidden border border-slate-200/80 bg-white text-slate-800 shadow-sm">
            {/* 内边距放在卡面里面一层，成套白框按 px- 调整卡片留白 */}
            <div className="px-3.5 py-3.5 sully-chat-card-body">
                <div className="flex items-center gap-2.5 sully-chat-card-header">
                    <CustomAppIcon name={view.appName} icon={view.icon} className="h-9 w-9 rounded-[10px] text-sm sully-chat-card-icon" />
                    <div className="min-w-0 flex-1">
                        <div className="truncate text-[13px] font-semibold sully-chat-card-title">{view.shortcutLabel}</div>
                        <div className="mt-0.5 flex items-center gap-1.5">
                            <span className="min-w-0 truncate text-[11px] text-slate-500 sully-chat-card-subtitle">{view.appName}</span>
                            {view.unreviewed && <span className="shrink-0 rounded-full bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-700 sully-chat-card-badge">未经审核</span>}
                        </div>
                    </div>
                </div>
                {view.args.length > 0 && (
                    <div className="mt-2.5 space-y-1 text-[12px] leading-relaxed">
                        {view.args.map(({ name, label, value }) => (
                            <div key={name} className="flex gap-2 sully-chat-card-item">
                                <span className="max-w-[40%] shrink-0 truncate text-slate-500 sully-chat-card-label">{label}</span>
                                <ArgValue value={value} disabled={selectionMode} />
                            </div>
                        ))}
                    </div>
                )}
                {/* 白框会清掉按钮的底色、淡化边框颜色，但不改描边和透明度：靠这两样看出是按钮、能不能点。描边跟文字同色，默认卡面上白字按钮的描边看不见 */}
                <button
                    type="button"
                    disabled={!view.canOpen || selectionMode}
                    className={`mt-3 block w-full truncate rounded-xl px-3 py-2 text-[12px] font-semibold ring-1 ring-current ${unavailable ? 'opacity-50 bg-slate-100 text-slate-500' : 'bg-primary-fill text-on-primary active:bg-primary-fill-focus'} sully-chat-card-action`}
                    onClick={(event) => {
                        event.stopPropagation();
                        // 角色给本名：群聊里显示的可能是用户写的备注，那是给自己看的，不能交给 App
                        const name = os?.characters.find((character) => character.id === initiatorId)?.name ?? initiatorName;
                        const launch = customAppShortcutLaunch(data, apps, scene, { id: initiatorId, name }, messageId);
                        if (!launch) return;
                        os?.openCustomApp(view.appId, launch);
                        trackCustomAppShortcutOpened(messageId, scene, view.unreviewed ? 'file' : 'reviewed');
                    }}
                >
                    打开{view.appName}
                </button>
            </div>
        </div>
    );
};

export default AppShortcutCard;
