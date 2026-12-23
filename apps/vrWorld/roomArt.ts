import library from '../../assets/vr-rooms/library.webp';
import music from '../../assets/vr-rooms/music.webp';
import guestbook from '../../assets/vr-rooms/guestbook.webp';
import postoffice from '../../assets/vr-rooms/postoffice.webp';
import gym from '../../assets/vr-rooms/gym.webp';
import theater from '../../assets/vr-rooms/theater.webp';
import type { VRRoomId } from '../../types';

// The studio and the live rooms use the same artwork and package gates.
export const VR_ROOM_ART = { library, music, guestbook, postoffice, gym, theater } satisfies Partial<Record<VRRoomId, string>>;
