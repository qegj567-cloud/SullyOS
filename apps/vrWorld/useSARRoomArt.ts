import { useState } from 'react';
import roomArt from '../../assets/sar-club-room.png';
import christmasRoomArt from '../../assets/sar-club-room-christmas.png';
import { useKanataSeason } from './KanataSeason';

/** Live room only. A failed holiday image falls back until the next visit. */
export function useSARRoomArt() {
    const { holiday } = useKanataSeason();
    const [failed, setFailed] = useState(false);
    return holiday === 'christmas' && !failed
        ? { src: christmasRoomArt, onError: () => setFailed(true) }
        : { src: roomArt };
}
