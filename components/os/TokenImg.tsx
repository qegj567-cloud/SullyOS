import React, { useEffect, useState } from 'react';
import { useBlobRefUrl } from '../../utils/blobRef';

type Props = {
    value?: string | null;
    /** 没有图或加载失败时不渲染，免得露出浏览器的裂图图标。换图或重新进入页面时重新加载。 */
    hideOnError?: boolean;
} & React.ImgHTMLAttributes<HTMLImageElement>;

/**
 * 图片改存 Blob 后的通用渲染组件（见 utils/blobRef.ts）。
 * 把「blobref 令牌 / 旧 data: / http(s)」统一解析成可直接用的 url 再喂给 <img>，
 * 令牌解析出的 objectURL 会在卸载 / value 变化时自动回收，不泄漏。
 * 非令牌值原样透传，行为与普通 <img> 一致。
 */
const TokenImg: React.FC<Props> = ({ value, hideOnError, onError, ...rest }) => {
    const src = useBlobRefUrl(value ?? undefined);
    const [failed, setFailed] = useState(false);
    useEffect(() => setFailed(false), [src]);
    if (hideOnError && (!value || failed)) return null;
    return <img src={src} {...rest} onError={hideOnError ? event => {
        // 只记来源，不记完整地址：用户填的图床地址可能带令牌。
        console.warn('[图片] 加载失败，已隐藏', /^https?:\/\/(?:[^/?#]*@)?([^/?#]+)/i.exec(src ?? '')?.[1] ?? src?.split(/[:?]/)[0].slice(0, 60));
        setFailed(true);
        onError?.(event);
    } : onError} />;
};

export default TokenImg;
