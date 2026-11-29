import React, { useMemo } from 'react';
import { useOS } from '../../../context/OSContext';
import TokenImg from '../../os/TokenImg';
import { AppID } from '../../../types';
import { useLauncherLook, type LauncherWidgetComponent, type LauncherWidgetProps } from '../widgetTypes';
import { SquareSlot } from './SquareSlot';

/** 方图组件：外观设置里 launcherWidgets 的 dsq 槽位，没设图时显示「Add Image」占位，点击打开外观设置。 */
export const SquareImageWidget = ({ editing }: LauncherWidgetProps) => {
    const { theme, openApp } = useOS();
    const { contentColor, acnh, paper } = useLauncherLook();
    const image = theme.launcherWidgets?.['dsq'];
    return (
        <SquareSlot>
            <div
                onClick={() => { if (!editing) openApp(AppID.Appearance); }}
                className="relative w-full h-full rounded-[1.75rem] overflow-hidden cursor-pointer animate-fade-in transition-transform active:scale-[0.98]"
                style={paper ? {
                    background: image ? 'rgba(224,221,215,0.26)' : 'rgba(224,221,215,0.38)',
                    border: '1px solid rgba(91,72,51,0.07)',
                    boxShadow: '0 5px 16px rgba(91,72,51,0.055)',
                    color: contentColor,
                } : acnh ? {
                    background: 'rgb(247,243,223)',
                    border: '2px solid #e8e2d6',
                    boxShadow: '0 6px 18px rgba(61,52,40,0.12)',
                    color: contentColor,
                } : {
                    background: image ? 'rgba(0,0,0,0.18)' : 'rgba(255,255,255,0.28)',
                    border: '1px solid rgba(255,255,255,0.18)',
                    boxShadow: '0 8px 30px rgba(0,0,0,0.22), inset 0 1px 0 rgba(255,255,255,0.07)',
                    color: contentColor,
                }}
            >
                {image ? (
                    <TokenImg value={image} alt="" className="w-full h-full object-cover" loading="lazy" />
                ) : (
                    <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 px-3 text-center">
                        <div className="w-9 h-9 rounded-full flex items-center justify-center"
                            style={{ background: paper ? 'rgba(120,131,105,0.10)' : 'rgba(255,255,255,0.1)', border: paper ? '1px solid rgba(91,72,51,0.12)' : '1px solid rgba(255,255,255,0.16)' }}>
                            <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={1.6} stroke="currentColor" className="w-4 h-4 opacity-70">
                                <path strokeLinecap="round" strokeLinejoin="round" d="m2.25 15.75 5.159-5.159a2.25 2.25 0 0 1 3.182 0l5.159 5.159m-1.5-1.5 1.409-1.409a2.25 2.25 0 0 1 3.182 0l2.909 2.909m-18 3.75h16.5a1.5 1.5 0 0 0 1.5-1.5V6a1.5 1.5 0 0 0-1.5-1.5H3.75A1.5 1.5 0 0 0 2.25 6v12a1.5 1.5 0 0 0 1.5 1.5Zm10.5-11.25h.008v.008h-.008V8.25Zm.375 0a.375.375 0 1 1-.75 0 .375.375 0 0 1 .75 0Z" />
                            </svg>
                        </div>
                        <div className="text-[8.5px] uppercase font-bold tracking-[0.22em] opacity-55">Add Image</div>
                        <div className="text-[8.5px] opacity-40 leading-tight">从 外观 · 启动器组件<br/>设置一张方图</div>
                    </div>
                )}
            </div>
        </SquareSlot>
    );
};

/**
 * 装饰图组件：launcherWidgets 的 tl / tr / wide 槽位各一个，square 为 true 的取格子里最大的居中正方形。
 * 只在对应槽位有图时可用（availableLauncherWidgets），所以这里不管没图的情况。
 * OSContext 每分钟、每条新消息都会变，图本身只在槽位里的图换了时重画。
 */
export const decorImageWidget = (slot: 'tl' | 'tr' | 'wide', square: boolean): LauncherWidgetComponent => {
    const DecorImageWidget = () => {
        const { theme } = useOS();
        const image = theme.launcherWidgets?.[slot];
        return useMemo(() => {
            const content = (
                <div className="w-full h-full rounded-2xl overflow-hidden shadow-md border border-white/20 animate-fade-in">
                    <TokenImg value={image} className="w-full h-full object-cover" alt="" loading="lazy" />
                </div>
            );
            return square ? <SquareSlot>{content}</SquareSlot> : content;
        }, [image]);
    };
    return DecorImageWidget;
};
