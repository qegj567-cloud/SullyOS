/**
 * 正在写的书：笔友会里最近动过的那本书，书名、最新一段正文的开头和合写的角色。
 * 2×2 上下排；4×2 左边一条书脊、右边是内容。点击打开笔友会。
 */
import React from 'react';
import { AppID } from '../../../types';
import { useOS } from '../../../context/OSContext';
import type { LauncherWidgetProps } from '../widgetTypes';
import { WidgetAppHeader, WidgetAvatar, WidgetCard, WidgetPlaceholder, useWidgetAccent } from '../WidgetCard';
import { useLatestNovel, type WidgetNovel } from '../widgetData/extra';

const KIND = 'novelLatest';

function Collaborators({ list }: { list: WidgetNovel['collaborators'] }) {
    if (!list.length) return null;
    return (
        <span className="sully-widget-meta flex items-center gap-1.5 min-w-0">
            <span className="flex shrink-0 -space-x-1.5">
                {list.slice(0, 3).map((char, index) => <WidgetAvatar key={index} char={char} className="w-5 h-5 text-[9px]" />)}
            </span>
            <span className="flex-1 min-w-0 truncate text-[10.5px] font-semibold opacity-65">和 {list.map(char => char.name).join('、')} 合写</span>
        </span>
    );
}

const NovelLatestWidget: React.FC<LauncherWidgetProps> = ({ size, editing, staticPreview }) => {
    const { openApp } = useOS();
    const accent = useWidgetAccent(AppID.Novel);
    const book = useLatestNovel(staticPreview);
    const open = () => openApp(AppID.Novel);
    const header = <WidgetAppHeader app={AppID.Novel} title="正在写的书" />;

    if (!book) {
        return (
            <WidgetCard kind={KIND} size={size} editing={editing} onClick={open} className="flex flex-col gap-2 p-3.5">
                {header}
                <WidgetPlaceholder className="!text-[12px]">还没有在写的书，点这里开一本</WidgetPlaceholder>
            </WidgetCard>
        );
    }

    const body = (
        <>
            <span className="sully-widget-title block text-[15px] font-bold leading-snug truncate">{book.title}</span>
            <span className="sully-widget-text block flex-1 min-h-0 mt-1 text-[12px] leading-relaxed opacity-75 line-clamp-3 break-words">{book.excerpt}</span>
            <Collaborators list={book.collaborators} />
        </>
    );

    if (size.w >= 4) {
        return (
            <WidgetCard kind={KIND} size={size} editing={editing} onClick={open} className="flex gap-3.5 p-3.5">
                <span className="shrink-0 w-[3.25rem] rounded-xl flex items-start justify-center pt-3 text-[20px] font-bold"
                    style={{ background: `color-mix(in srgb, ${accent} 26%, transparent)`, color: accent }} aria-hidden="true">
                    {book.title.slice(0, 1)}
                </span>
                <span className="flex-1 min-w-0 flex flex-col gap-1">
                    {header}
                    {body}
                </span>
            </WidgetCard>
        );
    }

    return (
        <WidgetCard kind={KIND} size={size} editing={editing} onClick={open} className="flex flex-col gap-1.5 p-3.5">
            {header}
            {body}
        </WidgetCard>
    );
};

export default NovelLatestWidget;
