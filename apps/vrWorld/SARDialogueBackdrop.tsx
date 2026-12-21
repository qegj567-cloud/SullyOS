import React from 'react';
import { useSARRoomArt } from './useSARRoomArt';
import './sar-club-room.css';

/** Match the room's full viewport, independently of the portrait stage and dialogue box. */
export function SARDialogueBackdrop() {
    const roomArt = useSARRoomArt();
    return <div className="srf-room-backdrop" aria-hidden="true">
        <div className="srf-room-viewport"><img {...roomArt} alt="" draggable={false}/></div>
    </div>;
}
