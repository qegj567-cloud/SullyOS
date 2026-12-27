import React from 'react';
import { useOS } from '../../context/OSContext';
import { systemCssText } from '../../utils/systemStyleState';
import OptionalOverlayBoundary from './OptionalOverlayBoundary';

const SystemStyleLayer = React.lazy(() => import('./SystemStyleLayer'));

/** 系统样式的常驻挂点，主界面和锁屏各挂一处。没写系统样式的用户什么都不加载、不注入。见 docs/system-style.md。 */
export default function SystemStyleSlot() {
    const { theme } = useOS();
    return systemCssText(theme.systemCustomCss).trim() ? <OptionalOverlayBoundary><SystemStyleLayer /></OptionalOverlayBoundary> : null;
}
