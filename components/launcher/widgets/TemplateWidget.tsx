/**
 * 用户自带的模板组件（kind 为 `custom:<模板 id>`）：取数、承接点击，模板本身渲染在 TemplateWidgetFrame 的隔离 iframe 里。
 */
import React, { useMemo } from 'react';
import { useOS } from '../../../context/OSContext';
import { LAUNCHER_WIDGET_ALLOWED_APPS } from '../../../constants';
import { AppID } from '../../../types';
import { formatWidgetSize, widgetKindOf } from '../../../utils/launcherWidgetKinds';
import { validateCustomWidget, widgetTemplateNeeds } from '../../../utils/launcherWidgetTemplate';
import { TemplateWidgetFrame } from '../TemplateWidgetFrame';
import { useOpenCharacterChat, useWidgetCharacter, useWidgetTemplateData } from '../widgetData';
import { useLauncherLook, type LauncherWidgetProps } from '../widgetTypes';

const NO_NEEDS: ReadonlySet<string> = new Set();

const TemplateWidget: React.FC<LauncherWidgetProps> = ({ id, size, config, editing, staticPreview }) => {
    const { theme, openApp } = useOS();
    const { contentColor } = useLauncherLook();
    const templateId = (widgetKindOf(id) || '').slice('custom:'.length);
    const stored = Array.isArray(theme.launcherCustomWidgets)
        ? theme.launcherCustomWidgets.find(item => item?.id === templateId)
        : undefined;
    // 模板也会随别人分享的外观预设进来，没经过安装时的校验，所以每次拿到模板都再校验一遍；不合格的不画。
    // 依赖是模板对象本身：主题里别的字段变了、这份模板的引用没变时不重跑
    const widget = useMemo(() => {
        const result = validateCustomWidget(stored);
        return result.ok ? result.widget : null;
    }, [stored]);
    const needs = useMemo(() => (widget ? widgetTemplateNeeds(widget) : NO_NEEDS), [widget]);
    const data = useWidgetTemplateData(config, needs, staticPreview);
    const char = useWidgetCharacter(config);
    const openChat = useOpenCharacterChat();
    if (!widget) {
        // 整理模式下给个占位，用户才看得到这一格、能把它删掉；模板本身去「管理自制模板」里删
        return editing
            ? <div className="launcher-widget-placeholder" style={{ color: contentColor }}>这个模板有问题，无法显示</div>
            : null;
    }

    const open = widget.open && LAUNCHER_WIDGET_ALLOWED_APPS.includes(widget.open) ? widget.open as AppID : undefined;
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
            {/* 静态预览用示例数据走 srcdoc；真实桌面上的数据不进主页面的属性（见 TemplateWidgetFrame 的 live） */}
            <TemplateWidgetFrame widget={widget} data={data} sizeKey={formatWidgetSize(size)} live={!staticPreview} />
        </button>
    );
};

export default TemplateWidget;
