import React from 'react';
import { useOS } from '../../context/OSContext';
import { AppID } from '../../types';

/**
 * 从别处（聊天里的跳转、公告、旧的快捷入口）打开已停用的内置应用时显示（docs/builtin-app-toggle.md）。
 * 显式浅底深字，理由同 AppLockScreen。
 */
export default function AppDisabledScreen() {
    const { openApp, closeApp } = useOS();
    return (
        <div className="flex h-full flex-col items-center justify-center gap-3 bg-[#f1f5f9] px-8 text-center text-slate-800">
            <div className="text-sm font-semibold text-slate-700">此应用已停用</div>
            <button onClick={() => openApp(AppID.AppManager)} className="mt-2 rounded-full bg-primary-fill px-4 py-2 text-xs font-bold text-on-primary active:scale-95">前往应用管理</button>
            <button onClick={closeApp} className="px-4 py-2 text-xs text-slate-500">返回桌面</button>
        </div>
    );
}
