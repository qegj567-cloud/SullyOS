import React from 'react';
import NowPlayingSquareWidget from '../../os/NowPlayingSquareWidget';
import { useLauncherLook } from '../widgetTypes';

/** 正在播放：2×2 方块。 */
export const MusicWidget = () => {
    const { contentColor } = useLauncherLook();
    return <NowPlayingSquareWidget contentColor={contentColor} />;
};
