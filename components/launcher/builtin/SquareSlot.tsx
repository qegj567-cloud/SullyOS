import React from 'react';

/**
 * 2×2 方块组件的外壳：在格子区域里取最大的居中正方形。
 * 靠 .launcher-square-slot 的容器查询单位实现，样式在 apps/Launcher.tsx 的样式表里。
 * 这一层带 container-type: size，会成为固定定位子元素的包含块，全屏面板之类的东西不要渲染在它里面。
 */
export const SquareSlot = ({ children }: { children: React.ReactNode }) => (
    <div className="launcher-square-slot">
        <div className="launcher-square">{children}</div>
    </div>
);
