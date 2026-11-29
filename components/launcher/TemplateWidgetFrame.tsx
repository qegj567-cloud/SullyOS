import React, { useEffect, useMemo, useState } from 'react';
import type { LauncherCustomWidget } from '../../types';
import { renderWidgetTemplate } from '../../utils/launcherWidgetTemplate';

/**
 * 把文档放进 blob: 临时地址，内容变了换新地址并回收旧的，卸载时回收。doc 为 null 时不建地址。
 * 依赖的是文档字符串本身：数据对象换了但渲染结果一样（比如模板没用时间、只是到了下一分钟），地址不变，iframe 不重载。
 */
function useDocumentUrl(doc: string | null): string | undefined {
    const [url, setUrl] = useState<string>();
    useEffect(() => {
        if (doc === null) {
            setUrl(undefined);
            return;
        }
        const next = URL.createObjectURL(new Blob([doc], { type: 'text/html;charset=utf-8' }));
        setUrl(next);
        return () => URL.revokeObjectURL(next);
    }, [doc]);
    return url;
}

/**
 * 不可交互。React 18 不认识 inert 这个属性：写成空字符串才会原样输出到 DOM 和静态标记里，类型里也没有它，所以经展开传入。
 * 防的是组件样式用 `pointer-events:auto!important` 盖掉内联样式后，模板里的链接被点到、带着数据把 iframe 导航走；
 * CSS 盖不掉 inert。sandbox 不拦 iframe 自己导航，CSP 也不管导航。
 */
const INERT = { inert: '' } as React.IframeHTMLAttributes<HTMLIFrameElement>;

/**
 * 承载用户自带模板组件的 iframe，是模板安全模型的第一层（隔离），见 utils/launcherWidgetTemplate.ts 文件头。
 * 只负责渲染，不取数据、不处理点击：点击由外层组件承接。
 *
 * live：data 是用户的真实数据（桌面上的组件）。这时文档放进 blob: 临时地址经 src 加载，不进 srcdoc 属性：
 * 主页面上的 CSS 能用 `iframe[srcdoc*="…"]` 这类属性选择器探测属性值，换进去的消息、收支会被逐字带出去。
 * 地址生成前的首帧是一个空 iframe。blob 文档和主页面同源，sandbox 的同源项照样让头像的 blob: 地址能显示，文档里的 CSP 照样生效。
 * 不传 live 时用 srcdoc，能被 renderToStaticMarkup 同步渲染：静态预览、组件库和协同里的预览用的都是词表里的示例值。
 */
export function TemplateWidgetFrame({ widget, data, sizeKey, live = false }: {
    widget: LauncherCustomWidget;
    data: Readonly<Record<string, string>>;
    sizeKey: string;
    live?: boolean;
}): JSX.Element {
    // 文档一变 iframe 就整页重载、会闪一下，所以只在模板、数据或尺寸变了时重建
    const doc = useMemo(() => renderWidgetTemplate(widget, data, sizeKey), [widget, data, sizeKey]);
    const src = useDocumentUrl(live ? doc : null);
    return (
        <iframe
            title={widget.name}
            {...(live ? { src } : { srcDoc: doc })}
            // 沙盒永远不开脚本权限：脚本、事件属性、javascript: 链接、meta refresh 都不执行；
            // iOS 安装包「不执行包外代码」的口径也靠这一点（docs/ios-package.md）。
            // 同源这一项只为让本机 blob: 图片地址（角色头像）能在里面显示，没有脚本权限时同源不带来额外能力。
            // 表单、弹窗、顶层跳转的权限也都不开。测试会逐字检查这一行，本文件里不要出现其他沙盒权限名。
            sandbox="allow-same-origin"
            referrerPolicy="no-referrer"
            {...INERT}
            // 以下三项是不支持 inert 的旧浏览器上的兜底：模板里的链接和表单点不到，点击交给外层；
            // 也不进 Tab 顺序和读屏，外层负责可访问性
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
