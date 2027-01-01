// Portrait transforms use a 400-unit coordinate space.
export function drawDailySticker(id, t, tools) {
  const {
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
  } = tools;
  const { sin, cos, abs, PI } = Math;
  const gold = '#ffbf54',
    butter = '#ffe6a3',
    milk = '#fff7ec',
    pink = '#ff92a7',
    red = '#e96167',
    sage = '#70c89e',
    mint = '#9be6cc',
    ice = '#9adff5',
    blue = '#688fcf',
    lilac = '#c0a7ee',
    grape = '#8b76b6',
    ink = '#51465f';
  const pulse = sin(2 * P),
    lift = B(0.055, 0.28, 0.71, 0.94),
    bounce = peak(0.19, 0.29, 0.4),
    after = peak(0.4, 0.49, 0.62),
    jitter = sin(8 * P);
  const beat = peak(0.06, 0.19, 0.34) + peak(0.42, 0.54, 0.71);
  const bow = B(0.1, 0.36, 0.53, 0.82),
    startle = peak(0.1, 0.2, 0.34);
  const give = B(0.12, 0.39, 0.68, 0.98),
    hug = B(0.15, 0.4, 0.71, 0.97);
  const sway = sin(P - 0.35);

  function note(x, y, k, a, col) {
    at(x, y, a, k, () => {
      oval(-6, 5, 10, 7, col, -0.4);
      rect(0, -23, 4.5, 29, 2, col);
      fill('M1 -24Q12 -23 17 -10Q10 -14 1 -13Z', col);
    });
  }
  function song() {
    for (let n = 0; n < 4; n++) {
      const u = (t + n * 0.25) % 1,
        i = n % 2 ? -1 : 1;
      note(
        196 + i * (130 + 25 * sin(u * PI)),
        191 - 134 * u,
        0.94 * sin(PI * u) ** 0.56,
        i * 13 + 12 * sin(u * PI * 2),
        [pink, blue, grape, gold][n],
      );
    }
  }
  function glints() {
    flash(73, 161 - 16 * S, 14, 12 + 7 * C, gold);
    flash(317, 112 + 10 * C, -8, 16 - 6 * C, gold);
    flash(340, 150 - 11 * C, 7, 7 + 3 * S, butter);
  }
  function drop(x, y, k) {
    at(x, y, 12, k, () => {
      fill('M0 -21Q24 8 3 13C-11 16 -19 5 0 -21', ice);
      oval(-5, 4, 3, 4, '#fff9');
    });
  }
  function bubbles(x, y) {
    for (let j = 0; j < 3; j++) {
      const u = (t + j / 3) % 1;
      oval(x + 11 * sin(u * PI * 2 + j), y - 53 * u, 5 * sin(PI * u), 5 * sin(PI * u), butter);
    }
  }
  function leaf(x, y, a, k, color) {
    at(x, y, a, k, () => fill('M0 0Q-25 -20 -2 -53Q19 -21 0 0Z', color));
  }
  function snack() {
    fill('M-55 8Q-62 36 -38 37H39Q59 34 54 8Z', '#db8640');
    rect(-58, 6, 116, 24, 14, '#f5ab53');
    rect(-61, -1, 122, 20, 11, '#975445');
    fill('M-57 -5H57L24 15L6 6Z', gold);
    rect(-54, -12, 108, 14, 7, red);
    for (let i = -3; i <= 3; i++) oval(i * 17, -9 + (i % 2) * 3, 13, 9, i % 2 ? sage : '#aaca63');
    fill('M-57 -16Q-59 -52 -2 -52Q53 -52 57 -16Q57 -10 48 -10H-48Q-57 -10 -57 -16', '#f7ad4d');
    fill('M-48 -28Q-24 -61 20 -45Q-10 -48 -48 -28', butter);
    for (let j = 0; j < 7; j++) oval(-34 + 11 * j, -25 - 10 * sin(j * 2.6), 4, 1.9, milk, j - 3);
  }
  function bouquet() {
    fill('M-15 23L-60 -63L15 -32L52 -54L21 27Z', '#e4aa7b');
    for (let j = -2; j <= 2; j++) {
      const x = 20 * j,
        y = -45 + abs(j) * 6;
      leaf(x, y, 24 * j, 0.66, sage);
      for (let i = 0; i < 5; i++)
        oval(x + 10 * cos(i * 1.257), y + 10 * sin(i * 1.257), 8, 8, j % 2 ? milk : pink);
      oval(x, y, 6, 6, gold);
    }
    fill('M-61 -48L-4 -12L52 -43L19 35H-16Z', '#ffd9b2');
    oval(-10, 8, 14, 7, red, 0.45);
    oval(10, 8, 14, 7, red, -0.45);
    oval(0, 8, 6, 6, pink);
  }
  function screen() {
    pair((i) =>
      at(-38, -46, i * 40, 1, () => {
        rect(-3, -31, 6, 32, 3, grape);
        oval(0, -32, 5, 5, lilac);
      }),
    );
    pair((i) => rect(i * 51 - 9, 44, 18, 12, 5, grape));
    rect(-97, -49, 194, 97, 22, grape);
    rect(-97, -53, 194, 92, 21, lilac);
    rect(-84, -43, 142, 70, 14, ink);
    rect(-77, -38, 128, 59, 12, '#665e84');
    for (let j = 0; j < 4; j++) rect(-39 + j * 16, -18, 8, 19, 4, '#544969');
    oval(75, -21, 11, 11, milk);
    oval(75, -21, 7, 7, pink);
    for (let j = 0; j < 3; j++) rect(65, -1 + j * 8, 21, 4, 2, grape);
  }
  function pages(flip) {
    fill('M0 -25Q-48 -53 -96 -42L-86 32Q-28 29 0 49Q40 28 86 32L96 -42Q38 -54 0 -25', milk);
    fill('M0 -19Q-38 -40 -100 -35L-92 37Q-43 31 0 51Q38 31 92 37L100 -35Q42 -40 0 -19', sage);
    fill('M-5 -18L6 -18L5 49H-5Z', '#52aa93');
    fill('M6 -23L17 -30L17 2L12 -4L6 2Z', red);
    star(48, -2, 0.7, 14, butter);
    if (flip > 0 && flip < 1)
      fill(
        'M0 -24 Q' +
          (95 - 190 * flip) +
          ' ' +
          (-68 - 95 * sin(PI * flip)) +
          ' ' +
          (75 - 150 * flip) +
          ' -39L0 -22Z',
        '#ffedd4',
      );
  }
  // Five syllables in three bursts. The hands lead the corresponding bubbles.
  const syllable = id === 'reaction-chatter'
    ? peak(0.01, 0.08, 0.16) + 0.75 * peak(0.15, 0.21, 0.28) +
      peak(0.32, 0.39, 0.47) + 0.8 * peak(0.46, 0.52, 0.57) + peak(0.57, 0.66, 0.8)
    : 0;
  function pose() {
    switch (id) {
      case 'reaction-chatter':
        return { y: 9 - 6 * syllable, angle: -3 * pulse, x: 5 * pulse, look: 4 * pulse, scale: 0.91 };
      case 'reaction-ponder':
        return { x: -10 * lift, y: 9 - 4 * lift, angle: -5 * lift, look: 7 * lift, nod: -4 * lift };
      case 'reaction-loading':
        return { y: 4 + 3 * S, angle: 1.5 * S };
      case 'reaction-tv':
        return { y: 5 + 3 * pulse - 7 * startle, angle: 3 * S, look: 3 * S };
      case 'reaction-karaoke':
        return { x: 7 * S, y: 5 + 4 * pulse, angle: 3.5 * S, face: 'sing' };
      case 'reaction-listen':
        return { x: 7 * S, angle: 3.5 * sway, y: 3 + 5 * pulse };
      case 'reaction-burger':
        return { angle: 3 * S, y: 8 * beat + 3 * after };
      case 'reaction-fifty':
        return { x: -23 * lift, y: 3 - 6 * bounce, angle: -4 * lift, face: 0 };
      case 'reaction-go':
        return { x: 6 * pulse, angle: 4 * pulse, y: 8 - 15 * beat };
      case 'reaction-breakdown': {
        const tremor = B(0.09, 0.23, 0.64, 0.84);
        const slump = peak(0.71, 0.83, 1);
        return {
          x: 7 * jitter * tremor,
          y: 12 - 23 * lift + 5 * tremor * cos(8 * P) + 21 * slump,
          angle: 3.8 * sin(4 * P) * tremor - 4 * slump,
          face: 'breakdown',
        };
      }
      case 'reaction-thanks':
        return { x: 14 * bow, y: 26 * bow, angle: -3 * bow, face: 4, nod: 12 * bow };
      case 'reaction-mercy':
        return { x: 4 * pulse, y: 10 + 7 * sin(P * 3), angle: 3 * pulse, face: 3 };
      case 'reaction-cheers':
        return { x: -12 * give, y: 5 + 4 * S, angle: -5 * give };
      case 'reaction-grass':
        return { x: -12 * lift, angle: -3 * lift, y: 8 - 10 * startle, face: 0 };
      case 'reaction-hug':
        return { y: 6 + 5 * hug, angle: 4 * S, scale: 0.94 + 0.043 * hug, face: 'hug' };
      case 'reaction-eavesdrop': {
        // Rotate around the right ear (315, 230), leaving a fixed space for the cup.
        const angle = -2 + 7 * lift;
        const rad = angle * PI / 180;
        const x = 286 - 196 - 119 * cos(rad) - 48 * sin(rad);
        return { x, angle, y: 3 + 3 * pulse, face: 0, look: 8 * lift };
      }
      case 'reaction-anxious':
        return { x: 1.6 * jitter, y: 6 + 1.8 * cos(7 * P), angle: 1.25 * sin(5 * P), face: 'panic' };
      case 'reaction-read':
        return { y: 7 + 4 * S, angle: -2 * S, look: 5 * sin(3 * P), nod: 4 };
      case 'reaction-hungry':
        return { x: 2 * jitter * lift, y: 6 + 10 * lift, angle: 4 * S, face: 3 };
      case 'reaction-tea':
        return { x: -9 * give, angle: -3.5 * give, y: 6 - 6 * bounce };
      case 'reaction-photo':
        return { y: 4 + 4 * S, angle: 4 * S };
      case 'reaction-offwork':
        return { y: 6 - 14 * beat, angle: 6 * S, x: 10 * S };
      case 'reaction-coffee':
        return { face: 4, x: 4 * S, y: 3 + 3 * S, angle: 2 * S - 4 * B(0.08, 0.31, 0.57, 0.84) };
      case 'reaction-drained':
        return { y: 4 + 33 * give, angle: 7 * give, face: 1, nod: 7 * give };
      default:
        throw Error('未登记的表情动作');
    }
  }
  const { x = 0, y = 0, angle = 0, face, look = 0, nod = 0, scale = 0.94 } = pose();
  const follow = 0.88 * sin(P - 0.75) + 0.45 * sin(2 * P - 0.55);
  const head = (fn) => around(x, y + 5, angle, 196, 278, fn);
  const neck = () => pos(['coatBack', 'torso'], 0.8 * x, 0.8 * y - 6, 0.25 * angle, 196, 280);
  function expression() {
    if (face === undefined) {
      pos('brows', look * 0.3, nod + (id === 'reaction-go' ? 6 : 0));
      const blink = B(0.712, 0.76, 0.785, 0.843);
      around(
        look * 0.44,
        nod,
        0,
        196,
        237,
        () => {
          paint(['eyes', 'sclera']);
          pos('iris', look * 0.55, 0);
          paint('lid');
          pos('glint', look * 0.55, 0);
        },
        1,
        1 - 0.915 * blink,
      );
      if (id === 'reaction-go') pos(90, 0, 1, 0, 196, 263, 1.25 + 0.32 * beat);
      else if (id === 'reaction-chatter')
        around(look * 0.25, 0, 0, 196, 263, () => paint(90), 1.25 + 0.15 * syllable, 1.05 + 0.85 * syllable);
      else if (id === 'reaction-tea') pos('sweetSmile', 0, -5, 0, 196, 268, 1.18);
      else pos('mouth', look * 0.25, nod * 0.4);
    } else if (face === 'breakdown') {
      pos('dozeEyes', 8, 17, 0, 188, 223, 0.88);
    } else if (face === 'sing') {
      at(196, 234 - 2 * beat, 0, 1, () => paint('singEyes'));
      around(0, 1, 0, 196, 263, () => paint(90), 1.55, 1.05 + 0.92 * beat + 0.28 * pulse);
    } else if (face === 'hug') {
      at(196, 234, 0, 0.89, () => paint('hugEyes'));
      pos('sweetSmile', 0, -7, 0, 196, 268, 1.43);
    } else if (face === 'panic') {
      at(196 + jitter, 237, 0, 1, () => paint('dizzyEyes'));
      // Isolate the little trembling mouth between the two streams of tears.
      at(196, 263, 0, 0.29, () => {
        c.beginPath();
        c.rect(-40, -19, 80, 38);
        c.clip();
        pos('reaction-face-3', 0, -238);
      });
    } else {
      const top = [197, 217, 204, 196, 211][face];
      at(196, top + nod * 0.4, 0, 0.268, () => {
        if (id === 'reaction-mercy') {
          c.beginPath();
          c.rect(-271, 0, 542, 357);
          c.rect(-42, 215, 84, 52);
          c.clip('evenodd');
        }
        if (id === 'reaction-eavesdrop') {
          // Slide only the irises beneath the flat upper lids.
          c.save();
          c.beginPath();
          c.rect(-271, 0, 542, 90);
          c.rect(-271, 233, 542, 124);
          c.clip();
          paint('reaction-face-0');
          c.restore();
          c.beginPath();
          c.rect(-271, 90, 542, 143);
          c.clip();
          pos('reaction-face-0', look / 0.268, 0);
        } else paint('reaction-face-' + face);
      });
    }
  }
  function faceAndHair() {
    paint('skin');
    if (!hideFace) expression();
    paint(['clothesEyes', 'clothesNose']);
    paint('earhair');
    paint('clothesSide');
    pos('fronthair', follow * 0.8, face === undefined ? -2 : -18, follow * 0.62, 196, 160);
    paint('clothesFringe');
    paint('faceWear');
    pos('hat', follow * 0.33, 0.45 * cos(P * 2), -follow * 0.38, 196, 111);
  }
  c.translate(200, 210);
  c.scale(scale, scale);
  c.translate(-196, -190);
  c.save();
  if (id === 'reaction-eavesdrop' || id === 'reaction-drained') {
    c.beginPath();
    if (id === 'reaction-eavesdrop') c.rect(-100, -100, 455, 530);
    else c.rect(-100, -100, 600, 415);
    c.clip();
  }
  head(() => {
    pos(['hatBack', 'back2', 'clothesTail', 'back1', 'clothesCrown'], 0, 0, follow * 0.45, 196, 130);
    pos('tuft', 0, 0, -follow * 1.7, 196, 54);
  });
  neck();
  head(faceAndHair);
  c.restore();
  switch (id) {
    case 'reaction-chatter': {
      paw(113 - 22 * pulse, 294 - 21 * pulse - 8 * syllable, -12 - 18 * pulse);
      paw(279 - 22 * pulse, 294 + 21 * pulse - 8 * syllable, 14 - 16 * pulse);
      // Scale each speech mark around its tail.
      const say = (x, y, time, outline) => {
        const u = (t + 1 - time) % 1;
        const k = Math.min(1, u / 0.09) * Math.min(1, (1 - u) / 0.17);
        if (k < 0.025) return;
        at(x, y - 10 * u, 0, k * (1 + 0.12 * sin(PI * Math.min(1, u / 0.17))), () =>
          fill(outline, '#fff', '#302735', 6));
      };
      say(73, 158, 0.02, 'M0 0L-17 8C-14 38 -26 57 -36 39C-54 3 -51 -39 -40 -48C-27 -60 -14 -33 -16 -13Z');
      say(118, 70, 0.29, 'M0 0L-20 -15C-62 10 -77 -17 -37 -46C-6 -68 36 -67 36 -46Q35 -29 12 -21Z');
      say(296, 106, 0.52, 'M0 0L-2 -19C-42 -30 -37 -72 10 -68C52 -65 80 -25 49 -12Q30 -4 14 -10Z');
      break;
    }
    case 'reaction-ponder': {
      const tap = peak(0.24, 0.31, 0.4) + peak(0.47, 0.54, 0.62);
      paw(147 + 6 * lift, 308 - 4 * lift, -8);
      paw(246 - 17 * lift, 307 - 16 * lift - 5 * tap, 12 - 34 * lift);
      const cloud = B(0.19, 0.32, 0.78, 0.93) + 0.08 * peak(0.24, 0.32, 0.41);
      const dot = (x, y, r, k) => {
        if (k > 0.02) at(x, y - 4 * k, 0, k, () => {
          oval(0, 0, r, r * 0.9, '#302735');
          oval(0, 0, r - 4, r * 0.9 - 4, '#fff');
        });
      };
      dot(275, 125, 8, B(0.01, 0.09, 0.7, 0.79));
      dot(294, 107, 12, B(0.1, 0.18, 0.74, 0.85));
      if (cloud > 0.02) at(315, 56 + 3 * pulse, 3 * S, cloud, () =>
        fill('M-54 -9C-58 -30 -20 -55 -9 -32C36 -42 33 -17 46 -8C73 20 41 34 18 28C9 48 -17 49 -30 19C-51 25 -65 13 -54 -9Z',
          '#fff', '#302735', 6));
      break;
    }
    case 'reaction-loading': {
      both(65, 314 + 2 * S);
      // Two full turns in forty frames. Keep the spinner above even tall headwear.
      head(() => at(196, 138, 720 * t, 1, () => {
        for (let i = 0; i < 10; i++) {
          at(0, 0, 36 * i, 1, () => {
            rect(-7, -40, 14, 25, 7, '#fff');
            c.globalAlpha = 0.13 + i * 0.095;
            rect(-4.5, -37.5, 9, 20, 4.5, '#302735');
          });
        }
      }));
      break;
    }
    case 'reaction-tv': {
      const channel = peak(0.18, 0.225, 0.31) + peak(0.69, 0.74, 0.81);
      at(177, 324 + 2 * pulse, -2, 0.95, screen);
      at(286, 281 - 17 * startle, 16 - 12 * channel, 1, () => {
        rect(-13, -37, 26, 69, 10, '#756b91');
        rect(-13, -40, 26, 66, 10, '#8d83a6');
        oval(0, -29, 5, 5, pink);
        for (let i = 0; i < 4; i++) rect(-8, -17 + i * 8, 16, 4, 2, milk);
        paw(4, 15, -11);
      });
      paw(95, 304, 18);
      sparks(296, 233, -62, R(0.18, 0.33), gold);
      sparks(296, 233, -62, R(0.69, 0.84), gold);
      if (channel)
        head(() => {
          c.globalAlpha = 0.16 * channel;
          oval(196, 247, 92, 31, ice);
        });
      break;
    }
    case 'reaction-karaoke': {
      // Pivot the mic around the grille so its handle can swing without leaving the mouth.
      head(() => at(216, 285 + 2 * beat, -39 + 6 * S, 1, () => {
        c.translate(0, 34);
        rect(-10, -36, 20, 90, 10, grape);
        rect(-7, -33, 14, 82, 7, lilac);
        oval(0, -30, 25, 25, grape);
        oval(0, -34, 25, 24, pink);
        for (let j = -1; j < 2; j++) for (let i = -1; i < 2; i++) oval(9 * i, -34 + 9 * j, 2, 2, milk);
        rect(-14, -9, 28, 7, 3, butter);
        paw(1, 18, 4);
      }));
      paw(93 + 18 * S, 248 + 45 * pulse, -32);
      song();
      break;
    }
    case 'reaction-listen': {
      head(() => {
        fill('M54 179C34 -7 356 -7 338 179L324 175C333 11 60 11 69 177Z', grape);
        pair((i) => {
          const X = 196 + 134 * i;
          rect(X - 23, 148, 46, 82, 22, grape);
          rect(X - 17, 145, 34, 77, 18, lilac);
          oval(X, 180, 14, 18, milk);
          star(X, 180, 0.5, 6, pink);
          paw(X + i * 2, 219 + 6 * pulse * i, -20 * i);
        });
      });
      song();
      break;
    }
    case 'reaction-burger': {
      at(72, 127 - 10 * beat, -13 + 3 * S, 1.08 + 0.08 * beat, () => {
        const arches =
          'M-53 35C-51 -54 -19 -70 0 -21C19 -70 51 -54 53 35H35C34 -34 14 -47 9 25H-9C-14 -47 -34 -34 -35 35Z';
        at(0, 5, 0, 1, () => fill(arches, '#e78740'));
        fill(arches, '#ffcf36');
      });
      at(202 + 8 * S, 325 - 33 * beat, 6 * S, 1.08, () => {
        snack();
        bothGrip(52, 14);
      });
      pair((i) => {
        const u = (2 * t + (i < 0 ? 0.3 : 0)) % 1;
        oval(196 + i * (51 + u * 28), 267 + u * u * 70, 4 * (1 - u), 5 * (1 - u), gold);
      });
      glints();
      break;
    }
    case 'reaction-fifty': {
      at(283, 306 - 83 * lift - 14 * bounce, 11 - 7 * bounce, 1, () => {
        rect(-7, -80, 14, 104, 7, '#dfad79');
        rect(-63, -131, 126, 91, 19, '#d65766');
        rect(-63, -136, 126, 90, 19, red);
        // The mark is cut from flat shapes so it survives PNG export without fonts.
        fill('M-50 -114H-39L-31 -85L-24 -114H-13L-26 -70H-37Z', milk);
        fill('M-7 -114H19V-105H2V-98C28 -101 25 -62 -8 -71L-7 -81C15 -74 18 -95 -8 -88Z', butter);
        oval(37, -92, 14, 23, butter);
        oval(37, -92, 5, 13, red);
        paw(2, 1, -10);
      });
      paw(105, 291 - 11 * lift, 13);
      flash(329, 82, 9, 17 * lift, butter);
      break;
    }
    case 'reaction-go': {
      pair((i) => {
        const v = i < 0 ? peak(0.05, 0.19, 0.4) : peak(0.38, 0.54, 0.76);
        const X = 196 + i * (118 + 12 * v),
          Y = 265 - 135 * v - 23 * beat;
        at(X, Y, 26 * i + 12 * sin(3 * P), 1, () => {
          const ribbons = [red, pink, gold, butter];
          for (let j = 0; j < 20; j++) {
            const length = 46 + 5 * sin(j * 7 + 3 * P);
            at(0, 0, j * 18, 1, () =>
              rect(-6, -length, 12, length, 4, ribbons[j % 4]),
            );
          }
          // Grip is hidden by the ribbons on the near side.
          for (let j = 0; j < 12; j++) {
            at(0, 0, j * 30 + 14 * pulse, 1, () =>
              rect(-6, -31 + (j % 3) * 3, 12, 34, 5, ribbons[(j + 2) % 4]),
            );
          }
          oval(0, 0, 8, 8, butter);
        });
        sparks(X, Y - 64, -88, v, red);
      });
      break;
    }
    case 'reaction-breakdown': {
      // Hands grab the temples before the head shakes, then slip back down.
      const clutch = B(0, 0.16, 0.72, 1);
      head(() => pair((i) => {
        paw(196 + i * (98 + 22 * clutch), 270 - 98 * clutch + i * 8 * pulse, -25 * i, 1.1);
        if (hideEffects || hideEyes) return;
        for (let j = 0; j < 3; j++) {
          const u = (t * 2 + j / 3) % 1;
          const size = sin(PI * u) * (0.42 + 0.68 * lift);
          if (size < 0.02) continue;
          at(196 + i * (65 + u * 111), 246 - 62 * u + 108 * u * u, i * (-85 + 58 * u), size,
            () => drop(0, 0, 1));
        }
      }));
      pair((i) => {
        at(196 + i * 133, 87 + 8 * pulse, i * (26 + 5 * S), 0.58 + 0.52 * lift, () => {
          c.scale(i, 1);
          fill('M-12 22L-7 -5L5 0L9 -30L23 -25L11 13L-2 8L-7 25Z', red);
          rect(25, -6, 8, 21, 4, gold);
        });
      });
      break;
    }
    case 'reaction-thanks': {
      at(118 - 14 * bow, 329 + 9 * bow - 8 * bounce, -16 + 4 * S, 0.76, () => {
        bouquet();
        bothGrip(32, 5);
      });
      pair((i) => heart(196 + i * 113, 219 - 49 * bow, 0.69 * bow, i * 15, pink));
      break;
    }
    case 'reaction-mercy': {
      const beg = sin(P * 3);
      both(20 + 2 * cos(P * 3), 292 + 11 * beg, 0, 1);
      pair((i) => sparks(196 + i * 52, 294, i < 0 ? 173 : -7, (3 * t) % 1, gold));
      break;
    }
    case 'reaction-cheers': {
      paw(109, 298 + 6 * S, -15);
      at(280 + 9 * give, 313 - 75 * give - 16 * bounce, 11 * give, 0.94 + 0.11 * give, () => {
        rect(12, -29, 44, 61, 14, '#ecc788');
        rect(25, -17, 19, 37, 8, '#fff8dd');
        rect(-38, -40, 76, 89, 14, '#ffda87');
        rect(-32, -31, 64, 70, 10, '#efa342');
        for (let i = -1; i <= 1; i++) rect(19 * i - 5, -20, 9, 50, 4, '#ffc66e');
        for (let j = -2; j < 3; j++) oval(15 * j, -38 + 3 * sin(P + j), 14, 15 + 5 * cos(j), milk);
        rect(-28, -34, 12, 25, 6, milk);
        paw(40, 16, 12);
      });
      bubbles(284, 252 - 76 * give);
      glints();
      break;
    }

    case 'reaction-grass': {
      at(274 + 12 * startle, 312 - 27 * lift, 8 * S - 12 * lift, 1, () => {
        for (let i = -3; i <= 3; i++)
          leaf(
            2 * i,
            3,
            16 * i + 3 * sin(P * 2 + i),
            1.12 + 0.14 * cos(i * 2),
            ['#4d9d74', sage, '#b7d867'][Math.abs(i) % 3],
          );
        rect(-8, -16, 15, 50, 7, '#62aa62');
        paw(1, 7, 7);
      });
      paw(119, 292 - 12 * lift, -12);
      sparks(276, 177, -72, R(0.1, 0.4), gold);
      flash(313, 172, 5, 14 * lift, gold);
      break;
    }
    case 'reaction-hug': {
      const close = peak(0.46, 0.54, 0.62) + peak(0.62, 0.7, 0.78);
      pair((i) => {
        const a = 196 + i * (96 - 68 * hug + 37 * sin(PI * hug) - 8 * close);
        const b = 291 - 53 * sin(PI * hug) - 10 * close;
        paw(a, b + 7 * i * close, i * 26, 1 + 0.21 * hug);
        heart(196 + i * (112 + 23 * give), 215 - 58 * give, 0.38 + 0.38 * give, i * 15);
      });
      heart(196, 304 - 3 * close, 0.7 * hug, -7);
      break;
    }
    case 'reaction-eavesdrop': {
      rect(338, 35, 42, 302, 13, '#d69f8a');
      rect(345, 35, 36, 302, 12, '#ffd8ad');
      rect(353, 58, 5, 144, 2, '#ffebca');
      // Keep the rim against the wall and the base at the ear, including during the lean.
      const rad = angle * PI / 180;
      const earY = 278 + y + 5 + 119 * sin(rad) - 48 * cos(rad);
      const depth = (338 - 286) / 64;
      at(338 - 30 * depth, earY, 0, 1, () => {
        c.save();
        c.scale(depth, 1);
        rect(-42, -26, 53, 52, 9, ice);
        oval(19, 0, 11, 34, blue);
        fill('M-35 -24L16 -34V34L-35 24Z', '#c4f0f6');
        oval(-34, 0, 10, 24, ice);
        c.restore();
        paw(-3, 24, -3);
      });
      paw(335, 313 - 5 * lift, 17);
      for (let n = 0; n < 3; n++) {
        const u = (2 * t + n / 3) % 1;
        oval(61 - 18 * n, 93, 4, 4 + 21 * lift * sin(u * PI), blue);
      }
      break;
    }
    case 'reaction-anxious': {
      const worry = sin(P * 5);
      both(26 + 9 * worry, 298 + 4 * cos(P * 5), 7 * worry);
      if (hideEffects) break;
      for (let i = 0; i < 3; i++)
        rect(94 + i * 13, 146 + i * 3, 7, 28 + 10 * sin(P + i), 4, ['#938aca', '#aaa1d5', '#bdb6de'][i]);
      pair((i) => {
        const u = (t * 2 + (i < 0 ? 0.5 : 0)) % 1;
        drop(196 + i * 130, 190 + 86 * u * u, 0.91 * sin(u * PI));
      });
      break;
    }
    case 'reaction-read': {
      const flip = R(0.46, 0.68);
      at(196, 322 + 3 * S, -2 * S, 1, () => {
        pages(flip);
        bothGrip(85, 1);
      });
      break;
    }
    case 'reaction-hungry': {
      const hit = peak(0.21, 0.29, 0.38) + peak(0.43, 0.51, 0.61);
      both(32 - 5 * hit, 311 + 6 * hit, 4 * jitter);
      at(304, 88 - 6 * S, -8, 0.88 + 0.08 * S, () => {
        oval(-38, 65, 6, 6, '#e2dfed');
        oval(-28, 51, 11, 11, '#e2dfed');
        oval(0, 3, 65, 52, '#e1dfef');
        oval(0, -2, 64, 50, milk);
        at(0, 4, 6, 0.72, snack);
      });
      pair((i) => sparks(196 + 61 * i, 305, i < 0 ? 168 : 12, hit, gold));
      break;
    }
    case 'reaction-tea': {
      paw(119, 296 - 11 * give, -9);
      at(288 - 24 * give, 317 - 25 * give - 6 * bounce, 8 - 13 * give, 0.78 + 0.3 * give, () => {
        at(0, -35, 16, 1, () => rect(-6, -55, 12, 57, 5, pink));
        fill('M-39 -40H39L31 39Q30 49 21 49H-21Q-31 49 -31 39Z', '#efc59e');
        for (let i = -2; i <= 2; i++) oval(12 * i, 37 - (i % 2 ? 9 : 0), 5, 5, '#77534a');
        rect(-44, -47, 88, 13, 7, milk);
        rect(-28, -28, 8, 43, 4, '#fff5');
        heart(3, -7, 0.62, 0, red);
        paw(34, 16, 9);
      });
      glints();
      break;
    }
    case 'reaction-photo': {
      const shutter = peak(0.39, 0.445, 0.55) + peak(0.6, 0.65, 0.74);
      at(196, 319 - 83 * lift + 6 * shutter, 3 * S, 1, () => {
        rect(-26, -55, 52, 24, 8, grape);
        rect(41, -49, 22, 14, 6, red);
        rect(-83, -40, 166, 94, 17, grape);
        rect(-83, -43, 166, 89, 16, pink);
        rect(-83, -10, 166, 37, 0, '#e97b98');
        oval(0, 2, 39, 39, milk);
        oval(0, 2, 32, 32, ink);
        oval(0, 2, 22, 22, '#6b79a3');
        oval(-9, -6, 9, 7, '#fff9', -0.35);
        oval(10, 10, 4, 4, ice);
        rect(-69, -32, 30, 16, 5, milk);
        bothGrip(78, 10);
        flash(-56, -26, 12, 50 * shutter, butter);
        flash(-56, -26, 6, 32 * shutter, 'white');
      });
      break;
    }
    case 'reaction-offwork': {
      const up = beat;
      at(96 - 22 * up, 293 - 105 * up, -18 - 15 * up, 0.95, () => {
        rect(-21, -16, 42, 41, 9, '#946246');
        rect(-14, -10, 28, 28, 6, '#ffd6a1');
        rect(-49, 5, 98, 66, 13, '#b8714b');
        rect(-49, 3, 98, 57, 12, '#eaa36e');
        rect(-49, 2, 98, 32, 10, '#f7bc81');
        rect(-8, 25, 16, 17, 5, butter);
        paw(0, -14);
      });
      paw(292 + 28 * up, 281 - 149 * up, 20 + 25 * sin(P * 4));
      for (let i = 0; i < 10; i++) {
        const v = (t + i * 0.1) % 1;
        at(197 + (i % 2 ? -1 : 1) * (140 + 26 * cos(i)), 51 + 250 * v, 450 * v + 25 * i, sin(v * PI), () =>
          rect(-5, -9, 10, 18, 2, [gold, pink, mint, lilac][i % 4]),
        );
      }
      break;
    }
    case 'reaction-coffee': {
      const sip = B(0.08, 0.31, 0.57, 0.84);
      // At full lift the back rim sits at mouth height (y=264 in head space).
      head(() => at(196, 315 - 21 * sip, -5 * sip, 1, () => {
        for (let j = 0; j < 2; j++) {
          const u = (t + j * 0.5) % 1;
          at(80 + u * 19 + 4 * sin(2 * PI * u), -18 - u * 73, 10, 1, () => {
            c.globalAlpha = 0.82 * sin(PI * u);
            fill('M0 0 C-19 -15 12 -24 2 -43 C21 -21 -8 -17 0 0', '#e6c29f');
          });
        }
        oval(53, 1, 24, 24, '#c68867');
        oval(52, -2, 23, 22, '#f1ba86');
        oval(57, -2, 12, 13, '#92614f');
        fill('M-53 -13 Q-51 40 -17 41 H17 Q50 39 52 -13Z', '#bd7358');
        fill('M-53 -16 Q-51 33 -17 34 H17 Q50 32 52 -16Z', '#f3ae79');
        fill('M-43 -15 Q-41 18 -22 26 Q-37 4 -32 -11Z', '#ffcc94');
        oval(0, -15, 53, 15, milk);
        oval(0, -14, 47, 11, '#724333');
        oval(0, -12, 44, 9, '#b97950');
        at(0, -12, 0, 0.53, () => {
          c.scale(1.45, 0.57);
          heart(0, 0, 1, 0, milk);
        });
        paw(-52, 12, 17);
        paw(55, 13, -9);
      }));
      if (sip < 0.5) flash(286, 198, -7, (1 - 2 * sip) * (10 + 6 * S), gold);
      break;
    }

    case 'reaction-drained': {
      rect(34, 309, 324, 32, 13, '#b98981');
      rect(34, 306, 324, 19, 9, '#f6c69c');
      both(90, 290 + 5 * give, -3 * pulse);
      at(291, 79 + 7 * S, 13, 1, () => {
        rect(-41, -22, 82, 44, 9, '#89899d');
        rect(38, -10, 9, 20, 4, '#89899d');
        rect(-34, -15, 68, 30, 5, milk);
        rect(-31, -12, 10 + 14 * (1 - give), 24, 3, red);
        if (give > 0.6) flash(0, -37, 0, 10 + 6 * sin(P * 4), gold);
      });
      break;
    }
  }
  function bothGrip(x, y) {
    pair((i) => paw(x * i, y, 15 * i));
  }
}
