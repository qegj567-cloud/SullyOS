/**
 * 组件库面板里的「自制」管理：导入模板（粘贴 JSON 或选 .json 文件）、复制、删除，以及模板的多尺寸预览。
 * 模板写进主题前一律过 validateCustomWidget；预览只经 TemplateWidgetFrame 的隔离 iframe 渲染。
 */
import React, { useRef, useState } from 'react';
import type { LauncherCustomWidget } from '../../types';
import { LAUNCHER_WIDGET_ALLOWED_APPS, LAUNCHER_WIDGET_OMITTED_APPS } from '../../constants';
import { useOS } from '../../context/OSContext';
import { useConfirmDialog } from '../../hooks/useConfirmDialog';
import { trackEvent } from '../../utils/analytics';
import { removeCustomWidgetPatch } from '../../utils/launcherLayout';
import { parseWidgetSize } from '../../utils/launcherWidgetKinds';
import { DEFAULT_CELL_METRICS, widgetFaceBox } from '../../utils/launcherWidgetGallery';
import { validateCustomWidget, WIDGET_TEMPLATE_FIELDS } from '../../utils/launcherWidgetTemplate';
import { TemplateWidgetFrame } from './TemplateWidgetFrame';

/** 预览用的示例数据：词表里每个占位符的 sample 值。 */
const SAMPLE_DATA: Readonly<Record<string, string>> = Object.fromEntries(WIDGET_TEMPLATE_FIELDS.map(field => [field.key, field.sample]));

/** 预览里一格的宽（px）。按手机桌面上的真实大小排版，再整体缩到这个比例，看到的和放上桌面一样。 */
const PREVIEW_CELL = 56;

/** 模板在示例数据下每个声明尺寸的样子，摆在一块像桌面的底上。能被 renderToStaticMarkup 同步渲染。 */
export function CustomWidgetPreview({ widget, cell = PREVIEW_CELL }: { widget: LauncherCustomWidget; cell?: number }) {
    return (
        <div
            className="flex flex-wrap items-end gap-4 rounded-3xl p-4"
            style={{ background: 'linear-gradient(160deg,#bfcbe6 0%,#e4ddd2 55%,#e9c9b8 100%)' }}
        >
            {widget.sizes.map(sizeKey => {
                const size = parseWidgetSize(sizeKey);
                if (!size) return null;
                const face = widgetFaceBox(size, DEFAULT_CELL_METRICS.portrait);
                const scale = cell / DEFAULT_CELL_METRICS.portrait.cellW;
                return (
                    <figure key={sizeKey} className="m-0 flex flex-col items-center gap-1.5">
                        <div className="relative" style={{ width: face.width * scale, height: face.height * scale }}>
                            <div className="absolute left-0 top-0" style={{ width: face.width, height: face.height, transform: `scale(${scale})`, transformOrigin: '0 0' }}>
                                <TemplateWidgetFrame widget={widget} data={SAMPLE_DATA} sizeKey={sizeKey} />
                            </div>
                        </div>
                        <figcaption className="text-[11px] font-semibold text-[#4b4136]">{size.w}×{size.h}</figcaption>
                    </figure>
                );
            })}
        </div>
    );
}

/** 校验报错的第一句，列表里标「有问题」时用。 */
const firstSentence = (text: string): string => {
    const end = text.indexOf('。');
    return end >= 0 ? text.slice(0, end + 1) : text;
};

/** 存储里的模板可能来自别人分享的预设，形状不一定对；复制时只带认识的字段。 */
function templateJson(raw: LauncherCustomWidget): string {
    const { id, name, sizes, html, css, open } = raw;
    return JSON.stringify({ id, name, sizes, html, css, ...(open ? { open } : {}) }, null, 2);
}

