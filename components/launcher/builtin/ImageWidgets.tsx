import React, { useMemo } from 'react';
import { useOS } from '../../../context/OSContext';
import TokenImg from '../../os/TokenImg';
import type { LauncherWidgetComponent } from '../widgetTypes';

/**
 * 装饰图组件：launcherWidgets 的 tl / tr / wide 槽位各一个，图铺满卡面。
 * 只在对应槽位有图时可用（availableLauncherWidgets），所以这里不管没图的情况。
 * OSContext 每分钟、每条新消息都会变，图本身只在槽位里的图换了时重画。
 */
export const decorImageWidget = (slot: 'tl' | 'tr' | 'wide'): LauncherWidgetComponent => {
    const DecorImageWidget = () => {
        const { theme } = useOS();
        const image = theme.launcherWidgets?.[slot];
        return useMemo(() => (
            <div className="w-full h-full rounded-2xl overflow-hidden shadow-md border border-white/20 animate-fade-in">
                <TokenImg value={image} className="w-full h-full object-cover" alt="" loading="lazy" />
            </div>
        ), [image]);
    };
    return DecorImageWidget;
};
