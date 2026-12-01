/**
 * TA 的相册：角色相册里的照片铺满卡片，每到整点换下一张（同一小时里不换）。
 * 4×2、4×4 底部叠一层渐变，写角色对这张照片的点评。没有照片时给空状态。点击切到这个角色打开相册。
 */
import React from 'react';
import { AppID } from '../../../types';
import { useOS } from '../../../context/OSContext';
import { Icons } from '../../../constants';
import TokenImg from '../../os/TokenImg';
import type { LauncherWidgetProps } from '../widgetTypes';
import { WidgetAppHeader, WidgetAvatar, WidgetCard, WidgetPlaceholder, useWidgetAccent } from '../WidgetCard';
import { useWidgetCharacter } from '../widgetData';
import { useHourlyGalleryPhoto, useOpenCharacterApp } from '../widgetData/life';
import { isBlobRef } from '../../../utils/blobRef';

const KIND = 'charGallery';

/** 只显示本机的图（图片池令牌、内嵌 data:），外链不加载：桌面不联网。 */
const isLocalImage = (url: string) => isBlobRef(url) || url.startsWith('data:');

const CharGalleryWidget: React.FC<LauncherWidgetProps> = ({ size, config, editing, staticPreview }) => {
    const { openApp } = useOS();
    const char = useWidgetCharacter(config);
    const openCharApp = useOpenCharacterApp();
    const accent = useWidgetAccent(AppID.Gallery);
    const photo = useHourlyGalleryPhoto(char?.id, staticPreview);
    const wide = size.w >= 4;

    if (!char) {
        return (
            <WidgetCard kind={KIND} size={size} label="还没有角色，去创建" editing={editing} onClick={() => openApp(AppID.Character)}
                className="flex flex-col items-center justify-center gap-2 p-4 text-center">
                <WidgetAvatar char={null} className="w-10 h-10 text-base" />
                <WidgetPlaceholder>还没有角色</WidgetPlaceholder>
            </WidgetCard>
        );
    }

    const open = () => openCharApp(char.id, AppID.Gallery);

    if (photo === null) {
        return (
            <WidgetCard kind={KIND} size={size} editing={editing} onClick={open} className="flex flex-col p-3.5">
                <WidgetAppHeader app={AppID.Gallery} title={char.name} />
                <span className="flex-1 flex items-center">
                    <WidgetPlaceholder>TA 的相册还是空的</WidgetPlaceholder>
                </span>
            </WidgetCard>
        );
    }

    const image = photo && isLocalImage(photo.url) ? photo.url : '';
    return (
        <WidgetCard kind={KIND} size={size} label={`${char.name} 的相册`} editing={editing} onClick={open} className="isolate">
            {image
                ? <TokenImg value={image} alt="" className="absolute inset-0 w-full h-full object-cover" loading="lazy" draggable={false} />
                : photo && (
                    // 静态预览和外链图：主题色渐变垫底
                    <span className="absolute inset-0 flex items-center justify-center text-white" aria-hidden="true"
                        style={{ background: `linear-gradient(135deg, ${accent || 'currentColor'}, color-mix(in srgb, ${accent || 'currentColor'} 40%, #1f2937))` }}>
                        <Icons.Gallery className="w-1/4 h-1/4 opacity-80" />
                    </span>
                )}
            {photo && (wide || !image) && (
                <span className="absolute inset-x-0 bottom-0 flex flex-col gap-0.5 px-3.5 pb-3 pt-8 text-white"
                    style={{ background: 'linear-gradient(to top, rgba(0,0,0,0.55), rgba(0,0,0,0))', textShadow: '0 1px 2px rgba(0,0,0,0.35)' }}>
                    <span className="sully-widget-title block truncate text-[11px] font-bold opacity-85">{char.name}</span>
                    {wide && photo.review && <span className="sully-widget-text block text-[12px] leading-snug line-clamp-2 break-words">{photo.review}</span>}
                </span>
            )}
        </WidgetCard>
    );
};

export default CharGalleryWidget;
