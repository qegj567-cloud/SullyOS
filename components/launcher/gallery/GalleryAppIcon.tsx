import React from 'react';
import { DeviceMobile, PuzzlePiece, SquaresFour } from '@phosphor-icons/react';
import { INSTALLED_APPS, Icons } from '../../../constants';
import { useOS } from '../../../context/OSContext';
import { WIDGET_CUSTOM_APP, WIDGET_SYSTEM_APP } from '../../../utils/launcherWidgetKinds';
import TokenImg from '../../os/TokenImg';
import CustomAppIcon from '../../customApps/CustomAppIcon';
import { useInstalledCustomApps } from '../../../utils/customApps/installed';
import { APP_ACCENTS } from '../WidgetCard';


const SystemGlyph = ({ className }: { className?: string }) => <DeviceMobile className={className} weight="regular" />;
const CustomGlyph = ({ className }: { className?: string }) => <PuzzlePiece className={className} weight="regular" />;
const FallbackGlyph = ({ className }: { className?: string }) => <SquaresFour className={className} weight="regular" />;

/** 组件库里的 App 图标：用户换过图标就用换过的，否则 App 主题色圆角方块 + 白色图标。系统、自制两个分区各有固定图标，自定义 App 用它自己的图标。 */
export function GalleryAppIcon({ app, size }: { app: string; size: number }) {
    const { customIcons } = useOS();
    const { apps: customApps } = useInstalledCustomApps();
    const config = INSTALLED_APPS.find(entry => entry.id === app);
    const radius = size * 0.225;
    // 自定义 App 的分区（`capp:<App 标识>`）用它自己的图标
    const customApp = app.startsWith('capp:') ? customApps.find(entry => `capp:${entry.id}` === app) : undefined;
    if (customApp) {
        return (
            <span aria-hidden="true" className="shrink-0 overflow-hidden" style={{ width: size, height: size, borderRadius: radius, fontSize: size * 0.45 }}>
                <CustomAppIcon name={customApp.name} icon={customApp.icon} className="w-full h-full" />
            </span>
        );
    }
    const custom = config ? customIcons[config.id] : undefined;
    if (custom) {
        return <TokenImg value={custom} alt="" aria-hidden="true" className="shrink-0 object-cover" style={{ width: size, height: size, borderRadius: radius }} />;
    }
    const Glyph = app === WIDGET_SYSTEM_APP ? SystemGlyph
        : app === WIDGET_CUSTOM_APP ? CustomGlyph
        : (config && Icons[config.icon]) || FallbackGlyph;
    const color = app === WIDGET_SYSTEM_APP ? '#8e8e93' : app === WIDGET_CUSTOM_APP ? '#5856d6' : (APP_ACCENTS[config?.color ?? ''] || APP_ACCENTS.slate)[1];
    return (
        <span aria-hidden="true" className="shrink-0 flex items-center justify-center text-white" style={{ width: size, height: size, borderRadius: radius, background: color }}>
            <Glyph className="w-[58%] h-[58%]" />
        </span>
    );
}
