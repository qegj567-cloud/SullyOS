import { drawDailySticker } from './dailyStickers.js';
// On the same 400-unit stage as the first set, in moreReactions order.
export function createExtraMotion(layerPainter, tone, hideFace = false, hideEffects = hideFace, hideEyes = hideFace) {
  const work = document.createElement('canvas');
  work.width = work.height = 400;
  const c = work.getContext('2d');
  const paint = layerPainter(c);
  const tau = Math.PI * 2,
    sin = Math.sin,
    cos = Math.cos;
  const ramp = (t, l, r) => {
    const u = Math.min(1, Math.max(0, (t - l) / (r - l)));
    return u * u * (3 - 2 * u);
  };
  const wave = (t, l, a, b, r) => ramp(t, l, a) * (1 - ramp(t, b, r));

  const beat = wave;
  const osc = (u) => Math.sin(tau * u);
  function deviceBeat(game, t) {
    const swipe =
      beat(t, 0.04, 0.155, 0.18, 0.31) +
      0.68 * beat(t, 0.34, 0.425, 0.44, 0.54) +
      0.87 * beat(t, 0.72, 0.8, 0.83, 0.96);
    const tap = beat(t, 0.53, 0.57, 0.585, 0.63) + beat(t, 0.615, 0.66, 0.67, 0.72);
    const bank =
      beat(t, 0.025, 0.17, 0.21, 0.35) -
      beat(t, 0.285, 0.425, 0.48, 0.635) +
      0.56 * beat(t, 0.63, 0.745, 0.78, 0.955);
    const hit = beat(t, 0.47, 0.54, 0.55, 0.65);
    const mash = osc(7 * t) * (0.45 + 0.55 * beat(t, 0.04, 0.19, 0.67, 0.95));
    const angle = game ? 11 * bank + 2.5 * mash : 7 + 3 * swipe - 2 * tap;
    const x = game ? 12 * bank : -8 + 2 * swipe;
    const y = game ? -5 - 6 * hit + 3 * mash : 2 - 5 * swipe + 2 * tap;
    const a = (angle * Math.PI) / 180;
    const grip = (u, v) => [x + u * Math.cos(a) - v * Math.sin(a), y + u * Math.sin(a) + v * Math.cos(a)];
    return {
      x,
      y,
      angle,
      right: game ? grip(79, 9 - 6 * mash) : grip(37 - 7 * tap, 21 - 37 * swipe - 12 * tap),
      left: game ? grip(-79, 9 + 6 * mash) : grip(-35, 18),
      head: game ? 5 * bank : -4 + 2 * swipe,
      gaze: game ? 3.4 * bank : -1.8 + 1.8 * swipe,
      down: game ? 3.2 + 0.6 * hit : 4 - 1.6 * swipe,
      lean: game ? 10 * bank : -3 * swipe,
      nod: game ? 3 + 1.5 * mash + 5 * hit : 7 + 3 * swipe + osc(2 * t),
    };
  }
  return (s, t) => {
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
    const P = t * tau,
      S = sin(P),
      C = cos(P),
      B = (...args) => wave(t, ...args),
      R = (a, b) => ramp(t, a, b),
      peak = (a, b, d) => B(a, b, b, d);
    const action = B(0.04, 0.28, 0.74, 0.97),
      pop = peak(0.19, 0.29, 0.41),
      rapid = sin(P * 3) * action;
    const slap = peak(0.21, 0.32, 0.47) + peak(0.54, 0.625, 0.82),
      wind = peak(0.03, 0.18, 0.32) + peak(0.41, 0.53, 0.625);
    const jolt = peak(0.32, 0.355, 0.42) + peak(0.625, 0.655, 0.73),
      drop = B(0.32, 0.57, 0.71, 0.99);
    const bonk = peak(0.06, 0.135, 0.255),
      spring = peak(0.165, 0.255, 0.36);
    const ache = B(0.18, 0.34, 0.72, 0.96),
      rub = sin(P * 5) * B(0.36, 0.45, 0.68, 0.81);
    const flinch = sin(7 * P) * B(0.115, 0.15, 0.25, 0.37);
    const clap = (1 - cos(4 * P)) * 0.5,
      roll = sin(P * 2) * action,
      fly = R(0.36, 0.815),
      offer = B(0.12, 0.42, 0.7, 0.94);
    const tap = sin(P * 6),
      sway = sin(P * 2);
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.clearRect(0, 0, 400, 400);
    const ink = '#281f2a',
      rose = '#f25876',
      cream = '#fff9ef',
      yellow = '#ffcd52',
      aqua = '#72d8ee',
      pink = '#ff98aa';
    const at = (x, y, a, k, fn) => {
      c.save();
      c.translate(x, y);
      c.rotate((a * Math.PI) / 180);
      c.scale(k, k);
      fn();
      c.restore();
    };
    function fill(d, col, line, w = 3) {
      const p = new Path2D(d);
      if (col) {
        c.fillStyle = col;
        c.fill(p);
      }
      if (line) {
        c.lineWidth = w;
        c.strokeStyle = line;
        c.stroke(p);
      }
    }
    function oval(x, y, r, h, col, a = 0) {
      c.beginPath();
      c.ellipse(x, y, r, h, a, 0, tau);
      c.fillStyle = col;
      c.fill();
    }
    function rect(x, y, w, h, r, col) {
      c.fillStyle = col;
      c.beginPath();
      c.roundRect(x, y, w, h, r);
      c.fill();
    }
    function line(d, color = ink, w = 5) {
      fill(d, null, color, w);
    }
    function heart(x, y, k, a = 0, col = rose) {
      if (k < 0.01) return;
      at(x, y, a, k, () => {
        fill('M0 21C-46 -8 -13 -32 0 -13C13 -32 46 -8 0 21Z', col);
        oval(-10, -8, 4.8, 2.4, '#fff9', -0.7);
      });
    }
    function star(x, y, k, a = 0, col = yellow) {
      if (k < 0.01) return;
      at(x, y, a, k, () =>
        fill('M0 -23Q3 -6 7 -6L21 -4Q7 4 9 9L13 21Q0 11 -3 15L-14 21Q-8 4 -12 2L-21 -5Q-5 -5 -5 -9Z', col),
      );
    }
    function paw(x, y, a = 0, k = 1) {
      pos(86, x - 119, y - 274, a, 119, 274, k);
    }
    function both(x, y, d = 0, sc = 1) {
      for (const i of [-1, 1]) paw(196 + i * x, y + i * d, i * 14, sc);
    }
    const pair = (fn) => {
      for (const i of [-1, 1]) fn(i);
    };
    c.lineCap = c.lineJoin = 'round';
    if (typeof s === 'string') {
      drawDailySticker(s, t, {
        c,
        hideFace,
        hideEffects,
        hideEyes,
        paint,
        at,
        around,
        pos,
        paw,
        both,
        pair,
        heart,
        star,
        oval,
        rect,
        fill,
        flash,
        sparks,
        B,
        R,
        P,
        S,
        C,
        peak,
      });
      return work;
    }
    // Two decisive side-to-side turns after raising the paddle.
    const turn = sin((t - 0.2) * Math.PI * 7) * B(0.17, 0.265, 0.68, 0.825);
    const game = s === 21,
      d = s >= 20 ? deviceBeat(game, t) : null;
    const dx =
      s >= 20
        ? d.lean
        : [
            -125 + 114 * action + 4 * pop,
            5 * jolt,
            10 * S + 19 * drop,
            5 * roll,
            -8 * bonk - 4 * ache + 3 * flinch,
            -21,
            -21 + 5 * turn,
            0,
            17 * S,
            -18 - 5 * action,
            0,
            7 * sway,
            -8 * action,
            0,
            0,
            -4,
            7 * sway,
            4 * tap,
            9 * action,
            7 * sway,
          ][s];
    const dy =
      s >= 20
        ? d.nod
        : [
            10 - 12 * action,
            19 * slap - 13 * wind,
            182 * drop,
            13 * action,
            9 + 29 * bonk - 8 * spring + 4 * peak(0.26, 0.35, 0.46) + 2 * rub,
            6 * rapid,
            4 + abs(turn),
            18 * action,
            8 * sway,
            6 + 9 * action,
            12 * sway * action,
            -6 + 2 * S,
            -9 * pop,
            8 - 13 * action,
            15 * wind - 8 * action,
            -12 * action,
            8 * clap,
            4 * abs(tap),
            8 - 11 * offer,
            8 * cos(2 * P),
          ][s];
    function abs(v) {
      return Math.abs(v);
    }
    const tilt =
      s >= 20
        ? d.head
        : [
            5 + 16 * action + 2 * pop,
            4 * roll,
            -8 * drop,
            7 * action,
            -5 * bonk + 3 * spring - 3 * ache + 1.2 * flinch,
            1 * S,
            -3 * turn,
            6 * action,
            8 * S,
            -2 - 3 * action,
            -3 * roll,
            -4 * sway,
            7 * action,
            4 * roll,
            3 * roll,
            -4 * action,
            4 * sway,
            4 * S,
            -6 * offer,
            6 * sway,
          ][s];
    const focus =
      s >= 20
        ? 0.98
        : [
            0.89, 0.94, 0.89, 0.99, 0.922, 0.975, 0.96, 0.94, 0.95, 0.91, 0.99, 0.99, 1, 0.98, 0.96, 0.95,
            0.98, 0.96, 0.98, 0.94,
          ][s];
    c.translate(200, 213);
    c.scale(focus, focus);
    c.translate(-196, -190);
    const hx = 196 + dx;
    const gaze =
      s >= 20
        ? d.gaze
        : [
            7 * action,
            0,
            -6 * action,
            6 * action,
            0,
            0,
            -4 * rapid,
            0,
            0,
            0,
            0,
            0,
            0,
            0,
            0,
            4 * action,
            0,
            4 * sway,
            5 * offer,
            0,
          ][s];
    const nod = s === 5 ? 4 * rapid : s === 1 ? 7 * slap : s === 4 ? 6 * bonk - 2 * spring : 0;
    const head = (fn) =>
      s === 6
        ? around(dx, dy + 5, tilt, 196, 278, fn)
        : s === 0
          ? fn()
          : around(dx, dy + nod, tilt, 196, 190, fn);
    const native = [0, 2, 3, 5, 9, 10, 13, 15, 17, 18, 20, 21].includes(s);
    if (s === 0 || s === 2) {
      c.save();
      c.beginPath();
      if (s === 0) c.rect(108, -15, 300, 390);
      else c.rect(6, -14, 380, 332);
      c.clip();
    }
    // Rotate the whole cut-out about the bottom of the shirt; the door and grips stay fixed.
    function portrait() {
      head(() => {
        paint(['hatBack', 'back2', 'clothesTail', 'back1', 'clothesCrown']);
        pos('tuft', 0, 0, tilt * -0.55 + 4 * sway, 196, 52);
      });
      if (s === 0) paint(['coatBack', 'torso']);
      else pos(['coatBack', 'torso'], dx, dy * 0.89 - (s === 6 ? 5 : 0), tilt * 0.32, 196, 287);
      function expression() {
        if (native) {
          const blink = s >= 20 ? 0 : B(0.71, 0.76, 0.78, 0.83);
          const lookY = s === 10 ? -3 : s === 9 ? 2 : s >= 20 ? d.down : 0;
          pos('brows', 0, -3 * action);
          around(
            0,
            s === 17 ? 3 : 0,
            0,
            196,
            238,
            () => {
              paint(['eyes', 'sclera']);
              pos('iris', gaze, lookY);
              paint('lid');
              pos('glint', gaze, lookY);
            },
            1,
            1 - 0.93 * blink,
          );
          if ([5, 13, 18].includes(s)) pos('sweetSmile', 0, -5);
          else if (s >= 20) paint('mouth');
          else if (s !== 10) pos('smallFrown', 0, 10);
        } else if (s === 1 || s === 4) pos('dozeEyes', 8, 17, 0, 188, 223, 0.88);
        else if (s === 11 || s === 19) pos('hugFace', 8, s === 11 ? 13 : 18, 0, 188, 225, 0.91);
        else if (s === 6) pos(155, 10 * turn, 4);
        else if (s === 7 || s === 8) pos(135, 0, 2);
        else if (s === 12) {
          pos(['sl', 'sr'], 0, -7);
          paint(90);
        } else if (s === 14) {
          pos('morningEyes', 0, 5);
          paint(90);
        } else if (s === 16) pos(13, 0, -2);
      }
      head(() => {
        paint('skin');
        if (!hideFace) expression();
        paint(['clothesEyes', 'clothesNose']);
        paint('earhair');
        paint('clothesSide');
        const fringe = native ? 2 : [1, 4, 11, 19].includes(s) ? 19 : 13;
        pos(
          'fronthair',
          s === 6 ? 4 * turn : 0,
          -fringe + (s === 5 ? rapid * 4 : s === 1 ? 3 * slap : 1.8 * sway),
          -tilt * 0.15,
          196,
          137,
        );
        paint('clothesFringe');
        paint('faceWear');
        if (s === 6) pos('hat', -0.5 * turn, 0, 0.8 * cos((t - 0.2) * Math.PI * 7) * action, 196, 100);
        else paint('hat');
      });
    }
    if (s === 0) around(dx, dy, tilt, 196, 306, portrait);
    else portrait();
    if (s === 2 && !hideFace)
      head(() => {
        pos('s1', 0, 20 * action);
        pos('s0', 0, 17 * action);
      });
    if (s === 0 || s === 2) c.restore();

    if (s >= 20) {
      const k = game ? 1.02 : 0.9;
      at(196 + d.x * k, 301 + d.y * k, d.angle, k, () => paint(game ? 'game' : 'phone'));
      for (const [u, v] of [d.left, d.right]) paw(196 + u * k, 301 + v * k, d.angle);
    } else if (s === 0) {
      rect(71, 39, 42, 288, 13, '#bd9688');
      rect(53, 39, 51, 288, 11, '#f4c8a2');
      line('M64 63V191M64 215V229', '#ffe9cd', 6);
      paw(114, 215 + 13 * action, -19);
      paw(115, 284 + 4 * S, 12);
      flash(303, 175, 13, 21 * peak(0.23, 0.34, 0.56));
      sparks(265, 126, -34, R(0.38, 0.68), yellow);
    } else if (s === 1) {
      const h = 300 + 9 * jolt;
      rect(34, h, 324, 41, 11, '#b77565');
      rect(34, h - 3, 324, 23, 10, '#f1b580');
      rect(43, h + 2, 306, 5, 3, '#ffe1b2');
      both(78 + 24 * wind, h - 21 - 78 * wind + 8 * slap, 4 * roll, 1.1);
      pair((i) => {
        for (const v of [0.31, 0.62])
          sparks(196 + 107 * i, h - 26, i < 0 ? 206 : -26, R(v, v + 0.17), '#ff845c');
      });
      at(279, 132, 14 + 7 * roll, 1 + 0.3 * slap, () => {
        for (let i = 0; i < 4; i++) {
          c.rotate(Math.PI / 2);
          line('M-6 -22Q-6 -6 -22 -6', '#ff5145', 7);
        }
      });
    } else if (s === 2) {
      rect(15, 308, 362, 24, 12, '#99a7c5');
      rect(18, 307, 356, 13, 6, '#c6d6ec');
      const l = B(0.35, 0.55, 0.78, 0.95),
        r = B(0.44, 0.6, 0.68, 0.88);
      paw(111 + 47 * l, 296 + 13 * l, -14, 1 - 0.8 * l);
      paw(281 + 23 * r, 296 + 15 * r, 15, 1 - 0.7 * r);
      for (let i = 0; i < 5; i++) {
        const u = R(0.4 + 0.02 * i, 0.77 + 0.03 * i);
        oval(
          100 + i * 45 + (i - 2) * 29 * u,
          301 - (30 + 30 * (i % 2)) * u,
          22 * sin(Math.PI * u),
          17 * sin(Math.PI * u),
          '#c6d6ec',
        );
      }
    } else if (s === 3) {
      const hide = B(0.045, 0.23, 0.74, 0.95),
        peek = B(0.365, 0.475, 0.565, 0.68);
      paw(hx - 69 + 19 * hide - 36 * peek, 290 - 46 * hide + 29 * peek, -16 * hide, 1 + 0.33 * hide);
      paw(hx + 69 - 28 * hide, 290 - 36 * hide, 15 * hide, 1 + 0.33 * hide);
      if (!hideEffects) pair((i) => {
        for (let j = 0; j < 3; j++)
          at(196 + i * (114 + j * 12), 246 - j * 5, 19, hide, () => line('M0 0v12', '#ff8692', 5));
      });
      flash(108, 201, -16, 16 * peek);
    } else if (s === 4) {
      // One blow, a delayed pop, then a couple of small, sore pats.
      const reach = B(0.15, 0.385, 0.74, 0.96);
      const brace = B(0.085, 0.22, 0.61, 0.93);
      paw(hx - 83 - 31 * brace, 291 + 10 * bonk - 74 * brace - 16 * spring + 3 * rub, -16 - 19 * brace);
      head(() => {
        // The bump sits on the upper right arc, with its tip level with the crown.
        const bx = 303,
          by = 124;
        paw(
          283 + 37 * sin(reach * Math.PI) + (bx + 7 - 283) * reach + 6 * rub,
          285 + (by + 23 - 285) * reach - 2 * rub,
          24 - 50 * reach + 8 * rub,
        );
        const swell = B(0.125, 0.225, 0.78, 0.96);
        const up = peak(0.155, 0.215, 0.29) - 0.5 * peak(0.23, 0.29, 0.36) + 0.24 * peak(0.31, 0.37, 0.45);
        const size = 0.366 * swell;
        if (size > 0.001)
          at(bx - 19 * (1 - swell), by + 2 * (1 - swell), 2 + 5 * flinch + 3 * rub, size, () => {
            c.scale(1 - 0.065 * up, 1 + 0.13 * up + 0.027 * rub);
            c.translate(-112, -247);
            c.shadowColor = 'rgba(90,44,39,.21)';
            c.shadowBlur = 2.5;
            c.shadowOffsetY = 2;
            fill(
              'M9 177C-9 140 5 102 40 86C69 72 107 82 130 97C145 60 187 56 206 92C225 126 219 166 181 168C193 227 150 269 97 260C53 253 16 214 9 177Z',
              tone || '#ffe8dc',
            );
            c.shadowColor = 'transparent';
            fill('M54 141C34 150 50 187 70 205Q44 162 54 141Z', '#fff');
            const ping = B(0.19, 0.265, 0.42, 0.55) + 0.91 * B(0.56, 0.63, 0.7, 0.83);
            if (ping > 0) {
              at(97, 33 - 9 * ping, 0, ping, () => {
                oval(-41, -2, 17, 7, '#000', 0.67);
                oval(0, -13, 7, 12, '#000', -0.43);
                oval(46, -1, 8, 15, '#000', 0.49);
              });
              at(275 + 8 * ping, 185, 0, ping, () => {
                oval(16, -54, 9, 17, '#000', 0.79);
                oval(0, 4, 15, 12, '#000', -0.67);
                oval(-13, 56, 13, 7, '#000', 0.45);
              });
            }
          });
      });
    } else if (s === 5 || s === 6) {
      const yes = s === 5,
        up = B(0.055, 0.25, 0.78, 0.965),
        bounce = peak(0.17, 0.25, 0.36);
      const nod = peak(0.31, 0.395, 0.49) + 0.75 * peak(0.49, 0.58, 0.69);
      const shake = 0.32 * turn;
      const tint = yes ? '#50b48e' : '#ee6372',
        shadow = yes ? '#408971' : '#b94b61';
      const px = 292 - 5 * up + (yes ? 0 : 9 * shake),
        py = 307 - 81 * up - 14 * bounce + (yes ? 9 * nod : 0);
      const angle = 9 + 4 * up - 5 * bounce + (yes ? -4 * nod : 10 * shake);
      paw(104 + 6 * up, 293 - 13 * up + (yes ? 7 * nod : 0), -12);
      at(px, py, angle, 1, () => {
        rect(-7, -84, 14, 117, 7, '#dfad79');
        oval(0, -90, 56, 56, shadow);
        oval(0, -94, 56, 56, tint);
        if (yes) line('M-25 -92 L-8 -74 L25 -115', '#fffdf5', 13);
        else line('M-20 -114 L20 -74 M-20 -74 L20 -114', '#fffdf5', 13);
        paw(0, 3, -15, 1.05);
      });
      if (yes) flash(258, 90, 12, 16 * peak(0.22, 0.3, 0.45), yellow);
      else if (up > 0.94)
        pair((i) => {
          const p = (t * 3) % 1;
          at(px + 23 + i * 63, py - 94, 0, sin(p * Math.PI), () => line('M-7 -6h14 M-5 5h10', tint, 4));
        });
    } else if (s === 7) {
      both(76, 296 + 10 * action, 6);
      at(255 + 37 * action, 207 - 120 * action, -14 + 13 * S, 0.4 + 0.68 * action, () => {
        fill('M-17 14C-71 -58 57 -64 25 7Q18 33 -32 39Q-6 20 -17 14Z', '#e5e4f9');
        if (!hideFace) at(0, -8, 0, 0.225, () => {
          c.translate(-196, -240);
          paint(155);
        });
      });
      if (!hideEffects) head(() => {
        for (let j = 0; j < 4; j++) rect(108 + j * 11, 131 + 5 * j, 6, action * (60 - j * 5), 4, '#9999cc');
      });
    } else if (s === 8) {
      both(102 + 14 * C, 250 + 9 * S, 21 * S);
      at(hx, 80, tilt, 1, () => {
        c.beginPath();
        c.ellipse(0, 0, 109, 29, 0, 0, tau);
        c.strokeStyle = '#fac555';
        c.lineWidth = 4;
        c.stroke();
        for (let j = 0; j < 3; j++) {
          const w = P + (j * tau) / 3;
          star(109 * cos(w), 29 * sin(w), 0.93 + 0.23 * sin(w), P * 57.296 + j * 21);
        }
      });
    } else if (s === 9) {
      paw(95, 304 + 5 * sway);
      at(289, 291 + 6 * cos(P), -6 + 13 * sway, 1, () => {
        rect(-4, -145, 8, 172, 4, '#d29f70');
        oval(0, -145, 6, 6, yellow);
        const crest = 9 * sin(P - 0.7),
          tip = 10 * sin(P - 1.35);
        const cloth = new Path2D(
          'M3 -137 Q24 ' +
            (-153 + crest) +
            ' 45 -136 T87 ' +
            (-137 + tip) +
            ' V' +
            (-76 + tip) +
            ' Q65 ' +
            (-58 + crest) +
            ' 45 -75 T3 -76Z',
        );
        c.save();
        c.shadowColor = 'rgba(71,83,111,0.20)';
        c.shadowBlur = 3;
        c.shadowOffsetY = 1.5;
        const g = c.createLinearGradient(3, 0, 87, 0);
        for (const [x, col] of [
          [0, '#e6ebf2'],
          [0.28, '#ffffff'],
          [0.68, '#dfe6f0'],
          [1, '#fffefa'],
        ])
          g.addColorStop(x, col);
        c.fillStyle = g;
        c.fill(cloth);
        c.restore();
        paw(1, 0, -18);
      });
    } else if (s === 10) {
      both(20 + 3 * cos(P * 4), 282 + 11 * sway * action, 0, 1.02);
      pair((i) => {
        flash(196 + 111 * i, 186 + 18 * i * S, i * 15, 15 + 9 * cos(P * 2 + i));
        flash(196 + 132 * i, 155, i * 12, 9 + 5 * sin(P * 2 + i));
      });
    } else if (s === 11) {
      const hug = B(0.04, 0.32, 0.78, 0.99),
        snug = B(0.28, 0.41, 0.51, 0.65) + 0.47 * B(0.6, 0.67, 0.72, 0.8);
      const x = 181 - 5 * sway,
        y = 310 - 8 * hug - 1 * snug;
      at(x, y, -3 * sway - 1 * hug, 1, () => {
        // The body, paws and face stay on one rigid plane. Only the curled tail sways.
        const fur = '#121015',
          violet = '#ae98ed';
        at(-72, -47, 0, 0.265, () => {
          at(458, 227, 5 * S + 3 * sin(2 * P), 1, () => {
            c.translate(-458, -227);
            fill(
              'M436 173 C465 177 477 200 507 221 C556 255 598 248 608 209 C620 155 580 91 536 101 C481 110 490 53 537 43 C598 29 655 97 656 185 C662 273 607 314 548 303 C502 296 468 263 437 252Z',
              fur,
            );
          });
          fill(
            'M23 128 C38 97 48 64 54 28 C59 -4 75 -5 91 8 Q113 24 135 51 Q177 27 203 16 C230 3 242 11 246 33 L253 57 C318 52 417 58 463 119 C512 183 491 301 429 349 C437 391 392 421 365 379 C348 405 322 394 316 362 Q270 356 245 354 Q214 356 192 360 C178 392 154 399 131 376 C112 399 82 390 70 353 C35 331 5 255 1 221 Q-3 176 23 128Z',
            fur,
          );
          oval(77, 154, 19, 19, violet);
          oval(135, 162, 19, 19, violet);
          fill(
            'M105 211 C96 229 74 223 81 204 C84 195 101 185 110 189 Q114 190 115 195 C133 208 131 220 121 222 Q111 223 105 211Z',
            violet,
          );
        });
        paw(-75 + 4 * hug, 24 + 6 * hug, -13 + 13 * hug);
        paw(74 - 12 * hug, 14 + 8 * hug, 17 - 11 * hug);
      });
      pair((i) => heart(196 + i * (104 + 26 * action), 188 + 23 * i * S, action * 0.68, i * 21));
    } else if (s === 12) {
      const kiss = B(0.06, 0.25, 0.355, 0.53);
      paw(123, 289 - 17 * action);
      paw(266 - 65 * kiss + 31 * sin(Math.PI * fly), 291 - 27 * kiss - 45 * sin(Math.PI * fly), 32 * fly);
      const u = sin(Math.PI * fly);
      heart(201 + 108 * fly, 259 - 126 * fly - 20 * u, 1.62 * Math.pow(u, 0.68), 23 * fly);
      heart(266 + 68 * fly, 262 - 61 * fly, 0.71 * u, 22);
      flash(294, 136, 16, 22 * peak(0.72, 0.8, 0.91));
    } else if (s === 13) {
      both(93 - 19 * action, 293 - 31 * action, 3 * sway);
      pair((i) => {
        for (let j = 0; j < 3; j++) {
          const a = P * 2 + j * 2 + i;
          flash(
            196 + i * (95 + j * 21),
            112 + 49 * j + 10 * cos(a),
            i * 13,
            (12 + 9 * sin(a)) * action + 3,
            j === 1 ? cream : yellow,
          );
        }
      });
    } else if (s === 14) {
      const toss = B(0.18, 0.34, 0.435, 0.8);
      both(42 + 97 * toss, 296 - 129 * toss + 10 * wind, 7 * S);
      for (let i = 0; i < 25; i++) {
        const u = R(0.2 + 0.022 * (i % 5), 0.79 + 0.041 * (i % 5)),
          v = i % 2 ? 1 : -1;
        const x = 196 + v * (70 + ((i * 53) % 100) * sin(u * 2.25)),
          y = 223 - (115 + ((i * 31) % 104)) * sin(u * 3.14) + 94 * u * u;
        at(x, y, i * 46 + u * 353, sin(u * Math.PI) ** 0.45, () =>
          rect(-5, -10, 10, 20, 2, [pink, aqua, yellow, '#9ed5ac', '#baaaf0'][i % 5]),
        );
      }
    } else if (s === 15) {
      const salute = B(0.06, 0.24, 0.73, 0.925);
      paw(112, 294 - 11 * salute);
      paw(281 + 25 * sin(Math.PI * salute) - 6 * salute, 291 - 106 * salute - 15 * pop, -42 * salute);
      sparks(262, 157, -53, R(0.18, 0.41), yellow);
      flash(300, 151, -14, 21 * peak(0.32, 0.46, 0.76));
    } else if (s === 16) {
      both(23 + 37 * clap, 284 - 7 * clap, 5 * S, 1.09);
      pair((i) => sparks(196 + 37 * i, 276, i < 0 ? 193 : -13, (4 * t) % 1, '#ffa052'));
    } else if (s === 17) {
      // Six alternations per hand. A slower lateral sweep moves the hands across the keys.
      rect(59, 292, 276, 54, 13, '#887fae');
      rect(59, 288, 276, 49, 12, '#cec2e7');
      for (let j = 0; j < 2; j++)
        for (let i = 0; i < 10; i++)
          rect(
            69 + 26 * i,
            296 + 18 * j + 2 * sin(P * 6 + i),
            22,
            14,
            4,
            (i + j) % 4 ? '#fffaf3' : '#f8b5c2',
          );
      both(56 + 19 * roll, 278 - 7 * abs(tap), 21 * tap);
      pair((i) => sparks(196 + i * 82, 278, i < 0 ? -141 : -39, (t * 4 + (i === 1 ? 0.5 : 0)) % 1, aqua));
      if (!hideFace) head(() => pos('s0', 0, 19 * action));
    } else if (s === 18) {
      paw(116, 296 - 12 * offer);
      at(266 + 1 * offer, 306 - 14 * offer, 20 + 3 * offer + 6 * S, 0.74 + 0.32 * offer, () => {
        line('M0 27Q-9 0 0 -57', '#649d7d', 7);
        fill('M-2 -8Q-35 -8 -36 -36Q-5 -33 -2 -8M0 -14Q12 -38 35 -37Q27 -14 0 -14', '#81bc87');
        at(0, -72, 24 * sway, 1, () => {
          for (let j = 0; j < 6; j++) {
            c.rotate(tau / 6);
            oval(0, -25, 16, 21, j % 2 ? '#f5758e' : '#ff9bac');
          }
          oval(0, 0, 18, 18, '#ffce68');
          oval(-5, -6, 6, 4, '#fff8cb');
        });
        paw(0, 5, 12);
      });
      flash(328, 146, 12, 16 * offer);
      heart(91, 135 - 30 * offer, 0.82 * offer, -21);
    } else {
      pair((i) => {
        at(196 + i * (107 + 16 * sway), 261 + i * 42 * sway, i * 20 + 13 * cos(2 * P), 1, () => {
          rect(-8, -54, 16, 80, 6, '#f9eedf');
          rect(-15, -123, 30, 88, 12, i < 0 ? rose : aqua);
          rect(-5, -115, 9, 70, 5, '#fff9');
          paw(0, 0, 10);
        });
        flash(196 + i * 105, 102 - i * 30 * sway, 9 * i, 18 * (0.6 + 0.4 * i * sway));
      });
    }
    return work;
  };
}
