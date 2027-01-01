// All scene coordinates use a 400-unit stage.
export function createMotion(layerPainter, hideFace = false, wearingSleepCap = false) {
  const canvas = () => Object.assign(document.createElement('canvas'), { width: 800, height: 800 });
  const tau = Math.PI * 2,
    sin = Math.sin,
    cos = Math.cos;
  const ramp = (t, l, r) => {
    const u = Math.min(1, Math.max(0, (t - l) / (r - l)));
    return u * u * (3 - 2 * u);
  };
  const wave = (t, l, a, b, r) => ramp(t, l, a) * (1 - ramp(t, b, r));
  // Each track is [beat, travel x/y, camera, head tilt, nod, horizontal look].
  const tracks = [
    [
      [0, 0, 4, 1, -3, 0, 0],
      [0.17, -4, 12, 0.97, 4, 6, -2],
      [0.27, -1, 5, 1, -4, 0, 0],
      [0.43, 3, 17, 0.99, -11, 6, 3],
      [0.5, 8, 35, 0.94, -26, 15, 6],
      [0.56, 5, 15, 1, -15, 4, 4],
      [0.63, 6, 21, 0.99, -19, 8, 4],
      [0.78, 6, 24, 0.98, -20, 9, 5],
      [0.84, -4, -12, 1.05, 6, -5, -3],
      [0.91, 2, 6, 0.99, -5, 2, 0],
      [1, 0, 4, 1, -3, 0, 0],
    ],
    [
      [0, 0, 4, 1, 0, 0, 0],
      [0.12, -3, 24, 0.91, 6, 8, -3],
      [0.23, -15, -4, 1.02, -19, -4, 0],
      [0.34, -8, 7, 0.99, -13, 1, 0],
      [0.45, -9, 9, 0.98, -13, 4, 0],
      [0.55, 14, -4, 1.035, 21, -4, 0],
      [0.64, 9, 5, 1, 15, 2, 0],
      [0.8, 9, 4, 1, 16, 1, 0],
      [0.91, -2, 10, 0.98, -4, 2, 0],
      [1, 0, 4, 1, 0, 0, 0],
    ],
    [
      [0, 0, 2, 0.99, 0, 0, 0],
      [0.1, 1, 17, 0.94, 6, 9, -1],
      [0.19, 0, -3, 1.095, -7, -7, 1],
      [0.23, 0, -3, 1.095, -7, -7, 1],
      [0.34, 0, 25, 0.89, 7, 8, 0],
      [0.44, 0, 10, 0.96, -5, 1, 0],
      [0.73, 0, 22, 0.9, 1, 7, 0],
      [0.83, 0, 31, 0.87, -2, 8, 0],
      [0.94, 0, -3, 1.01, 2, -1, 0],
      [1, 0, 2, 0.99, 0, 0, 0],
    ],
    [
      [0, -3, 8, 1, 2, 0, -2],
      [0.12, -5, 9, 1, 4, 2, -3],
      [0.25, 8, 5, 1, -10, -1, 4],
      [0.32, 6, 6, 1, -7, 1, 3],
      [0.4, 6, 6, 1, -8, 0, 4],
      [0.51, 3, 5, 1, -4, 2, 2],
      [0.57, 3, 5, 1, -4, 2, 2],
      [0.64, 0, 14, 1, 3, 9, 0],
      [0.69, -1, 5, 1, 0, 0, 0],
      [0.76, 0, 10, 1, 3, 6, 0],
      [0.84, 0, 6, 1, 1, 1, 0],
      [1, -3, 8, 1, 2, 0, -2],
    ],
    [
      [0, 0, 8, 0.98, -4, 1, 0],
      [0.12, 0, -3, 1.02, 4, -6, 0],
      [0.21, 0, 24, 0.93, -10, 9, -5],
      [0.3, 3, -4, 1.04, 6, -5, 4],
      [0.39, 0, 25, 0.93, -8, 10, -2],
      [0.49, 0, -6, 1.025, 6, -4, 3],
      [0.59, 0, 16, 0.98, 11, 5, 5],
      [0.71, -4, 8, 1.01, -10, 3, -4],
      [0.8, -2, 22, 0.96, -6, 7, -2],
      [0.92, 0, 4, 0.99, -2, -1, 0],
      [1, 0, 8, 0.98, -4, 1, 0],
    ],
    [
      [0, 0, 5, 1, 0, 0, 0],
      [0.1, 0, 25, 0.91, 3, 6, 0],
      [0.21, 0, -8, 1.025, -5, -6, 0],
      [0.335, 0, 4, 0.99, 4, 2, 0],
      [0.43, 0, 26, 0.9, 1, 10, 0],
      [0.52, 0, -4, 1.075, -6, -7, 0],
      [0.56, 0, -4, 1.075, -6, -7, 0],
      [0.64, 0, 10, 1, 4, 3, 0],
      [0.73, 0, 0, 1.04, -3, -2, 0],
      [0.88, 0, 5, 1, 1, 0, 0],
      [1, 0, 5, 1, 0, 0, 0],
    ],
    [
      [0, 3, 2, 1, 4, 1, 0],
      [0.13, 7, 2, 0.98, -5, -4, 4],
      [0.28, -3, 22, 0.98, 17, 7, -5],
      [0.37, -4, 10, 1.01, 11, 2, -6],
      [0.51, -5, 15, 1, 19, 6, -8],
      [0.64, -3, 9, 1.01, 8, 1, 2],
      [0.77, -4, 15, 1, 17, 5, -6],
      [0.89, -2, 12, 1, 12, 4, -3],
      [1, 3, 2, 1, 4, 1, 0],
    ],
    [
      [0, 0, 6, 1, 0, 0, 0],
      [0.11, -1, 9, 1, -2, 3, 0],
      [0.28, 5, 0, 1, 10, -3, 3],
      [0.4, 4, 3, 1, 7, 0, 2],
      [0.61, 4, 1, 1, 8, -1, 2],
      [0.78, 3, 3, 1, 6, 0, 1],
      [0.94, 0, 6, 1, 0, 0, 0],
      [1, 0, 6, 1, 0, 0, 0],
    ],
    [
      [0, 0, 8, 0.99, 3, 2, 1],
      [0.145, -5, 29, 0.94, 12, 8, -4],
      [0.26, 0, -9, 1.03, -6, -4, 2],
      [0.35, 3, 22, 1, -5, 11, 4],
      [0.43, 3, -4, 1.04, 4, -3, 2],
      [0.52, -4, 19, 0.97, 9, 7, -4],
      [0.61, 1, -7, 1.04, -4, -5, 1],
      [0.7, 3, 20, 0.99, -6, 10, 4],
      [0.8, 0, 1, 1.02, 4, 0, 0],
      [0.89, 2, 14, 0.99, -4, 6, 0],
      [1, 0, 8, 0.99, 3, 2, 1],
    ],
    [
      [0, 0, 4, 1, 0, 0, 0],
      [0.12, -6, 27, 0.9, 9, 8, -5],
      [0.23, 3, -6, 1.04, -12, -3, 3],
      [0.36, 3, 9, 1, -6, 3, 2],
      [0.48, 4, 21, 0.98, -13, 9, 6],
      [0.57, -4, -5, 1.045, 11, -5, -3],
      [0.67, -2, 7, 0.995, 7, 2, -3],
      [0.775, -3, 0, 1.035, 10, -2, -3],
      [0.89, -2, 9, 0.99, 4, 1, 0],
      [1, 0, 4, 1, 0, 0, 0],
    ],
  ];
  function sample(s, t) {
    const keys = tracks[s];
    const i = keys.findIndex((k) => k[0] >= t);
    if (i < 1) return keys[0].slice(1);
    const from = keys[i - 1],
      to = keys[i],
      u = ramp(t, from[0], to[0]);
    return from.slice(1).map((v, j) => v + (to[j + 1] - v) * u);
  }
  const work = canvas(),
    c = work.getContext('2d');
  const paint = layerPainter(c);
  const draw = (s, t) => {
    const B = (...args) => wave(t, ...args);
    const R = (l, r) => ramp(t, l, r);
    const [tx, ty, , roll, drop, gazeX] = sample(s, t);
    const prev = sample(s, (t + 0.95) % 1);
    const panic = s === 2 ? B(0.3, 0.39, 0.72, 0.86) : 0;
    const tilt = 0.43;
    const x = gazeX + 6 * panic * sin(tau * t * 9),
      a = tilt * (roll + 4 * panic * sin(tau * t * 8)),
      y = drop * 0.78;
    const lag = prev[3] * tilt - a;
    const dy = 0.45 * (prev[1] - ty);
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.clearRect(0, 0, 800, 800);
    c.setTransform(2, 0, 0, 2, 0, 0);
    const frameScale = [1, 0.948, 1, 1, 1, 1, 0.96, 1, 0.975, 1][s];
    const rise = s === 6 ? 21 : 0;
    // The wardrobe nightcap's pompom swings farther right on the first nod.
    const centerX = s === 6 && wearingSleepCap ? 192 : 200;
    c.translate(centerX + tx, 212 + ty * 0.4 - rise);
    c.scale(frameScale, frameScale);
    c.translate(-196, -192);
    function around(x, y, angle, px, py, fn, scale = 1, sy = scale) {
      c.save();
      c.translate(px + x, py + y);
      c.rotate((angle * Math.PI) / 180);
      c.scale(scale, sy);
      c.translate(-px, -py);
      fn();
      c.restore();
    }
    const pos = (id, dx = 0, dy = 0, ang = 0, px = 196, py = 277, sc = 1) =>
      around(dx, dy, ang, px, py, () => paint(id), sc);
    function flash(cx, cy, r, size, color = '#ffca70') {
      if (size < 0.02) return;
      around(
        0,
        0,
        r,
        cx,
        cy,
        () => {
          c.translate(cx, cy);
          c.beginPath();
          c.moveTo(0, -1);
          c.quadraticCurveTo(0.13, -0.13, 0.72, 0);
          c.quadraticCurveTo(0.13, 0.13, 0, 1);
          c.quadraticCurveTo(-0.12, 0.12, -0.72, 0);
          c.quadraticCurveTo(-0.12, -0.12, 0, -1);
          c.fillStyle = color;
          c.lineWidth = 0.24;
          c.strokeStyle = 'white';
          c.stroke();
          c.fill();
        },
        size,
      );
    }
    function sparks(cx, cy, ang, u, col) {
      if (u <= 0 || u >= 1) return;
      for (let i = -1; i < 2; i++) {
        const r = 10 + u * 31;
        around(0, 0, ang + i * 32, cx, cy, () => {
          c.beginPath();
          c.lineWidth = 6 * sin(Math.PI * u);
          c.lineCap = 'round';
          c.strokeStyle = col;
          c.moveTo(cx + r, cy);
          c.lineTo(cx + r + (i ? 11 : 21) * sin(Math.PI * u), cy);
          c.stroke();
        });
      }
    }
    const head = (fn) => around(x, y, a, 196, 190, fn);
    pos('coatBack', x * 0.31, y * 0.3, a * 0.33, 196, 300);
    head(() => {
      paint('hatBack');
      pos('back2', 0, 0.13 * dy, 0.35 * lag, 196, 207);
      paint(['clothesTail', 'back1', 'clothesCrown']);
      pos('tuft', 0, 0, lag * 1.45 - 0.76 * dy, 196, 56);
    });
    pos('torso', x * 0.31, y * 0.3, a * 0.33, 196, 300);
    const nativeEyes = s === 3 || s === 5;
    function expression() {
      if (nativeEyes) {
        const glance = s === 3 ? -4 + 9 * B(0.07, 0.124, 0.575, 0.69) : 0;
        const blink = s === 3 ? B(0.58, 0.619, 0.635, 0.68) : B(0.405, 0.46, 0.47, 0.51);
        pos('brows', 0, -4 * B(0.15, 0.25, 0.55, 0.71));
        around(
          0,
          0,
          0,
          196,
          237,
          () => {
            paint('eyes');
            paint('sclera');
            pos('iris', glance);
            paint('lid');
            pos('glint', glance);
          },
          1,
          1 - 0.92 * blink,
        );
        paint(s === 5 ? 90 : 'mouth');
      } else if (s === 0) {
        pos(['sl', 'sr'], 0, -7);
        pos('sm', 3, 4);
      } else if (s === 4) {
        pos('weep', 0, 4);
        paint('mouth');
      } else if (s === 7) {
        pos('morningEyes', 0, 5);
        paint('mouth');
      } else pos([0, 155, 135, 0, 0, 0, 70, 0, 34, 13][s], 0, [0, 5, 2, 0, 0, 0, 4, 0, 2, 3][s]);
    }
    head(() => {
      paint('skin');
      if (!hideFace) expression();
      paint(['clothesEyes', 'clothesNose']);
      pos('earhair', 0, dy * 0.1, 0.29 * lag, 196, 187);
      paint('clothesSide');
      pos('fronthair', 0, dy * 0.14 - (nativeEyes ? 0 : s === 7 ? 13 : s === 6 ? 12 : 9), lag * 0.21, 196, 117);
      paint('clothesFringe');
      paint(['faceWear', 'hat']);
    });
    if (s === 0) {
      const catchUp = B(0.365, 0.512, 0.78, 0.88),
        snap = B(0.784, 0.85, 0.865, 0.955);
      pos(168, -2 + 17 * catchUp + 12 * snap, 2 - 8 * catchUp + 7 * snap, -9 * catchUp, 240, 296);
      sparks(305, 144, -25, R(0.79, 0.98), '#ffc36b');
    } else if (s === 1) {
      const swap = B(0.455, 0.57, 0.78, 0.92),
        palm = B(0.125, 0.25, 0.78, 0.91);
      pos(154, 23 * palm, -9 * palm - 32 * swap, 0, 224, 302, 1 + 0.1 * swap);
      pos(153, -17 * palm, -38 * palm + 31 * swap, 0, 170, 291, 1 + 0.1 * palm);
      const q = B(0.13, 0.234, 0.82, 0.95);
      if (q > 0)
        pos(
          [152, 151],
          -6 * swap,
          -14 * q + 7 * swap,
          -14 * q + 24 * swap,
          299,
          122,
          q * (1 + 0.28 * B(0.18, 0.23, 0.25, 0.34) + 0.18 * B(0.48, 0.56, 0.58, 0.66)),
        );
      sparks(102, 131, -136, R(0.45, 0.72), '#eaa37e');
    } else if (s === 2) {
      const hands = B(0.135, 0.212, 0.71, 0.91),
        fret = sin(tau * t * 8) * panic;
      pos(136, -18 * hands + 8 * fret, -71 * hands - 9 * fret);
      pos(138, 19 * hands + 6 * fret, -67 * hands + 10 * fret);
      if (!hideFace) head(() => {
        for (let i = 0; i < 6; i++) {
          const drift = B(0.18 + 0.045 * i, 0.6 + 0.04 * i, 0.83, 0.98);
          pos('s' + i, (i % 2 ? 1 : -1) * drift * 6, i === 5 ? 0 : drift * 22);
        }
      });
      sparks(93, 118, -140, R(0.13, 0.38), '#82b9db');
      sparks(296, 117, -40, R(0.13, 0.38), '#82b9db');
    } else if (s === 3) {
      const inhale = B(0.31, 0.425, 0.555, 0.63),
        bite = B(0.53, 0.61, 0.63, 0.7) + 0.52 * B(0.69, 0.755, 0.76, 0.82);
      pos(
        [122, 120, 121],
        8 * inhale - 6 * bite,
        11 - 22 * inhale - 12 * bite,
        -8 * inhale + 9 * bite,
        196,
        287,
        1 + 0.18 * inhale,
      );
      flash(302, 178, 15, 16 * B(0.218, 0.28, 0.32, 0.43));
      for (let k = 0; k < 2; k++) sparks(k ? 275 : 117, 270, k ? 20 : 160, R(0.535, 0.72), '#ef9093');
    } else if (s === 4) {
      const wipe = B(0.37, 0.52, 0.73, 0.86),
        swipe = B(0.52, 0.685, 0.72, 0.83);
      // The bead follows the outer corner until release, then falls in screen space.
      function tear(sign) {
        const u = (2 * t + (sign === 1 ? 0.11 : 0.57)) % 1;
        const fall = Math.max(0, (u - 0.25) / 0.75);
        const released = (t - 0.5 * Math.max(0, u - 0.25) + 1) % 1;
        const [sx, sy, , tiltAtDrop, nod, look] = sample(s, released);
        const angle = (tiltAtDrop * tilt * Math.PI) / 180;
        const dx = sign * 58,
          dy = 56;
        const beadX =
          196 + sx - tx + look + dx * cos(angle) - dy * sin(angle) + sign * (9 * fall + 11 * fall * fall);
        const beadY =
          193 +
          0.4 * (sy - ty) +
          0.78 * nod +
          dx * sin(angle) +
          dy * cos(angle) +
          9 * ramp(u, 0, 0.25) +
          51 * fall +
          46 * fall * fall;
        const size = (0.22 + 0.78 * ramp(u, 0, 0.3)) * (1 - 0.35 * ramp(u, 0.77, 1));
        c.save();
        c.globalAlpha = wave(u, 0, 0.12, 0.78, 1);
        c.translate(beadX, beadY);
        c.rotate(-sign * (0.12 + 0.19 * sin(Math.PI * fall)));
        c.scale(sign * size, size * (0.48 + 0.42 * ramp(u, 0.16, 0.58)));
        c.translate(-262, -285);
        paint('dropR');
        c.restore();
      }
      if (!hideFace) {
        tear(-1);
        tear(1);
      }
      pos(105, -11 * wipe, -26 * B(0.095, 0.19, 0.24, 0.31) - 27 * B(0.29, 0.38, 0.41, 0.49));
      pos([107, 106], 14 * wipe - 40 * swipe, 14 - 42 * wipe + 7 * swipe, -12 * wipe + 21 * swipe, 216, 272);
    } else if (s === 5) {
      const meet = B(0.012, 0.11, 0.397, 0.545),
        trace = R(0.112, 0.413),
        pulse = B(0.424, 0.51, 0.555, 0.654) + 0.48 * B(0.64, 0.71, 0.72, 0.79);
      const theta = Math.PI * trace;
      c.save();
      c.globalAlpha = 1 - R(0.8, 0.95);
      if (trace > 0) {
        c.beginPath();
        c.moveTo(196, 268);
        c.arc(196, 268, 142, -Math.PI / 2 - theta, -Math.PI / 2 + theta);
        c.closePath();
        c.clip();
        pos(88, 0, -4 * pulse, 0, 196, 277, 1 + 0.38 * pulse);
      }
      c.restore();
      for (const side of [-1, 1]) {
        const xr = side * (74 * (1 - meet) + meet * (22 + 52 * sin(theta)) + 34 * pulse);
        const yr = 276 + meet * (-21 - 17 * sin(theta * 1.87) + 40 * trace) - 25 * pulse;
        pos(side === -1 ? 86 : 87, 196 + xr - (side === -1 ? 119 : 270), yr - (side === -1 ? 274 : 276));
        const flight = R(0.435, 0.87);
        if (flight > 0 && flight < 1)
          pos(
            88,
            side * (64 + 57 * flight),
            -38 - 169 * flight,
            side * (16 + flight * 12),
            196,
            279,
            0.34 * Math.sin(Math.PI * flight) ** 0.52,
          );
        flash(196 + side * 139, 188 - 51 * flight, side * 15, 17 * B(0.51, 0.62, 0.67, 0.84), '#ff9bb0');
      }
    } else if (s === 6) {
      const pull = B(0.07, 0.24, 0.8, 0.97),
        snug = sin((t - 0.24) * tau * 3) * B(0.22, 0.33, 0.72, 0.88);
      pos(
        [73, 71, 72],
        7 - 8 * pull - 9 * snug,
        21 - 13 * pull + 4 * snug,
        6 * pull - 4 * snug,
        171,
        296,
        1 + 0.02 * pull,
      );
      if (!wearingSleepCap) head(() => {
        paint([69, 67]);
        pos(68, 0, 0.41 * dy, lag * 1.35, 304, 135);
      });
    } else if (s === 7) {
      const lift = B(0.06, 0.26, 0.73, 0.965);
      const swing = B(0.24, 0.36, 0.38, 0.5) + 0.78 * B(0.49, 0.605, 0.62, 0.746);
      const angle = ((-16 + 38 * swing) * Math.PI) / 180;
      const handX = 117 * (1 - lift) + (78 + 68 * sin(angle)) * lift - 15 * sin(Math.PI * lift);
      const handY = 288 * (1 - lift) + (263 - 68 * cos(angle)) * lift;
      pos(52, handX - 80, handY - 166, (angle * 180) / Math.PI, 80, 166, 1 + 0.13 * lift);
      head(() => pos('rh', -6, -10 - 6 * lift, 0, 280, 293, 1.02));
      const sun = B(0.085, 0.295, 0.75, 0.96);
      pos('sun', 6 * sun, 4 - 21 * sun, 16 * sun, 288, 139, 0.73 + 0.3 * sun + 0.08 * B(0.18, 0.27, 0.285, 0.38));
      flash(120, 121, 8, 14 * B(0.19, 0.285, 0.31, 0.44));
      flash(327, 187, -8, 11 * B(0.45, 0.56, 0.59, 0.71));
    } else if (s === 8) {
      const pick = B(0.01, 0.135, 0.16, 0.26) + B(0.4, 0.514, 0.545, 0.63);
      const eat = B(0.14, 0.268, 0.323, 0.421) + B(0.52, 0.63, 0.68, 0.8);
      pos([32, 31], 8 * pick, -16 * eat + 11 * pick, -5 * eat, 170, 290, 1 + 0.06 * eat);
      pos([35, 33, 30], -44 * pick - 21 * eat, 8 * pick - 13 * eat, -19 * pick + 9 * eat, 252, 301);
      for (const start of [0.29, 0.64]) sparks(278, 238, -18, R(start, start + 0.19), '#ffc471');
    } else {
      const dish = B(0.085, 0.23, 0.625, 0.91),
        bite = B(0.303, 0.456, 0.505, 0.6);
      pos(
        [12, 11, 9, 8],
        16 - 16 * dish - 44 * bite,
        14 - 25 * dish + 3 * bite,
        -6 * dish + 11 * bite,
        255,
        297,
        1 + 0.14 * dish,
      );
      const song = B(0.46, 0.59, 0.778, 0.96);
      if (song > 0) pos(6, 8 + 8 * song, -32 * song + 9 * sin(3 * tau * t), 18 * song, 288, 135, song * 1.12);
      flash(94, 177, -15, 18 * B(0.49, 0.58, 0.61, 0.78));
      flash(134, 132, 12, 12 * B(0.56, 0.67, 0.69, 0.84));
    }
    if (s === 0 || s === 6) {
      c.save();
      c.setTransform(2, 0, 0, 2, 0, 0);
      c.translate(s === 0 ? 239 : 27, s === 0 ? 33 : 31);
      [0, 1, 2].forEach((i) => {
        const phase = tau * (t - 0.105 * i);
        const lift = (1 - cos(phase)) * 0.5;
        const cx = [27, 62, 110][i],
          cy = [59, 50, 35][i];
        around(1.5 * sin(phase), -9 * lift, 2 * sin(phase), cx, cy, () => paint('sleep' + i), 0.91 + 0.13 * lift);
      });
      c.restore();
    }
    return work;
  };
  return draw;
}
