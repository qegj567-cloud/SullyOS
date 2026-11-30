import React from 'react';
import NowPlayingSquareWidget from '../../os/NowPlayingSquareWidget';
import { useLauncherLook } from '../widgetTypes';
import { SquareSlot } from './SquareSlot';

/** 正在播放：2×2 方块。 */
export const MusicWidget = () => {
    const { contentColor } = useLauncherLook();
    return (
        <SquareSlot>
            <NowPlayingSquareWidget contentColor={contentColor} />
        </SquareSlot>
    );
};
