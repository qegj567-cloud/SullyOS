/**
 * Spark 热帖：库里点赞最多的帖子（同分取新的）。2×2 一条，4×2 三条：emoji 封面、标题、点赞数。点击打开 Spark。
 *
 * 刷新方式按实例设置（config.sparkRefresh）：默认只显示缓存、从不发请求；「手动」在右上角放一个刷新按钮；
 * 「自动」按 config.sparkInterval 小时到点在后台生成。生成会调用 Spark 用的主 API、花用户额度，规则见 widgetData/online.ts。
 * 整张卡片是按钮，按钮里不能再嵌按钮，所以刷新按钮是叠在卡片上面的兄弟元素，只在手动模式、非整理模式时出现。
 */
import React from 'react';
import { ArrowClockwise, CircleNotch, Heart, X } from '@phosphor-icons/react';
import { AppID } from '../../../types';
import { useOS } from '../../../context/OSContext';
import type { LauncherWidgetProps } from '../widgetTypes';
import { WidgetAppHeader, WidgetCard, WidgetPlaceholder, useWidgetAccent } from '../WidgetCard';
import { useSparkHot, useSparkRefresher } from '../widgetData/online';
import { formatSparkLikes, parseSparkRefresh, type SparkHotPost } from '../../../utils/launcherWidgetData/online';
import { codepointToEmoji } from '../../../utils/sparkRefresh';
import { tapArea } from '../../chat/tapArea';

const KIND = 'sparkHot';
const TILE = 'color-mix(in srgb, currentColor 10%, transparent)';

function Likes({ post, accent, className = '' }: { post: SparkHotPost; accent?: string; className?: string }) {
    return (
        <span className={`sully-widget-meta inline-flex items-center gap-0.5 text-[11px] font-semibold tabular-nums ${className}`}>
            <Heart weight="fill" className="w-3 h-3 shrink-0" style={{ color: accent }} aria-hidden="true" />
            {formatSparkLikes(post.likes)}
        </span>
    );
}

const SparkHotWidget: React.FC<LauncherWidgetProps> = ({ size, config, editing, staticPreview }) => {
    const { openApp } = useOS();
    const accent = useWidgetAccent(AppID.Social);
    const wide = size.w >= 4;
    const { mode, intervalHours } = parseSparkRefresh(config);
    const hot = useSparkHot(staticPreview, wide ? 3 : 1);
    const { running, failed, refresh, stop } = useSparkRefresher({ mode, intervalHours, latest: hot?.latest, editing, staticPreview });
    const showButton = mode === 'manual' && !editing && !staticPreview;

    const status = running
        ? <CircleNotch className="w-3.5 h-3.5 shrink-0 animate-spin" aria-hidden="true" />
        : failed ? <span className="sully-widget-time shrink-0 text-[10px] font-semibold opacity-65">刷新失败</span> : null;
    const posts = hot?.posts || [];

    const card = (
        <WidgetCard kind={KIND} size={size} editing={editing} onClick={() => openApp(AppID.Social)} className="flex flex-col p-3.5">
            <WidgetAppHeader app={AppID.Social} title="Spark 热帖" right={status} className={showButton ? 'pr-6' : ''} />
            {!hot ? (
                <span className="sully-widget-value block mt-1 text-[24px] font-bold" style={{ opacity: 0.35 }}>-</span>
            ) : !posts.length ? (
                <><span className="flex-1" /><WidgetPlaceholder>-</WidgetPlaceholder></>
            ) : wide ? (
                <span className="flex-1 flex flex-col justify-around mt-1 min-h-0">
                    {posts.map((post, index) => (
                        <span key={post.id} className={`sully-widget-row flex items-center gap-2.5 min-w-0 py-0.5 ${index ? 'border-t' : ''}`} style={index ? { borderColor: 'color-mix(in srgb, currentColor 14%, transparent)' } : undefined}>
                            <span className="sully-widget-emoji shrink-0 w-7 h-7 rounded-[0.625rem] flex items-center justify-center text-[16px]" style={{ background: TILE }}>{codepointToEmoji(post.emoji)}</span>
                            <span className="sully-widget-text flex-1 min-w-0 truncate text-[13px] font-semibold">{post.title}</span>
                            <Likes post={post} accent={accent} className="shrink-0" />
                        </span>
                    ))}
                </span>
            ) : (
                <>
                    <span className="sully-widget-emoji mt-2 w-11 h-11 rounded-2xl flex items-center justify-center text-[26px]" style={{ background: TILE }}>{codepointToEmoji(posts[0].emoji)}</span>
                    <span className="flex-1" />
                    <span className="sully-widget-text text-[13px] font-semibold leading-snug line-clamp-2">{posts[0].title}</span>
                    <Likes post={posts[0]} accent={accent} className="mt-1" />
                </>
            )}
        </WidgetCard>
    );

    if (!showButton) return card;
    return (
        <div className="relative w-full h-full">
            {card}
            <button
                type="button"
                aria-label={running ? '停止刷新' : '刷新 Spark 热帖'}
                onClick={event => { event.stopPropagation(); if (running) stop(); else refresh(); }}
                onPointerDown={event => event.stopPropagation()}
                className="absolute top-2.5 right-2.5 w-7 h-7 rounded-full flex items-center justify-center active:scale-90 transition-transform"
                style={{ color: accent, WebkitTapHighlightColor: 'transparent' }}
            >
                {running ? <X weight="bold" className="w-4 h-4" aria-hidden="true" /> : <ArrowClockwise weight="bold" className="w-4 h-4" aria-hidden="true" />}
                {tapArea('-ml-7 -mr-3 w-10 min-w-10')}
            </button>
        </div>
    );
};

export default SparkHotWidget;
