// 包自带的桌面组件，安装页和应用管理的详情页共用：名字、可选尺寸，和按默认尺寸、默认文字画的本体预览。
// 模板只经 TemplateWidgetFrame 显示（不开脚本、不联网）；这里没有用户数据，用 srcdoc 的预览就够了。
import React from 'react';
import { TemplateWidgetFrame } from '../launcher/TemplateWidgetFrame';
import { parseWidgetSize } from '../../utils/launcherWidgetKinds';
import { DEFAULT_CELL_METRICS, appWidgetBodyBox, fitScale } from '../../utils/launcherWidgetGallery';
import { APP_ICON_SIZE_REM, ROOT_FONT_PX } from '../../utils/appIconMetrics';
import { customAppWidgetText, fillCustomAppWidget } from '../../utils/customApps/widgets';
import type { CustomAppWidget } from '../../utils/customApps/types';

const PREVIEW_MAX = 112;
const NO_DATA: Readonly<Record<string, string>> = Object.freeze({});

const CustomAppWidgetList: React.FC<{ widgets: readonly CustomAppWidget[] }> = ({ widgets }) => (
  <ul className="grid grid-cols-2 gap-3">
    {widgets.map((widget) => {
      const size = parseWidgetSize(widget.sizes[0]) ?? { w: 2, h: 2 };
      // 按桌面一格的真实大小排版再整体缩小。桌面上组件下面还有一行 App 的名字，本体比占格矮一行；
      // 这一页本来就是这个 App 的，名字不再重复写，只画本体，比例和桌面上一样
      const box = appWidgetBodyBox(size, DEFAULT_CELL_METRICS.portrait, APP_ICON_SIZE_REM.md * ROOT_FONT_PX);
      const scale = fitScale(box, PREVIEW_MAX, PREVIEW_MAX);
      return (
        <li key={widget.id} className="min-w-0">
          <div className="flex h-32 items-center justify-center rounded-xl bg-slate-100">
            <div className="relative overflow-hidden" style={{ width: box.width * scale, height: box.height * scale }}>
              <div className="absolute left-0 top-0" style={{ width: box.width, height: box.height, transform: `scale(${scale})`, transformOrigin: '0 0' }}>
                <TemplateWidgetFrame widget={fillCustomAppWidget(widget, customAppWidgetText(widget, null))} data={NO_DATA} sizeKey={widget.sizes[0]} />
              </div>
            </div>
          </div>
          <p className="mt-1.5 truncate text-xs text-slate-700">{widget.name}</p>
          <p className="text-[11px] text-slate-400">{widget.sizes.join('、')}</p>
        </li>
      );
    })}
  </ul>
);

export default CustomAppWidgetList;
