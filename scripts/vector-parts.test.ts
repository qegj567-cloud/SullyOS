import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
const loadSource = (file: string) => import(resolve(file).replaceAll('\\', '/'));
type EyeInk = {source: string; left: [number,number,number,number,string]; right: [number,number,number,number,string]};
type MouthInk = {source: string; paths: [string, string][]};

describe('Desktop pet vector assets', () => {
  it('keeps the lazy files and cache revision in sync with the studio catalogs', async () => {
    const {vectorParts}: {vectorParts: () => Map<string,string>} = await loadSource('scripts/vector-parts.mjs');
    for (const [file, expected] of vectorParts()) {
      const bytes = readFileSync(resolve('public/like520/vector-studio/pieces', file), 'utf8').replace(/\r\n/g, '\n');
      expect(bytes, 'Run node scripts/vector-parts.mjs to update ' + file).toBe(expected);
    }
  });

  it('takes each motion contour directly from its named sticker layer', async () => {
    const {stickerEyes, stickerMouths}: {stickerEyes: Record<string,EyeInk>; stickerMouths: Record<string,MouthInk>} = await loadSource('public/like520/vector-studio/stickerInk.js');
    const art = readFileSync('utils/desktopPet/handDrawn.svg', 'utf8');
    const verify = (id: string, d: string) => {
      const group = art.split('id="part-' + id + '"')[1]?.split('</g>')[0];
      for (const segment of d.split('M').slice(1)) expect(group, id).toContain('M' + segment);
    };
    for (const ink of Object.values(stickerEyes)) {
      verify(ink.source, String(ink.left[4]));
      verify(ink.source, String(ink.right[4]));
    }
    for (const ink of Object.values(stickerMouths)) {
      for (const [, d] of ink.paths) verify(ink.source, d);
    }
  });
});
