import React from 'react';
import { INSTALLED_APPS } from '../../constants';
import { useOS } from '../../context/OSContext';
import { markAmsgStateDirtyForAll } from '../../utils/amsgStateSync';
import { setBuiltinAppEnabled } from '../../utils/builtinAppToggle';
import { DISABLEABLE_APP_IDS, useDisabledApps } from '../../utils/disabledApps';
import { GalleryAppIcon } from '../launcher/gallery/GalleryAppIcon';
import Switch from '../os/Switch';

/** 应用管理里的内置应用开关。只列能停用的，其余为什么不列见 docs/builtin-app-toggle.md。 */
export default function BuiltinAppList() {
    const { addToast, characters, userProfile, groups, realtimeConfig } = useOS();
    const disabled = useDisabledApps();
    const toggle = (id: string, enabled: boolean) => {
        // 彼方的设定和可锁的应用名都烤在云端快照里，切换后重传
        void setBuiltinAppEnabled(id, enabled).then(() => markAmsgStateDirtyForAll({ characters, userProfile, groups, realtimeConfig })).catch(error => {
            console.error(`[builtinApps] ${enabled ? '启用' : '停用'}内置应用失败：${id}`, error);
            addToast('设置保存失败，请重试', 'error');
        });
    };
    return (
        <div className="flex-1 min-h-0 overflow-y-auto p-4">
            <p className="mb-3 px-1 text-xs leading-relaxed text-slate-500">停用后隐藏入口并停止后台活动，内容与设置保留。</p>
            <div className="divide-y divide-slate-100 rounded-2xl border border-slate-100 bg-white">
                {INSTALLED_APPS.filter(app => DISABLEABLE_APP_IDS.has(app.id)).map(app => (
                    <div key={app.id} className="flex items-center gap-3 px-4 py-3">
                        <span className={disabled.has(app.id) ? 'opacity-40' : ''}><GalleryAppIcon app={app.id} size={40} /></span>
                        <span className="min-w-0 flex-1 truncate text-sm font-semibold text-slate-800">{app.name}</span>
                        <Switch aria-label={`启用${app.name}`} checked={!disabled.has(app.id)} onChange={next => toggle(app.id, next)} />
                    </div>
                ))}
            </div>
        </div>
    );
}
