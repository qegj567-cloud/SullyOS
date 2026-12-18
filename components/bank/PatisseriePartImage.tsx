import React, { useEffect, useState } from 'react';
import { resolvePatisserieAssetUrl, tintedPartUrl } from '../../utils/bankPatisseriePsd';

export function PatisseriePartImage({ src, tint, ...props }: React.ImgHTMLAttributes<HTMLImageElement> & { src: string; tint?: string }) {
    const [painted, setPainted] = useState<{ src: string; tint: string; url: string }>();
    useEffect(() => {
        if (!tint) return;
        let current = true;
        tintedPartUrl(src, tint).then(url => { if (current) setPainted({ src, tint, url }); }).catch(() => {});
        return () => { current = false; };
    }, [src, tint]);
    return <img {...props} src={tint && painted?.src === src && painted.tint === tint ? painted.url : resolvePatisserieAssetUrl(src)} />;
}
