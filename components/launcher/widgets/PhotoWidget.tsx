/**
 * 照片：每个实例放一张用户自己选的图，铺满格子。没图时是一个虚线占位，点一下直接弹出系统选图；有图时点一下打开这个组件的设置面板，换图、移除都在里面。
 *
 * 图存在这个实例的 config.image（blobref 令牌，图本身在图片池里），不放进 theme.launcherWidgets 槽位表：
 * 应用外观预设时那张表只认 tl / tr / wide / dsq 四个固定槽位，多出来的键会被丢掉；写 IndexedDB 时也只落这四个槽位。
 */
import React, { useRef, useState } from 'react';
import { ImageSquare } from '@phosphor-icons/react';
import { useOS } from '../../../context/OSContext';
import TokenImg from '../../os/TokenImg';
import { processImageToBlob } from '../../../utils/file';
import { putImageBlob } from '../../../utils/blobRef';
import { setWidgetConfigPatch } from '../../../utils/launcherLayout';
import type { LauncherWidgetProps } from '../widgetTypes';
import { WidgetCard, WidgetPlaceholder } from '../WidgetCard';

const KIND = 'photo';

/** 把选的图压缩后存进图片池，返回令牌。做法同外观设置里的桌面小组件图（apps/Appearance.tsx 的 handleWidgetUpload）；最大的 4×4 也就一屏宽，800 够用。 */
export async function savePhotoWidgetImage(file: File): Promise<string> {
    const blob = await processImageToBlob(file, { maxWidth: 800, quality: 0.9 });
    return putImageBlob(blob);
}

/**
 * 选图用的隐藏文件输入框和打开它的函数。返回的 input 要一直挂着、不放进条件分支：
 * 系统选图器回来时节点要是已经卸载，选的图就收不到了（见 docs/navigation.md 聊天选图那段）。
 */
export function usePhotoPicker(onPicked: (token: string) => void) {
    const { addToast } = useOS();
    const inputRef = useRef<HTMLInputElement>(null);
    const [reading,setReading] = useState(false);
    const onPickedRef = useRef(onPicked);
    onPickedRef.current = onPicked;
    const handleChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        // 清掉选择，同一张图之后还能再选
        e.target.value = '';
        if (!file) return;
        setReading(true);
        try {
            onPickedRef.current(await savePhotoWidgetImage(file));
        } catch (err) {
            addToast(err instanceof Error && err.message ? err.message : '图片没能读取，换一张试试', 'error');
        } finally { setReading(false); }
    };
    return {
        reading,
        open: () => { if (!reading) inputRef.current?.click(); },
        input: <input ref={inputRef} type="file" accept="image/*" className="hidden" tabIndex={-1} aria-hidden="true" onChange={handleChange} />,
    };
}

const PhotoWidget: React.FC<LauncherWidgetProps> = ({ id, size, config, editing, staticPreview, onSettings }) => {
    const os = useOS();
    const osRef = useRef(os);
    osRef.current = os;
    const picker = usePhotoPicker(token => {
        // 处理图片要一会儿，按那时最新的主题写
        const { theme, updateTheme } = osRef.current;
        const instance = theme.launcherWidgetInstances?.[id];
        // 选图期间这个组件被删了就不写，免得把它加回桌面
        if (!instance) return;
        void updateTheme(setWidgetConfigPatch(theme, id, { ...instance.config, image: token }));
    });
    const image = config.image;

    return (
        <>
            {image ? (
                <WidgetCard kind={KIND} size={size} label="照片，点一下换图或调整" editing={editing} onClick={staticPreview ? undefined : onSettings}>
                    <TokenImg value={image} alt="" className="absolute inset-0 w-full h-full object-cover" loading="lazy" draggable={false} />
                </WidgetCard>
            ) : (
                <WidgetCard kind={KIND} size={size} label="选一张照片" editing={editing}
                    onClick={staticPreview ? undefined : picker.open}
                    className="flex flex-col items-center justify-center gap-1">
                    {editing && <span aria-hidden="true" className="absolute inset-1.5 rounded-[inherit] border border-dashed border-current opacity-30" />}
                    <ImageSquare aria-hidden="true" size={size.h > 1 ? 26 : 19} weight="regular" />
                    <WidgetPlaceholder className="text-center whitespace-nowrap">选照片</WidgetPlaceholder>
                </WidgetCard>
            )}
            {!staticPreview && picker.input}
        </>
    );
};

export default PhotoWidget;
