// 自定义 App 的图标。运行页标题栏、应用管理、桌面共用同一条规则。
// 图标来自不可信的包：只认包里的内嵌位图，只放进 <img src>；空串（文字备份恢复后会这样）或别的值都换成名字首字。
import React from 'react';

export const customAppIconSrc = (icon: string): string | undefined => (icon.startsWith('data:image/') ? icon : undefined);

export const customAppInitial = (name: string): string => Array.from(name.trim())[0] ?? '?';

/** className 决定大小、圆角和首字字号。 */
const CustomAppIcon: React.FC<{ name: string; icon: string; className: string }> = ({ name, icon, className }) => {
  const src = customAppIconSrc(icon);
  return src
    ? <img src={src} alt="" className={`${className} object-cover shrink-0`} />
    : (
      <div className={`${className} bg-slate-200 text-slate-600 font-bold flex items-center justify-center shrink-0`}>
        {customAppInitial(name)}
      </div>
    );
};

export default CustomAppIcon;
