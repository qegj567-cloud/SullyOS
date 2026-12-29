import type { CSSProperties } from 'react';
import type { BubbleStyle } from '../types';

// Event artwork only; stable paths keep already-applied gifts working.
export const ANNIVERSARY_FRAME_URL = './anniversary/crowned-cat-frame.png';
export const ANNIVERSARY_SEEN_KEY = 'sullyos_first_anniversary_seen_v1';

// The original 1080×1440 artwork has transparent padding. Its aperture is
// centred near (514, 705), not the canvas centre (540, 720). Keep the artwork
// intact and align that aperture with the avatar; all chat renderers share this.
export const ANNIVERSARY_FRAME_STYLE = {
  avatarDecoration: ANNIVERSARY_FRAME_URL,
  avatarDecorationX: 53.9,
  avatarDecorationY: 52.2,
  avatarDecorationScale: 1.6,
  avatarDecorationRotate: 0,
} satisfies Partial<BubbleStyle>;

export function avatarDecorationImageStyle(style: Partial<BubbleStyle>, size: number): CSSProperties {
  return {
    left: `${style.avatarDecorationX ?? 50}%`,
    top: `${style.avatarDecorationY ?? 50}%`,
    width: `${size * (style.avatarDecorationScale ?? 1)}px`,
    height: 'auto',
    transform: `translate(-50%, -50%) rotate(${style.avatarDecorationRotate ?? 0}deg)`,
  };
}

export function isAnniversaryFrame(value?: string): boolean {
  return value === ANNIVERSARY_FRAME_URL;
}