export function CustomWidgetManager() {
    const os = useOS();
    const { theme, addToast } = os;
    // 确认框等待期间主题可能被别处改过（比如照片组件刚写完图），确认之后要按那时最新的主题算补丁
    const osRef = useRef(os);
    osRef.current = os;
    // 在 Modal 里，确认框要挂到 body 上（docs/destructive-confirmations.md）
    const { requestConfirm, confirmDialog } = useConfirmDialog({ portal: true });
    const [text, setText] = useState('');
    const [error, setError] = useState('');
    const [imported, setImported] = useState<LauncherCustomWidget | null>(null);
    const [copyFallback, setCopyFallback] = useState<{ id: string; text: string } | null>(null);
    const fileRef = useRef<HTMLInputElement>(null);

    const templates = (Array.isArray(theme.launcherCustomWidgets) ? theme.launcherCustomWidgets : [])
        .filter((item): item is LauncherCustomWidget => !!item && typeof item === 'object' && typeof item.id === 'string');

    const importText = async (source: string) => {
        setError('');
        setImported(null);
        let parsed: unknown;
        try {
            parsed = JSON.parse(source);
        } catch {
            setError('内容不是有效的 JSON。请粘贴从 { 到 } 的完整模板。');
            trackEvent('导入桌面组件模板', { 结果: '失败', 原因: '不是JSON' });
            return;
        }
        const result = validateCustomWidget(parsed, { allowedApps: LAUNCHER_WIDGET_ALLOWED_APPS, omittedApps: LAUNCHER_WIDGET_OMITTED_APPS });
        if (!result.ok) {
            setError(result.error);
            // 报错原文和模板内容都不上报，只记一个固定的大类
            trackEvent('导入桌面组件模板', { 结果: '失败', 原因: '校验没过' });
            return;
        }
        const widget = result.widget;
        const listOf = (current: typeof theme) => (Array.isArray(current.launcherCustomWidgets) ? current.launcherCustomWidgets : []);
        if (listOf(theme).some(item => item?.id === widget.id) && !(await requestConfirm({
            title: '替换同名模板？',
            message: `已存在 id 为「${widget.id}」的模板。替换后，桌面上使用该模板的组件将同步更新。`,
            confirmText: '替换',
            variant: 'warning',
        }))) {
            trackEvent('导入桌面组件模板', { 结果: '取消替换' });
            return;
        }
        const list = listOf(osRef.current.theme);
        const exists = list.some(item => item?.id === widget.id);
        try {
            await osRef.current.updateTheme({
                launcherCustomWidgets: exists ? list.map(item => (item?.id === widget.id ? widget : item)) : [...list, widget],
            });
        } catch {
            setError('模板保存失败，请稍后再试。');
            trackEvent('导入桌面组件模板', { 结果: '失败', 原因: '保存失败' });
            return;
        }
        trackEvent('导入桌面组件模板', { 结果: exists ? '替换' : '新增' });
        setImported(widget);
        setText('');
    };

    const importFile = async (file: File | undefined) => {
        if (!file) return;
        if (fileRef.current) fileRef.current.value = '';
        let content: string;
        try {
            content = await file.text();
        } catch {
            setError('无法读取此文件，请更换 .json 文件，或直接粘贴内容。');
            trackEvent('导入桌面组件模板', { 结果: '失败', 原因: '读不了文件' });
            return;
        }
        // 读到之后的失败（不是 JSON、校验没过、保存失败）由 importText 各自报
        setText(content);
        await importText(content);
    };

    const copy = async (widget: LauncherCustomWidget) => {
        const json = templateJson(widget);
        try {
            await navigator.clipboard.writeText(json);
            setCopyFallback(null);
            addToast('模板已复制', 'success');
        } catch {
            setCopyFallback({ id: widget.id, text: json });
        }
    };

    const remove = async (widget: LauncherCustomWidget) => {
        if (!(await requestConfirm({
            title: `删除「${widget.name || widget.id}」？`,
            message: '模板将从组件库中删除，桌面上使用该模板的组件也将一并移除。',
            confirmText: '删除',
        }))) return;
        await osRef.current.updateTheme(removeCustomWidgetPatch(osRef.current.theme, widget.id));
        if (imported?.id === widget.id) setImported(null);
        if (copyFallback?.id === widget.id) setCopyFallback(null);
    };

    return (
        <div className="space-y-3">
            {templates.length > 0 && (
                <ul className="space-y-2">
                    {templates.map(widget => {
                        const sizes = (Array.isArray(widget.sizes) ? widget.sizes : []).map(parseWidgetSize).filter(Boolean)
                            .map(size => `${size!.w}×${size!.h}`).join(' · ');
                        // 随外观预设进来的模板没经过导入时的校验；桌面上不画它，这里标出来方便删掉
                        const validation = validateCustomWidget(widget);
                        return (
                            <li key={widget.id} className="rounded-2xl bg-[#f6f2ec] pl-4 pr-1 py-0.5">
                                <div className="flex items-center gap-2">
                                    <span className="flex-1 min-w-0">
                                        <span className="block text-sm font-semibold text-[#4b4136] truncate">{widget.name || widget.id}</span>
                                        <span className="block text-[11px] text-[#6b5d4d] truncate">{sizes || '无可用尺寸'}</span>
                                        {!validation.ok && (
                                            <span className="block text-xs leading-4 text-rose-700">
                                                <span className="font-bold">模板有误</span>：{firstSentence(validation.error)}
                                            </span>
                                        )}
                                    </span>
                                    <button type="button" onClick={() => void copy(widget)} className="min-w-[44px] min-h-[44px] text-xs font-bold text-[#4b4136]">复制</button>
                                    <button type="button" onClick={() => void remove(widget)} className="min-w-[44px] min-h-[44px] text-xs font-bold text-rose-700">删除</button>
                                </div>
                                {copyFallback?.id === widget.id && (
                                    <textarea
                                        readOnly
                                        value={copyFallback.text}
                                        rows={5}
                                        aria-label="模板 JSON，长按全选后复制"
                                        onFocus={event => event.currentTarget.select()}
                                        className="mb-2 mr-3 w-[calc(100%-0.75rem)] rounded-xl bg-white p-2 font-mono text-[10px] leading-4 text-[#4b4136]"
                                    />
                                )}
                            </li>
                        );
                    })}
                </ul>
            )}

            <textarea
                value={text}
                onChange={event => setText(event.target.value)}
                rows={5}
                spellCheck={false}
                aria-label="模板 JSON"
                placeholder={'粘贴模板 JSON：{ "id": …, "name": …, "sizes": […], "html": …, "css": … }'}
                className="w-full resize-y rounded-2xl border border-[#e3dbcf] bg-white p-3 font-mono text-[11px] leading-5 text-[#4b4136] outline-none focus:border-[#8a7a66]"
            />
            {error && <div role="alert" className="rounded-xl bg-rose-50 px-3 py-2 text-xs leading-5 text-rose-700">{error}</div>}
            <div className="flex gap-2">
                <button type="button" onClick={() => fileRef.current?.click()} className="min-h-[44px] px-4 rounded-2xl bg-[#f6f2ec] text-xs font-bold text-[#4b4136]">选择文件</button>
                <button type="button" disabled={!text.trim()} onClick={() => void importText(text)} className="min-h-[44px] flex-1 rounded-2xl bg-[#4b4136] text-sm font-bold text-white disabled:opacity-40">导入模板</button>
                <input ref={fileRef} type="file" accept=".json,application/json" className="hidden" onChange={event => void importFile(event.target.files?.[0])} />
            </div>

            {imported && (
                <div className="space-y-2">
                    <CustomWidgetPreview widget={imported} />
                    <p className="text-xs leading-5 text-[#6b5d4d]">「{imported.name}」已导入。在上方「自制」分组中选择尺寸，即可添加到桌面。</p>
                </div>
            )}

            <p className="text-xs leading-5 text-[#6b5d4d]">也可在「协同工作」中选择「桌面组件」制作器，由角色协助编写模板。</p>
            {confirmDialog}
        </div>
    );
}
