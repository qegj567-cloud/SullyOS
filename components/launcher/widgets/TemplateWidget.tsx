/**
 * 用户自带的模板组件（kind 为 `custom:<模板 id>`）：取数、承接点击，模板本身渲染在 TemplateWidgetFrame 的隔离 iframe 里。
 */
import React, { useMemo } from 'react';
import { useOS } from '../../../context/OSContext';
import { INSTALLED_APPS } from '../../../constants';
import { AppID } from '../../../types';
import { formatWidgetSize, widgetKindOf } from '../../../utils/launcherWidgetKinds';
import { validateCustomWidget, widgetTemplateNeeds } from '../../../utils/launcherWidgetTemplate';
import { TemplateWidgetFrame } from '../TemplateWidgetFrame';
import { useOpenCharacterChat, useWidgetCharacter, useWidgetTemplateData } from '../widgetData';
import type { LauncherWidgetProps } from '../widgetTypes';

const NO_NEEDS: ReadonlySet<string> = new Set();

const TemplateWidget: React.FC<LauncherWidgetProps> = ({ id, size, config, editing, staticPreview }) => {
    const { theme, openApp } = useOS();
    const templateId = (widgetKindOf(id) || '').slice('custom:'.length);
    const stored = Array.isArray(theme.launcherCustomWidgets)
        ? theme.launcherCustomWidgets.find(item => item?.id === templateId)
        : undefined;
    // 模板也会随别人分享的外观预设进来，没经过安装时的校验，所以每次渲染前都再校验一遍；不合格的不画
    const widget = useMemo(() => {
        const result = validateCustomWidget(stored);
        return result.ok ? result.widget : null;
    }, [stored]);
    const needs = useMemo(() => (widget ? widgetTemplateNeeds(widget) : NO_NEEDS), [widget]);
    const data = useWidgetTemplateData(config, needs, staticPreview);
    const char = useWidgetCharacter(config);
    const openChat = useOpenCharacterChat();
    if (!widget) return null;

    const open = widget.open && INSTALLED_APPS.some(app => app.id === widget.open) ? widget.open as AppID : undefined;
    const handleClick = () => {
        if (editing || !open) return;
        if (open === AppID.Chat && char) openChat(char.id);
        else openApp(open);
    };
    return (
        <button
            type="button"
            aria-label={widget.name}
            onClick={handleClick}
            className="sully-widget-template block w-full h-full p-0 border-0 bg-transparent overflow-hidden rounded-[1.5rem]"
        >
            <TemplateWidgetFrame widget={widget} data={data} sizeKey={formatWidgetSize(size)} />
        </button>
    );
};

export default TemplateWidget;
