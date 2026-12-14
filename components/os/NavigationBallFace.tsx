import React, { useState } from 'react';
import type { NavigationBallAppearance } from '../../utils/navigationBallAppearance';
import './NavigationBall.css';

// Keep the ring visible on light colors, including white.
function needsDarkRing(color: string) {
  const [r, g, b] = [1, 3, 5].map(i => parseInt(color.slice(i, i + 2), 16));
  return r * 299 + g * 587 + b * 114 > 150000;
}

export default function NavigationBallFace({ color, image }: NavigationBallAppearance) {
  const [failed, setFailed] = useState<string>();
  return <span className="navigation-ball-face" aria-hidden="true"
    style={{ backgroundColor: color, color: color && needsDarkRing(color) ? '#23262b' : '#fff' }}>
    {image && failed !== image
      ? <img src={image} alt="" draggable={false} onError={() => setFailed(image)} />
      : <span />}
  </span>;
}
