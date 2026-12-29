import type { CompanionStartupSettings } from '../types';
import type { AvatarPerformanceDirection, AvatarPerformancePrecision } from './avatarPerformance';

export const DEFAULT_COMPANION_STARTUP_PERFORMANCE: AvatarPerformanceDirection = {
  emotion: 'calm',
  gesture: 'talk',
  camera: 'medium',
  gaze: 'viewer',
  intensity: 0.66,
  precision: {
    lockAutonomy: true,
    lockHead: true,
    headX: 0,
    headY: 0,
    headZ: 0,
    eyeX: 0,
    eyeY: 0,
    bodyX: 0.02,
    bodyY: 0,
    bodyZ: -0.02,
    overshoot: 0.08,
    settleMs: 920,
  },
};

const clamp = (value: unknown, fallback: number, min: number, max: number): number => {
  const parsed = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(parsed) ? Math.max(min, Math.min(max, parsed)) : fallback;
};

export const normalizeCompanionStartupPerformance = (
  direction?: Partial<AvatarPerformanceDirection> | CompanionStartupSettings['performance'],
  rawPrecision?: Partial<AvatarPerformancePrecision>,
): AvatarPerformanceDirection => {
  const defaults = DEFAULT_COMPANION_STARTUP_PERFORMANCE;
  const sourcePrecision = rawPrecision || direction?.precision || {};
  const defaultPrecision = defaults.precision!;
  return {
    ...defaults,
    ...(direction || {}),
    gaze: 'viewer',
    intensity: clamp(direction?.intensity, defaults.intensity, 0.2, 1),
    faces: direction?.faces?.slice(0, 4),
    modelActions: direction?.modelActions?.slice(0, 2),
    precision: {
      lockAutonomy: true,
      lockHead: true,
      // Startup speech is a hard centered-head phase. Saved legacy angles and
      // shake/tilt gestures must never reintroduce movement before the line ends.
      headX: 0,
      headY: 0,
      headZ: 0,
      eyeX: clamp(sourcePrecision.eyeX, 0, -1, 1),
      eyeY: clamp(sourcePrecision.eyeY, 0, -1, 1),
      bodyX: clamp(sourcePrecision.bodyX, defaultPrecision.bodyX || 0, -1, 1),
      bodyY: clamp(sourcePrecision.bodyY, defaultPrecision.bodyY || 0, -1, 1),
      bodyZ: clamp(sourcePrecision.bodyZ, defaultPrecision.bodyZ || 0, -1, 1),
      overshoot: clamp(sourcePrecision.overshoot, defaultPrecision.overshoot || 0.08, 0, 0.2),
      settleMs: clamp(sourcePrecision.settleMs, defaultPrecision.settleMs || 920, 320, 2400),
    },
  };
};
