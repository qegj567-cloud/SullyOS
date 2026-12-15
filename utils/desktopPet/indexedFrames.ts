// A single adaptive palette for a whole animation avoids flickering outlines.
// Work in premultiplied space so a faint edge doesn't compete with an opaque detail.
import { zlibSync } from 'fflate';
type Bin = { key: number; count: number; sum: number[] };
function cluster(bins: Bin[]) {
  const sums = [0, 0, 0, 0],
    squares = [0, 0, 0, 0];
  let count = 0;
  for (const bin of bins) {
    count += bin.count;
    for (let d = 0; d < 4; d++) {
      const x = bin.sum[d];
      sums[d] += x;
      squares[d] += (x * x) / bin.count;
    }
  }
  const variance = squares.map((v, d) => v - (sums[d] * sums[d]) / count);
  const score = bins.length > 1 ? Math.max(...variance) : 0;
  return { bins, sums, count, score, axis: variance.indexOf(score) };
}
function split(group: ReturnType<typeof cluster>) {
  const { bins, axis, count, sums } = group;
  bins.sort((a, b) => a.sum[axis] / a.count - b.sum[axis] / b.count);
  // Maximize between-group variance, keeping small high-contrast accents.
  let n = 0,
    s = 0,
    best = -1,
    cut = 1;
  for (let i = 0; i < bins.length - 1; i++) {
    n += bins[i].count;
    s += bins[i].sum[axis];
    const diff = s * count - sums[axis] * n;
    const gain = (diff * diff) / (n * (count - n));
    if (gain > best) {
      cut = i + 1;
      best = gain;
    }
  }
  return [cluster(bins.slice(0, cut)), cluster(bins.slice(cut))];
}

export function indexedFrames(size: number, binaryAlpha = false) {
  const bins = new Map<number, Bin>();
  const keys: Uint32Array[] = [];
  function add(rgba: Uint8ClampedArray) {
    const frame = new Uint32Array(size * size);
    for (let i = 0, j = 0; i < frame.length; i++, j += 4) {
      const alpha = binaryAlpha ? (rgba[j + 3] >= 128 ? 255 : 0) : rgba[j + 3];
      if (!alpha) continue;
      const r = (rgba[j] * alpha) / 255,
        g = (rgba[j + 1] * alpha) / 255,
        b = (rgba[j + 2] * alpha) / 255;
      // 5 bits per color channel. Separate fully opaque, partial and transparent pixels.
      const key =
        ((r >> 3) << 13) |
        ((g >> 3) << 8) |
        ((b >> 3) << 3) |
        (alpha === 255 ? 7 : 1 + Math.floor((alpha * 6) / 255));
      frame[i] = key;
      let entry = bins.get(key);
      if (!entry) {
        entry = { key, count: 0, sum: [0, 0, 0, 0] };
        bins.set(key, entry);
      }
      entry.count++;
      entry.sum[0] += r;
      entry.sum[1] += g;
      entry.sum[2] += b;
      entry.sum[3] += alpha;
    }
    keys.push(frame);
  }
  function finish() {
    const all = Array.from(bins.values());
    const groups = [all.filter((b) => (b.key & 7) === 7), all.filter((b) => (b.key & 7) !== 7)]
      .filter((a) => a.length)
      .map(cluster);
    while (groups.length < 255) {
      let next = 0;
      for (let i = 1; i < groups.length; i++) if (groups[i].score > groups[next].score) next = i;
      if (!groups[next]?.score) break;
      groups.splice(next, 1, ...split(groups[next]));
    }
    const colors = new Uint8Array((groups.length + 1) * 3),
      alpha = new Uint8Array(groups.length + 1);
    const lookup = new Uint8Array(1 << 18);
    groups.forEach(({ bins, sums, count }, i) => {
      alpha[i + 1] = Math.round(sums[3] / count);
      for (let d = 0; d < 3; d++) colors[(i + 1) * 3 + d] = Math.round((sums[d] * 255) / sums[3]);
      for (const cell of bins) lookup[cell.key] = i + 1;
    });
    bins.clear();
    const last = new Uint8Array(size * size);
    function encodeNext(index: number) {
      const frame = keys[index];
      let left = size,
        right = -1,
        top = size,
        bottom = -1;
      for (let p = 0; p < frame.length; p++) {
        const color = lookup[frame[p]];
        if (last[p] === color) continue;
        last[p] = color;
        const x = p % size,
          y = Math.floor(p / size);
        left = Math.min(left, x);
        right = Math.max(right, x);
        top = Math.min(top, y);
        bottom = y;
      }
      // The first frame must be a full static PNG. SOURCE replaces even pixels that became transparent.
      if (!index) {
        left = top = 0;
        right = bottom = size - 1;
      } else if (right < 0) left = right = top = bottom = 0;
      const width = right - left + 1,
        height = bottom - top + 1;
      const raw = new Uint8Array((width + 1) * height);
      for (let y = 0; y < height; y++) {
        const start = (top + y) * size + left;
        raw.set(last.subarray(start, start + width), y * (width + 1) + 1);
      }
      return { left, top, width, height, bytes: zlibSync(raw, { level: 5 }) };
    }
    // GIF needs the full frame after clearing the previous one, not a PNG delta.
    function fullFrame(index: number) {
      const frame = keys[index];
      for (let i = 0; i < frame.length; i++) last[i] = lookup[frame[i]];
      return last;
    }
    return { colors, alpha, encodeNext, fullFrame };
  }
  return { add, finish };
}
