import { expect, it } from 'vitest';
import { normalizeCompanionStartupPerformance } from './companionStartup';

it('keeps the authored focus pose but holds the head centered and the gaze on the viewer', () => {
  const performance = normalizeCompanionStartupPerformance({
    emotion: 'calm',
    gesture: 'tilt',
    gaze: 'left',
    intensity: 0.72,
    precision: { headX: 0.18, headZ: -0.12, eyeX: 0, overshoot: 0.11, settleMs: 1080 },
  });

  expect(performance.gaze).toBe('viewer');
  expect(performance.gesture).toBe('tilt');
  expect(performance.precision).toMatchObject({
    lockAutonomy: true,
    lockHead: true,
    headX: 0,
    headY: 0,
    headZ: 0,
    eyeX: 0,
    overshoot: 0.11,
    settleMs: 1080,
  });
});
