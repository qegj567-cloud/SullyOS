import React, { useEffect, useState } from 'react';
import { isDevDebugAvailable, subscribeDevDebugAvailability, unlockDevDebug } from '../../utils/devDebug';
import { trackEvent } from '../../utils/analytics';

/**
 * 设置「关于」里的调试工具入口，只在 iOS 安装包里出现。
 * iOS 包不用连点版本号这种隐藏手势（审核指南 2.3.1(a) 不允许隐藏、未写明的功能），
 * 改成看得见的一行；打开后和连点解锁一样只在这次运行有效。见 docs/ios-package.md「调试工具」。
 */
const DevDebugAboutRow: React.FC = () => {
    const [available, setAvailable] = useState<boolean>(() => isDevDebugAvailable());
    useEffect(() => subscribeDevDebugAvailability(setAvailable), []);

    const open = () => {
        if (available) return;
        unlockDevDebug();
        trackEvent('从关于打开调试工具');
    };

    return (
        <button type="button" onClick={open} disabled={available} className="flex w-full items-center justify-between border-t border-slate-100 py-3 text-left text-sm text-slate-700 active:opacity-60 disabled:active:opacity-100">
            <span>
                调试工具
                <span className="mt-0.5 block text-xs text-slate-400">排查问题用的诊断面板，重启 App 后自动收起</span>
            </span>
            <span className="text-xs text-slate-400">{available ? '已打开' : '打开'}</span>
        </button>
    );
};

export default DevDebugAboutRow;
