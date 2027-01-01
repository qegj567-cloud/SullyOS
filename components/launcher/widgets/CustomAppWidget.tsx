/**
 * 自定义 App 自带的组件（kind 为 `capp:<App 标识>:<组件 id>`），设计见 docs/custom-apps.md「桌面组件」。
 * 模板就是一份模板组件，只经 TemplateWidgetFrame 的隔离 iframe 显示，不开脚本、不联网；App 给的字只当文字填进去（utils/customApps/widgets.ts）。
 * 组件下面由宿主写一行 App 的名字当来源标记（SourceCaption），画在 iframe 外面，模板碰不到。点组件或名字打开这个 App，
 * 启动参数是 { source: 'widget', widgetId }。App 停用了或在这台设备上打不开时原位画占位：卡片上一行字，下面照常是名字，
 * 不挂模板、不读数据、不能点（customAppWidgetState）。
 */
import React, { useEffect, useMemo, useState } from 'react';
import { useOS } from '../../../context/OSContext';
import { DB } from '../../../utils/db';
import { formatWidgetSize, widgetKindOf } from '../../../utils/launcherWidgetKinds';
import { CUSTOM_APP_WIDGET_PLACEHOLDER_TEXT, customAppWidgetState, useInstalledCustomApps } from '../../../utils/customApps/installed';
import {
    checkCustomAppWidgets,
    customAppWidgetDataKey,
    customAppWidgetText,
    fillCustomAppWidget,
    parseCustomAppWidgetKind,
} from '../../../utils/customApps/widgets';
import { AppIconLabel, iconAppearance } from '../../os/AppIcon';
import { APP_ICON_LABEL_GAP_REM } from '../../../utils/appIconMetrics';
import { useReducedBlur } from '../../../utils/blurPolicy';
import { TemplateWidgetFrame } from '../TemplateWidgetFrame';
import { WidgetCard } from '../WidgetCard';
import { useLauncherLook, type LauncherWidgetProps } from '../widgetTypes';

const NO_TEMPLATE_DATA: Readonly<Record<string, string>> = Object.freeze({});

/**
 * App 用 sully.widget.set 存下的值（还没读完是 undefined，没存过是 null）。App 没有后台，只在它运行时会变；
 * 桌面每次从 App 回来都会重新挂载，所以挂载时读一次、窗口回到前台时再读一次。
 */
function useCustomAppWidgetData(appId: string | undefined, widgetId: string | undefined, enabled: boolean): unknown {
    const { isDataLoaded } = useOS();
    const key = appId && widgetId ? `${appId}\n${widgetId}` : '';
    const [loaded, setLoaded] = useState<{ key: string; value: unknown }>();
    useEffect(() => {
        if (!enabled || !key || !isDataLoaded) return;
        let cancelled = false;
        const refresh = async () => {
            try {
                const record = await DB.getCustomAppData(appId!, customAppWidgetDataKey(widgetId!));
                if (!cancelled) setLoaded({ key, value: record ? JSON.parse(record.value) : null });
            } catch (error) { console.warn('[customApps] 读取组件数据失败', error); }
        };
        void refresh();
        window.addEventListener('focus', refresh);
        return () => { cancelled = true; window.removeEventListener('focus', refresh); };
    }, [key, enabled, isDataLoaded]); // eslint-disable-line react-hooks/exhaustive-deps
    return loaded?.key === key ? loaded.value : undefined;
}

/**
 * 来源标记：组件下面由宿主写一行 App 的名字，和桌面图标下面的名字用同一个组件（AppIconLabel）、同一套外观，
 * 离组件本体的距离也和图标到名字的一样，所以和同一行图标的名字在一条线上。组件本体的高度在 apps/Launcher.tsx 的 App 组件样式里
 * 让出了这一行。名字画在 iframe 外面，模板碰不到；宽度比本体多出 1.5rem，一格宽的也和图标的名字差不多宽。
 * onClick 给了就和图标的名字一样，点了打开 App；占位时不给，点了没有反应。
 */
