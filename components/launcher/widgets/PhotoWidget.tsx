/**
 * 照片：每个实例放一张用户自己选的图，铺满格子。没图时是一个虚线占位，点一下直接弹出系统选图；有图时点一下打开这个组件的设置面板，换图、移除都在里面。
 *
 * 图存在这个实例的 config.image（blobref 令牌，图本身在图片池里），不放进 theme.launcherWidgets 槽位表：
 * 应用外观预设时那张表只认 tl / tr / wide / dsq 四个固定槽位，多出来的键会被丢掉；写 IndexedDB 时也只落这四个槽位。
 */
import React, { useRef } from 'react';
import { ImageSquare } from '@phosphor-icons/react';
import { useImagePicker } from '../../../hooks/useImagePicker';
import { useLauncherImage } from '../../os/launcherImages';
import { processImageToBlob } from '../../../utils/file';
import { putImageBlob } from '../../../utils/blobRef';
import type { LauncherWidgetProps } from '../widgetTypes';
import { WidgetCard, WidgetPlaceholder } from '../WidgetCard';

const KIND = 'photo';

/** 把选的图压缩后存进图片池，返回令牌。做法同外观设置里的桌面小组件图（apps/Appearance.tsx 的 handleWidgetUpload）；最大的 4×4 也就一屏宽，800 够用。 */
export async function savePhotoWidgetImage(file: File): Promise<string> {
    const blob = await processImageToBlob(file, { maxWidth: 800, quality: 0.9 });
    return putImageBlob(blob);
}

export function usePhotoPicker(onPicked: (token: string) => void) {
    // 压缩和存图要一会儿，回来时用最新的回调
    const latest = useRef(onPicked);
    latest.current = onPicked;
    return useImagePicker('组件照片', async file => {
        const token = await savePhotoWidgetImage(file);
        latest.current(token);
    });
}

const PhotoWidget: React.FC<LauncherWidgetProps> = ({ size, config, editing, staticPreview, onSettings, onConfigChange }) => {
    const picker = usePhotoPicker(image => onConfigChange?.({ ...config, image }));
    const image = config.image;
    const { src } = useLauncherImage(image);

    return (
        <>
            {image ? (
                <WidgetCard kind={KIND} size={size} label="照片，点击更换或调整" editing={editing} onClick={staticPreview ? undefined : onSettings}>
                    <img src={src} alt="" className="absolute inset-0 w-full h-full object-cover" loading="lazy" draggable={false} />
                </WidgetCard>
            ) : (
                <WidgetCard kind={KIND} size={size} label="选择照片" editing={editing}
                    onClick={staticPreview ? undefined : picker.open}
                    className="flex flex-col items-center justify-center gap-1">
                    {editing && <span aria-hidden="true" className="absolute inset-1.5 rounded-[inherit] border border-dashed border-current opacity-30" />}
                    <ImageSquare aria-hidden="true" size={size.h > 1 ? 26 : 19} weight="regular" />
                    <WidgetPlaceholder className="text-center whitespace-nowrap">选择照片</WidgetPlaceholder>
                </WidgetCard>
            )}
            {!staticPreview && picker.input}
        </>
    );
};

export default PhotoWidget;
