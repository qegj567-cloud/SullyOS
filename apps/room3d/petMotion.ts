import type { Object3D } from 'three';

interface PetAction {
  kind: string;
  phase: number;
  path: unknown[];
  external?: boolean;
}

// Angular speed and lift in room units. Movement never changes the saved floor position.
const strides: Record<string, [number, number]> = {
  pet_rabbit: [7, .22],
  pet_mouse: [15, .048],
  pet_fawn: [7.8, .15],
  pet_dino: [6.8, .063],
  pet_star_slime: [6.2, .2],
};
const defaultStride = [9, .18];

export function applyPetMotion(
  visual: Object3D, tail: Object3D | undefined, assetId: string, action: PetAction | undefined, animate: boolean,
) {
  const kind = action?.kind;
  const t = action?.phase || 0;
  const walking = animate && !!action?.path.length;
  const resting = kind === 'sleep' || kind === 'rest';
  const eating = kind === 'eat' || kind === 'feed';
  const playing = kind === 'play' || kind === 'pet' || kind === 'attention';
  const [speed, lift] = strides[assetId] || defaultStride;
  const wave = walking ? Math.sin(t * speed) : 0;
  const hop = Math.abs(wave);
  let y = lift * hop + (animate && kind === 'play' && !action?.external ? Math.abs(Math.sin(t * 6)) * .12 : 0);
  let roll = animate && playing && !action?.external ? Math.sin(t * 7) * .1 : 0;
  let pitch = animate && eating ? .13 + Math.sin(t * 7) * .09 : 0;
  let yaw = 0;
  let stretch = resting ? .97 : 1 + hop * .07;

  if (assetId === 'pet_goldfish') {
    const afloat = (!resting || !!action?.path.length) && kind !== 'carry';
    const swim = animate && afloat && !action?.external;
    const beat = swim ? Math.sin(t * Math.PI * (walking ? 3 : 1.5)) : 0;
    y = afloat ? .105 : 0;
    if (swim) {
      y += Math.sin(t * Math.PI) * (playing ? .066 : .035);
      yaw = beat * (walking ? .115 : .055);
      if (!eating) pitch = -Math.cos(t * Math.PI) * .043;
    }
    if (tail) tail.rotation.y = -beat * (walking ? .46 : .27);
    stretch = 1;
  } else if (assetId === 'pet_star_slime' && (walking || (animate && kind === 'play' && !action?.external))) {
    // Compress against the ground before springing up, conserving volume throughout.
    const bounce = Math.abs(Math.sin(t * speed));
    const air = Math.max(0, (bounce - .26) / .74);
    y = lift * air;
    stretch = 1 + Math.min(1, t * 15) * (.14 * Math.sin(Math.PI * air) - .18 * Math.max(0, 1 - bounce / .36));
  } else if (assetId === 'pet_dino' && walking) {
    roll = wave * .09;
    pitch -= hop * .045;
  } else if ((assetId === 'pet_fawn' || assetId === 'pet_rabbit') && walking && !eating) {
    pitch = -Math.sin(t * speed * 2) * (assetId === 'pet_fawn' ? .068 : .1);
  }

  const width = .75 / Math.sqrt(stretch);
  visual.position.y = y;
  visual.rotation.set(pitch, yaw, roll);
  visual.scale.set(width, .75 * stretch, width);
}
