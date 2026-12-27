import {describe,it,expect} from 'vitest';
import {BUILTIN_WHITEBOX_PRESETS} from './builtinWhitebox';
import {decorationPatches, exportDecoration, readDecorationFile, type DecorationPart} from './chatDecoration';
import {portableCssImages} from './cssImageAssets';
import {WHITEBOX_SELECTOR_GROUPS, WHITEBOX_SCOPE_REGEX, WHITEBOX_SCOPE_HINT} from './chatWhitebox';
import {validateScopedCss} from './scopedCss';
import {cssRuleSelectors} from './cssRuleSelectors';
import {createWardrobeUsageReader} from './wardrobeUsage';
import {withdrawWhiteboxParts} from './whiteboxParts';

// Export may use base64 instead of percent-encoded SVG; compare decoded assets and CSS.
const normalizeImages=(css:string)=>css.replace(/data:image\/svg\+xml(;base64)?,([^"\n]*)/g,(_,base64,body)=>
 'svg:'+JSON.stringify(base64?Buffer.from(body,'base64').toString('utf8'):decodeURIComponent(body)));

describe('bundled whitebox outfits',()=>{
 it('lists 黑猫织雪 immediately after 银晕',()=>{
  const ids=BUILTIN_WHITEBOX_PRESETS.map(item=>item.id);
  const silver=ids.indexOf('builtin-silver-halo');
  expect(silver).toBeGreaterThanOrEqual(0);
  expect(ids[silver+1]).toBe('builtin-snow-knit');
 });
 it.each(BUILTIN_WHITEBOX_PRESETS)('$name is portable and applies a complete outfit without changing sounds',async item=>{
  const preset=item.read();
  const avatarSize=item.id==='builtin-silver-halo'?'small':'medium';
  expect(preset.parts.layout?.chatAvatarSize).toBe(avatarSize);
  expect(preset.parts.css).toContain('data:image/svg+xml');
  expect(preset.parts.css).not.toMatch(/url\(["']?https?:/);
  const patch=await decorationPatches(preset,['layout','bubbles','background','psyche','css'],'character',{id:'sample',chatSound:{src:'ding'}} as any,{} as any);
  expect(patch.character.chromeCustomCss).toContain('blobref:');expect(normalizeImages(await portableCssImages(patch.character.chromeCustomCss!))).toBe(normalizeImages(preset.parts.css!));
  expect(patch.character.chatAppearance?.chatAvatarSize).toBe(avatarSize);
  expect(patch.character.chatSound).toEqual({src:'ding'});
 });
 it('keeps builtins unchanged when a returned copy is edited',()=>{
  const item=BUILTIN_WHITEBOX_PRESETS[0];const p=item.read();p.parts.css='changed';
  expect(item.read().parts.css).not.toBe('changed');
 });
 it('applies 银晕 with a timestamp below every visible avatar',async()=>{
  const preset=BUILTIN_WHITEBOX_PRESETS.find(item=>item.id==='builtin-silver-halo')!.read();
  const patch=await decorationPatches(preset,['layout'],'character',{id:'sample'} as any,{} as any);
  expect(patch.character.chatAppearance).toMatchObject({chatAvatarMode:'every_message',chatTimestampPosition:'below_avatar',chatShowTimestamp:'always',chatHeaderDensity:'compact',chatBubbleFontSize:0,chatBubbleLineHeight:0});
 });
});

describe('黑猫织雪', () => {
 const read = () => BUILTIN_WHITEBOX_PRESETS.find(item => item.id === 'builtin-snow-knit')!.read();

 it('keeps the two hand-drawn silhouettes on visible tails and readable colors in the fallback', () => {
  const {bubbles, css} = read().parts;
  expect(bubbles?.user).toMatchObject({backgroundColor: '#fff2f7', textColor: '#706f7d', tailMode: 'every'});
  expect(bubbles?.ai).toMatchObject({backgroundColor: '#ffffff', textColor: '#70707e', tailMode: 'every'});
  for (const side of ['ai', 'user']) {
   expect(css).toMatch(new RegExp('\\.sully-bubble-' + side + '\\.sully-bubble-tail-visible\\s*\\{\\s*border-image: url\\("data:image/svg\\+xml'));
  }
  expect(withdrawWhiteboxParts(css!, ['bubbles'])).not.toContain('border-image:');
 });

 it('covers the whitebox selector catalog with scoped, static artwork', () => {
  const css = read().parts.css!;
  expect(validateScopedCss(css, WHITEBOX_SCOPE_REGEX, WHITEBOX_SCOPE_HINT).errors).toEqual([]);
  const rules = cssRuleSelectors(css).rules.map(rule => css.slice(rule.start, rule.end)).join('\n');
  const hooks = WHITEBOX_SELECTOR_GROUPS.flatMap(group => [...group.selectors]);
  expect(hooks.filter(hook => !new RegExp(hook.replace(/[.\[\]]/g, '\\$&') + '(?![\\w-])').test(rules))).toEqual([]);
  // Chromium does not expose individual background URLs in shorthands containing var().
  // Keep these images addressable when BlobRefStyle swaps local references after installation.
  for (const [declaration] of css.matchAll(/\bbackground\s*:[^{}]+?(?=;\s*(?:\n|\})|\})/g)) {
   if (declaration.includes('var(')) expect(declaration).not.toContain('url(');
  }
  expect(css).not.toMatch(/(?:blur|drop-shadow)\(|\binfinite\b|will-change\s*:|url\(["']?\.\//i);
 });

 it('keeps the sweater and controls when replacing the background, avatars and bubbles', () => {
  const original = read().parts.css!;
  const wallpaper = /\.sully-chat-root\s*\{[^}]*\bbackground\s*:/;
  expect(original).toMatch(wallpaper);
  const css = withdrawWhiteboxParts(original, ['background','avatar:user','avatar:ai','bubbles']);
  expect(css).not.toMatch(wallpaper);
  expect(css).not.toMatch(/\.sully-bubble-|\.sully-chat-avatar-wrap::after|\.sully-chat-root::before/);
  expect(css).toContain('.sully-chat-inputbar::before');
  expect(css).toContain('--knit-cloth:');
 });

 it('recognizes the installed outfit and restores its illustrations from an exported file', async () => {
  const preset = read();
  const parts = Object.keys(preset.parts) as DecorationPart[];
  const theme = {} as any;
  const apply = (value: typeof preset, id: string) => decorationPatches(value, parts, 'character', {id} as any, theme);
  const {character, bubble} = await apply(preset, 'first');
  const char = {id:'first', ...character} as any;
  expect(await createWardrobeUsageReader(theme, char, bubble!, {})(preset)).toBe('使用中');
  const exported = await exportDecoration(preset.name, theme, char, bubble!);
  expect(exported.parts.css).not.toContain('blobref:');
  const imported = await readDecorationFile(new File([JSON.stringify(exported)], 'snow-knit.json'));
  if (imported.kind !== 'preset') throw Error('Expected a decoration preset');
  const restored = await apply(imported.preset, 'second');
  expect(await portableCssImages(restored.character.chromeCustomCss!)).toBe(preset.parts.css);
  expect(restored.bubble?.ai).toEqual(bubble?.ai);
  expect(restored.bubble?.user).toEqual(bubble?.user);
 });
});
