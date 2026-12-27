import React, { useRef, useState } from 'react';
import { useOS } from '../context/OSContext';

/** 图片处理失败时给用户看的话。库和浏览器抛的英文报错只进日志。 */
export function imageErrorText(error: unknown): string {
    if ((error as { name?: string } | null)?.name === 'QuotaExceededError') return '存储空间不足，图片未保存';
    const message = error instanceof Error ? error.message : '';
    return /[\u4e00-\u9fff]/.test(message) ? message : '图片处理或保存失败，请重试';
}

/** 自己处理选图的地方（多选、混着别的文件类型）出错时用：记下原因，返回给用户看的话。 */
export function imageFailure(label: string, error: unknown, file?: Blob): string {
    console.warn(`[image-pick] ${label}处理失败`, file && { type: file.type, size: file.size }, error);
    return imageErrorText(error);
}

/**
 * 全站共用的单张选图：隐藏的文件输入框和打开它的函数。选完清空输入框，同一张图可以再选；
 * onPick 抛出的错误提示一次并记日志，默认弹提示条，界面有自己的报错位置时传 onError。
 * 返回的 input 要一直挂着、不放进条件分支：系统选图器回来时节点要是已经卸载，
 * 选的图就收不到了（见 docs/navigation.md 聊天选图那段）。
 *
 * @param label 日志里说明是哪一处，例如「角色头像」
 */
export function useImagePicker(label: string, onPick: (file: File) => unknown, { accept = 'image/*', onError }: {
    accept?: string; onError?: (message: string) => void;
} = {}) {
    const { addToast } = useOS();
    const inputRef = useRef<HTMLInputElement>(null);
    const [reading, setReading] = useState(false);
    const latest = useRef(onPick);
    latest.current = onPick;
    const handleChange = async (event: React.ChangeEvent<HTMLInputElement>) => {
        const file = event.target.files?.[0];
        event.target.value = '';
        if (!file || reading) return;
        setReading(true);
        try {
            // 有的系统认不出格式、类型为空，留给解码去判断
            if (file.type && !file.type.startsWith('image/')) throw new Error('请选择图片文件');
            await latest.current(file);
        } catch (error) {
            const message = imageFailure(label, error, file);
            if (onError) onError(message); else addToast(message, 'error');
        } finally { setReading(false); }
    };
    return {
        reading,
        open: () => { if (!reading) inputRef.current?.click(); },
        input: <input ref={inputRef} type="file" accept={accept} className="hidden" tabIndex={-1} aria-hidden="true" onChange={handleChange} />,
    };
}