function SourceCaption({ name, onClick }: { name: string; onClick?: () => void }) {
    const { theme } = useOS();
    const look = useLauncherLook();
    const reducedBlur = useReducedBlur();
    const appearance = useMemo(() => iconAppearance(theme, reducedBlur), [theme.skin, theme.wallpaper, theme.contentColor, reducedBlur]); // eslint-disable-line react-hooks/exhaustive-deps
    // 特殊皮肤的组件页没有图标，名字跟那一页组件的字色走
    const color = look.board ? look.contentColor : appearance.contentColor;
    const style: React.CSSProperties = { top: `calc(100% + ${APP_ICON_LABEL_GAP_REM}rem)`, width: 'calc(100% + 1.5rem)' };
    const label = <AppIconLabel name={name} appearance={appearance} contentColor={color} className="block" />;
    return onClick
        ? <button type="button" tabIndex={-1} aria-hidden="true" onClick={onClick} className="absolute left-1/2 -translate-x-1/2 flex justify-center p-0 border-0 bg-transparent" style={style}>{label}</button>
        : <span aria-hidden="true" className="pointer-events-none absolute left-1/2 -translate-x-1/2 flex justify-center" style={style}>{label}</span>;
}

const CustomAppWidget: React.FC<LauncherWidgetProps> = ({ id, size, editing, staticPreview }) => {
    const { openCustomApp } = useOS();
    const { contentColor } = useLauncherLook();
    const target = useMemo(() => parseCustomAppWidgetKind(widgetKindOf(id) || ''), [id]);
    // 美化分享的静态预览不画本机装的 App；它们的组件也就不会出现在那里
    const { apps } = useInstalledCustomApps(!staticPreview);
    const found = target ? apps.find(item => item.id === target.appId) : undefined;
    // 组件自己再核对一次 App 现在的状态，不靠外层的种类表：停用、打不开的只画占位，不碰模板和数据
    const state = target ? customAppWidgetState(found, target.widgetId) : 'none';
    const app = state === 'content' ? found : undefined;
    const registered = target ? app?.widgets.find(item => item.id === target.widgetId) : undefined;
    // 包更新、恢复备份都会换掉模板，每次拿到新的都再校验一遍，不合格的不画
    const widget = useMemo(() => {
        if (!registered) return null;
        const result = checkCustomAppWidgets([registered]);
        return result.ok ? result.widgets[0] : null;
    }, [registered]);
    const saved = useCustomAppWidgetData(app?.id, widget?.id, !staticPreview);
    const filled = useMemo(
        () => (widget && saved !== undefined ? fillCustomAppWidget(widget, customAppWidgetText(widget, saved)) : null),
        [widget, saved],
    );
    if ((state === 'disabled' || state === 'unavailable') && found) {
        const text = CUSTOM_APP_WIDGET_PLACEHOLDER_TEXT[state];
        // 位置和尺寸照旧；点了没有反应，整理模式里照常能拖、能删（由桌面处理）
        return (
            <>
                <WidgetCard kind={widgetKindOf(id) || ''} size={size} editing={editing}>
                    <span className="absolute inset-0 flex items-center justify-center px-2">
                        <span className="min-w-0 text-center text-[11px] font-medium leading-tight opacity-70 line-clamp-2">{text}</span>
                    </span>
                </WidgetCard>
                <SourceCaption name={found.name} />
            </>
        );
    }
    if (!app || !widget) {
        return editing
            ? <div className="launcher-widget-placeholder" style={{ color: contentColor }}>此组件存在问题，无法显示</div>
            : null;
    }

    const handleClick = () => {
        if (!editing) openCustomApp(app.id, { source: 'widget', widgetId: widget.id });
    };
    return (
        <>
            <button
                type="button"
                aria-label={`${widget.name}（${app.name}）`}
                onClick={handleClick}
                className="sully-widget-template relative block w-full h-full p-0 border-0 bg-transparent overflow-hidden rounded-[1.5rem]"
            >
                {/* App 的数据可能是从聊天、记忆里读来的，按真实数据处理：经 blob 地址加载，不进主页面的属性 */}
                {filled && <TemplateWidgetFrame widget={filled} data={NO_TEMPLATE_DATA} sizeKey={formatWidgetSize(size)} live />}
            </button>
            <SourceCaption name={app.name} onClick={handleClick} />
        </>
    );
};

export default CustomAppWidget;
