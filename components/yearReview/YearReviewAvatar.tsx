import React, { useState } from 'react';
import TokenImg from '../os/TokenImg';
import { isImageValue } from '../../utils/blobRef';

/** 年度报告里的圆形头像：有图片用图片，没有或加载失败用名字的首字（docs/ui-conventions.md「图片加载失败用自己的兜底」）。 */
export default function YearReviewAvatar({ name, avatar, size, tone = 'light' }: {
    name: string;
    avatar?: string | null;
    size: number;
    /** light：浅底主色字；deep：深一档的底，用在大头像上 */
    tone?: 'light' | 'deep';
}) {
    const [failed, setFailed] = useState(false);
    const box: React.CSSProperties = { width: size, height: size, fontSize: Math.round(size * 0.4) };
    if (avatar && isImageValue(avatar) && !failed) {
        return <TokenImg value={avatar} alt="" aria-hidden="true" onError={() => setFailed(true)}
            className="shrink-0 rounded-full object-cover" style={box} />;
    }
    return <span aria-hidden="true" style={box}
        className={`flex shrink-0 items-center justify-center rounded-full font-bold ${tone === 'deep' ? 'bg-[#dfe5d6] text-[#4d5744]' : 'bg-[#eef1ea] text-[#66735a]'}`}>
        {Array.from(name.trim())[0] ?? ''}
    </span>;
}
