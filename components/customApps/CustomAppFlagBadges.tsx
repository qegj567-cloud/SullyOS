// 审核人给过审 App 打的敏感内容标签，应用市场、安装页、应用管理共用。没有标签不画任何东西。
// 单独占一行：名字那行已经有「已安装」「已停用」之类的标记，三个标签挤进去名字会被截没。
import React from 'react';
import { CUSTOM_APP_CONTENT_FLAG_LABELS, type CustomAppContentFlag } from '../../utils/customApps/review';

const CustomAppFlagBadges: React.FC<{ flags: readonly CustomAppContentFlag[] }> = ({ flags }) => flags.length === 0 ? null : (
  <div className="mt-1 flex flex-wrap gap-1">
    {flags.map((flag) => (
      <span key={flag} className="rounded-full bg-primary/10 px-1.5 py-0.5 text-[11px] font-bold text-primary-text">
        {CUSTOM_APP_CONTENT_FLAG_LABELS[flag]}
      </span>
    ))}
  </div>
);

export default CustomAppFlagBadges;
