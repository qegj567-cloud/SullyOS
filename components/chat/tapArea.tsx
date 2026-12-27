import React from 'react';

/**
 * 放在聊天按钮里的透明点按区域：默认 40px 高，用等量负外边距抵消自身尺寸，不占位、不改外观，点到它等于点到按钮。
 * side 写宽度和左右外边距，三者相加为 0；宽度用 w- 和 min-w- 各写一遍，
 * 有作品给气泡里所有元素写了 max-width: 100%，只有 min-width 能顶住。
 *
 * 聊天里的按钮不能在外面套一层，也不能把文字包进 span：装扮作品会按「谁直接包着这颗按钮」「按钮里的 span」写样式，
 * 多一层或多一个 span 就会错位。所以是一个空的 <i>。
 */
export const tapArea = (side: string, height = 'h-10 -my-5') => (
    <i aria-hidden className={`inline-block shrink-0 align-middle ${height} ${side}`} />
);
