import { describe, expect, it } from 'vitest';
import { firstReactions, moreReactions, thirdReactions, reactions, stickerGroups } from './stickers';
import { segmentedProject } from './runtime';
import { createEncoder } from './stickerEncoder';
import { prepareEmojiExport } from '../emojiExport';
import JSZip from 'jszip';
import { parseGIF, decompressFrames } from 'gifuct-js';
import type { CharacterProfile } from '../../types';

describe('表情工坊', () => {
  it('单张和解压后的 GIF 保留循环、时长、透明背景和不同帧，上一帧不会残留', async () => {
    const encoder = createEncoder(240, 2, 40, 'gif');
    const pixels = new Uint8ClampedArray(240 * 240 * 4);
    pixels.set([255, 0, 0, 255, 0, 0, 255, 90]);
    encoder.add(pixels);
    pixels.set([0, 0, 0, 0, 0, 0, 255, 180]);
    encoder.add(pixels);
    const blob = await encoder.finish();
    expect(blob.type).toBe('image/gif');
    const url = 'data:image/gif;base64,' + Buffer.from(await blob.arrayBuffer()).toString('base64');
    const first = {name:'招手',url};
    const single = await prepareEmojiExport([first]);
    expect(single.fileName).toBe('招手.gif');
    const pack = await prepareEmojiExport([first,{name:'打盹',url}]);
    const zip = await JSZip.loadAsync(await pack.blob.arrayBuffer());
    for (const bytes of [await single.blob.arrayBuffer(),await zip.file('招手.gif')!.async('arraybuffer'),await zip.file('打盹.gif')!.async('arraybuffer')]) {
      const gif = parseGIF(bytes);
      expect(gif.header).toMatchObject({signature:'GIF',version:'89a'});
      expect(gif.lsd).toMatchObject({width:240,height:240});
      expect(Buffer.from(bytes).includes('NETSCAPE2.0\x03\x01\x00\x00')).toBe(true);
      const frames = decompressFrames(gif,true);
      expect(frames.map(f=>[f.delay,f.disposalType])).toEqual([[40,2],[40,2]]);
      expect(Array.from(frames[0].patch.slice(0,8))).toEqual([255,0,0,255,0,0,0,0]);
      expect(Array.from(frames[1].patch.slice(0,8))).toEqual([0,0,0,0,0,0,255,255]);
    }
  });

  it('取消 GIF 制作不返回半张动图', async () => {
    const encoder = createEncoder(1, 1, 40, 'gif');
    encoder.add(new Uint8ClampedArray(4));
    const controller = new AbortController();
    const result = encoder.finish(controller.signal);
    controller.abort();
    await expect(result).rejects.toMatchObject({name:'AbortError'});
  });

  it('单张和 ZIP 中的 .png 都保留 APNG 的帧数和第二帧', async () => {
    const encoder = createEncoder(1, 2, 100, 'apng');
    encoder.add(new Uint8ClampedArray([255, 0, 0, 255]));
    encoder.add(new Uint8ClampedArray([0, 0, 255, 255]));
    const original = Buffer.from(await (await encoder.finish()).arrayBuffer());
    expect(original.readUInt32BE(original.indexOf('acTL') + 4)).toBe(2);
    expect(original.includes('fdAT')).toBe(true);
    const url = 'data:image/png;base64,' + original.toString('base64');
    const first = {name:'招手',url};
    const single = await prepareEmojiExport([first]);
    expect(single.fileName).toBe('招手.png');
    expect(Buffer.from(await single.blob.arrayBuffer())).toEqual(original);
    const pack = await prepareEmojiExport([first,{name:'打盹',url}]);
    const zip = await JSZip.loadAsync(await pack.blob.arrayBuffer());
    for (const name of ['招手.png','打盹.png']) expect(await zip.file(name)!.async('nodebuffer')).toEqual(original);
  });

  it('每个动作按用途出现一次，分类沿用原渲染对象', () => {
    expect(stickerGroups.map(g => g.label)).toEqual(['心情','聊天','贴贴','打气','日常','吃喝','娱乐']);
    const displayed = stickerGroups.flatMap(g => g.scenes);
    expect(displayed).toHaveLength(reactions.length);
    expect(new Set(displayed)).toEqual(new Set(reactions));
    for (const scene of displayed) expect(reactions.indexOf(scene)).toBeGreaterThanOrEqual(0);
  });
  it('保持动作与渲染索引对应', () => {
    expect(firstReactions).toHaveLength(10);
    expect(moreReactions.map((s) => s.name)).toEqual([
      '探头围观',
      '气到拍桌',
      '偷偷开溜',
      '捂脸偷看',
      '头上起包',
      '举牌·对',
      '举牌·错',
      '灵魂出窍',
      '晕头转向',
      '我投降',
      '拜托拜托',
      '抱着玩偶',
      '飞吻',
      '星星眼',
      '撒花庆祝',
      '收到长官',
      '给你鼓掌',
      '疯狂打字',
      '送你小花',
      '为你打call',
      '玩手机',
      '打游戏',
    ]);
    expect(thirdReactions.map((s) => s.name)).toEqual([
      '看电视',
      'K歌',
      '听歌',
      '吃麦麦',
      'V我50',
      '加油！',
      '崩溃',
      '谢谢',
      '求饶',
      '喝酒',
      '我草',
      '抱抱！',
      '偷听',
      '焦虑',
      '读书',
      '饿了',
      '递奶茶',
      '拍照留念',
      '下班啦',
      '没电了',
      '喝咖啡',
      '喋喋不休',
      '思考',
      '加载中',
    ]);
    expect(reactions).toHaveLength(56);
    expect(reactions.filter(s => s.name.includes('投降')).map(s => s.name)).toEqual(['我投降']);
    expect(reactions.every(s => s.pose.startsWith('reaction-'))).toBe(true);
    expect(new Set(reactions.map((s) => s.pose)).size).toBe(56);
    expect(new Set(reactions.map((s) => s.name)).size).toBe(56);
    for (const scene of reactions) {
      expect(scene.start).toBeGreaterThanOrEqual(0);
      expect(scene.start).toBeLessThan(scene.frames);
    }
  });
  it.each(['01', '02', 'original', '03'])('只识别分片素体 %s', (body) => {
    const char = {
      chibiStudio: { vectorPet: { project: { figure: { body } } } },
    } as unknown as CharacterProfile;
    expect(Boolean(segmentedProject(char))).toBe(['01', '02'].includes(body));
  });
});
