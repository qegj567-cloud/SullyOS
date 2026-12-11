import type { AvatarTouchRegion, CompanionTouchZone } from '../types';

export const AVATAR_TOUCH_PARTS = ['hair', 'head', 'face', 'shoulder', 'arm', 'hand', 'chest', 'waist', 'body', 'other'] as const;
export type AvatarTouchPart = typeof AVATAR_TOUCH_PARTS[number];

export function zoneForTouchPart(part: AvatarTouchPart): CompanionTouchZone {
  if (part === 'hair' || part === 'head') return 'head';
  if (part === 'face') return 'face';
  if (part === 'hand' || part === 'arm') return 'hand';
  if (part === 'shoulder' || part === 'chest' || part === 'waist' || part === 'body') return 'body';
  return 'other';
}

export const AVATAR_TOUCH_ZONES = ['head', 'face', 'hand', 'body', 'other'] as const;
export type AvatarTouchZone = typeof AVATAR_TOUCH_ZONES[number];
export const partForTouchZone = (zone: AvatarTouchZone): AvatarTouchPart => {
  if (zone === 'head') return 'head';
  if (zone === 'face') return 'face';
  if (zone === 'hand') return 'hand';
  if (zone === 'body') return 'body';
  return 'other';
};

/**
 * Resolve user-authored model-local ellipses. Smaller overlapping regions win,
 * so a face ellipse can safely sit inside a larger head ellipse.
 */
export const resolveAvatarTouchRegion = (
  regions: AvatarTouchRegion[] | undefined,
  normalizedX: number,
  normalizedY: number,
): { zone: AvatarTouchZone; part: AvatarTouchPart; regionId: string } | null => {
  if (!Array.isArray(regions) || !Number.isFinite(normalizedX) || !Number.isFinite(normalizedY)) return null;
  let hit: AvatarTouchRegion | undefined;
  let smallest = Infinity;
  for (const region of regions) {
    if (!region || !AVATAR_TOUCH_ZONES.includes(region.zone) || !Number.isFinite(region.x) || !Number.isFinite(region.y) ||
        !Number.isFinite(region.width) || !Number.isFinite(region.height) ||
        region.width <= 0 || region.height <= 0) continue;
    const area = region.width * region.height;
    if (area >= smallest) continue;
    const dx = (normalizedX - region.x) / (region.width / 2);
    const dy = (normalizedY - region.y) / (region.height / 2);
    if (dx * dx + dy * dy <= 1) {
      hit = region;
      smallest = area;
    }
  }
  if (!hit) return null;
  const part = hit.part && AVATAR_TOUCH_PARTS.includes(hit.part) && zoneForTouchPart(hit.part) === hit.zone
    ? hit.part : partForTouchZone(hit.zone);
  return { zone: hit.zone, part, regionId: hit.id };
};

const geometricTouchPart = (fallbackY: number, fallbackX: number): AvatarTouchPart => {
  const x = Math.max(0, Math.min(1, fallbackX));
  const y = Math.max(0, Math.min(1, fallbackY));
  if (y < 0.14) return 'hair';
  if (y < 0.34) return x > 0.22 && x < 0.78 ? 'face' : 'hair';
  if (y < 0.5) {
    if (x < 0.18 || x > 0.82) return 'arm';
    if (x < 0.4 || x > 0.6) return 'shoulder';
    return 'chest';
  }
  if (y < 0.72) return x < 0.25 || x > 0.75 ? 'arm' : 'chest';
  if (y < 0.9) return 'waist';
  return 'other';
};

export const resolveAvatarTouchTarget = (
  rawAreas: string[],
  fallbackY?: number,
  fallbackX?: number,
): { zone: AvatarTouchZone; part: AvatarTouchPart } => {
  const value = rawAreas.join(' ').toLowerCase();
  const precisePart = /(face|cheek|mouth|eye|nose|lip|脸|面|頬|顏|眼|嘴|鼻)/i.test(value) ? 'face'
    : /(hair|bang|fringe|ahoge|髪|发|髮|刘海|瀏海)/i.test(value) ? 'hair'
      : /(hand|finger|palm|wrist|手|指|掌|腕)/i.test(value) ? 'hand'
        : /(forearm|upperarm|lowerarm|arm|sleeve|elbow|手臂|胳膊|臂|袖|肘)/i.test(value) ? 'arm'
          : /(shoulder|clavicle|肩|锁骨|鎖骨)/i.test(value) ? 'shoulder'
            : /(chest|bust|breast|胸)/i.test(value) ? 'chest'
              : /(waist|hip|pelvis|腰|胯|臀)/i.test(value) ? 'waist'
                : null;
  if (precisePart) return { zone: zoneForTouchPart(precisePart), part: precisePart };

  const hasGeometry = Number.isFinite(fallbackY) && Number.isFinite(fallbackX);
  const genericHead = /(head|hat|ear|头|頭|帽|耳)/i.test(value);
  const genericBody = /(body|torso|身体|身體|躯干|軀幹)/i.test(value);
  if (hasGeometry) {
    const part = geometricTouchPart(fallbackY!, fallbackX!);
    return { zone: zoneForTouchPart(part), part };
  }
  if (genericHead) return { zone: 'head', part: 'head' };
  if (genericBody) return { zone: 'body', part: 'body' };
  return { zone: 'other', part: 'other' };
};

export const normalizeAvatarTouchZone = (
  rawAreas: string[],
  fallbackY?: number,
  fallbackX?: number,
): AvatarTouchZone => resolveAvatarTouchTarget(rawAreas, fallbackY, fallbackX).zone;
