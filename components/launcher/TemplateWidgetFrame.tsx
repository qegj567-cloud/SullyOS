import React, { useMemo } from 'react';
import type { LauncherCustomWidget } from '../../types';
import { renderWidgetTemplate } from '../../utils/launcherWidgetTemplate';

/**
 * 承载用户自带模板组件的 iframe，是模板安全模型的第一层（隔离），见 utils/launcherWidgetTemplate.ts 文件头。
 * 只负责渲染，不取数据、不处理点击：点击由外层组件承接。能被 renderToStaticMarkup 同步渲染（桌面静态预览要用）。
 */
export function TemplateWidgetFrame({ widget, data, sizeKey }: {
    widget: LauncherCustomWidget;
    data: Readonly<Record<string, string>>;
    sizeKey: string;
}): JSX.Element {
    // srcdoc 一变 iframe 就整页重载、会闪一下，所以只在模板、数据或尺寸变了时重建
    const srcDoc = useMemo(() => renderWidgetTemplate(widget, data, sizeKey), [widget, data, sizeKey]);
    return (
        <iframe
            title={widget.name}
            srcDoc={srcDoc}
            // 沙盒永远不开脚本权限：脚本、事件属性、javascript: 链接、meta refresh 都不执行；
            // iOS 安装包「不执行包外代码」的口径也靠这一点（docs/ios-package.md）。
            // 同源这一项只为让本机 blob: 图片地址（角色头像）能在里面显示，没有脚本权限时同源不带来额外能力。
            // 表单、弹窗、顶层跳转的权限也都不开。测试会逐字检查这一行，本文件里不要出现其他沙盒权限名。
            sandbox="allow-same-origin"
            referrerPolicy="no-referrer"
            // 模板里的链接和表单点不到，点击交给外层；也不进 Tab 顺序和读屏，外层负责可访问性
            tabIndex={-1}
            aria-hidden="true"
            style={{
                display: 'block', width: '100%', height: '100%', border: 0,
                background: 'transparent', pointerEvents: 'none',
                // 和模板文档里的 color-scheme 保持一致，否则浏览器会给 iframe 画不透明底
                colorScheme: 'light',
            }}
        />
    );
}
