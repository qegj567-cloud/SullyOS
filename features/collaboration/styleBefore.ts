import { parse, type ChildNode, type Root } from 'postcss';
import type { CharacterProfile, CollaborationGlobalStyleBefore, CollaborationOutfitBefore, OSTheme } from '../../types';
import { stopBeautyUsage } from '../../utils/beautyUsage';
import { splitCssSelectors } from '../../utils/cssRuleSelectors';
import { DB } from '../../utils/db';
import { decorationSelection } from '../../utils/decorationPriority';
import { fnv1a32Hex } from '../../utils/memoryPalace/trace';
import { embeddedWhiteboxParts, followedWhiteboxCss, withdrawWhiteboxParts, type WhiteboxPart } from '../../utils/whiteboxParts';
import type { CollaborationMakerKind } from './types';

/**
 * 「使用」会换掉原样式的几类作品，换之前留一份，预览页可以恢复。
 *
 * 气泡、白框、心象卡合成一份「角色聊天装扮」：白框里可以写气泡和心象的规则，换气泡又会把白框里的气泡规则抽走，
 * 分开留底会互相覆盖、退错东西。记在角色自己身上，随角色备份、迁入和删除；角色卡不带（utils/characterCard.ts）。
 *
 * 日记本、日程卡、组件样式是整机共用的，互不牵连，各留一份。单独存一格，不放进主题：
 * 主题会被存成外观预设、分享给别人，留底不该跟着走。
 */
const GLOBAL_FIELDS: Partial<Record<CollaborationMakerKind, { field: 'journalAppearance' | 'scheduleCardAppearance' | 'launcherWidgetCss'; part?: WhiteboxPart }>> = {
  'journal-css': { field: 'journalAppearance', part: 'journal' },
  'schedule-css': { field: 'scheduleCardAppearance', part: 'schedule' },
  'launcher-widget-css': { field: 'launcherWidgetCss' },
};
const OUTFIT_KINDS: readonly CollaborationMakerKind[] = ['bubble-theme', 'whitebox-css', 'psyche-css'];
const GLOBAL_KEY = 'collab_style_before';

export const styleScopeOf = (kind: CollaborationMakerKind): 'character' | 'global' | null => (
  OUTFIT_KINDS.includes(kind) ? 'character' : GLOBAL_FIELDS[kind] ? 'global' : null
);

const fingerprint = (value: unknown): string => {
  const text = JSON.stringify(value ?? null);
  return `${text.length}:${fnv1a32Hex(text)}`;
};

// ─── 比较两份 CSS ───

/** 里面的声明要合在一起才成立，整块算一条：拆开补会得到半套字体或半段动画。 */
const WHOLE_BLOCK = /^(?:font-face|(?:-\w+-)?keyframes|property|counter-style)$/i;
const tidy = (text: string): string => text.replace(/\s+/g, ' ').trim();

/** 一条声明（或一整块字体、动画）和它的身份：外层条件 + 选择器 + 声明。选择器写成一组时，每个选择器各算一条。 */
interface CssUnit { node: ChildNode; keys: string[] }
const cssUnits = (root: Root): CssUnit[] => {
  const units: CssUnit[] = [];
  const visit = (nodes: ChildNode[] | undefined, paths: string[]): void => nodes?.forEach(node => {
    if (node.type === 'comment') return;
    if (node.type === 'decl' || (node.type === 'atrule' && (!node.nodes || WHOLE_BLOCK.test(node.name)))) {
      units.push({ node, keys: paths.map(path => `${path}${tidy(node.toString())}`) });
      return;
    }
    const names = node.type === 'rule' ? splitCssSelectors(node.selector).map(tidy) : [`@${node.name} ${tidy(node.params)}`];
    visit(node.nodes, paths.flatMap(path => names.map(name => `${path}${name}{`)));
  });
  visit(root.nodes, ['']);
  return units;
};

/**
 * 白框的规则被抽走、又补回来之后，用到的变量会重复出现，没用到的变量会少掉，写法和原来不一样、内容却没变。
 * 按声明去重再比，就不会把这种变化当成换了白框。没写完、解析不了的 CSS 按全文比。
 */
const cssFingerprint = (css: string): string => {
  try { return fingerprint([...new Set(cssUnits(parse(css, { from: undefined })).flatMap(unit => unit.keys))].sort()); } catch { return fingerprint(tidy(css)); }
};

/** extra 里 css 还没有的那些声明。已经有的不再添一遍，否则每用一次、恢复一次就多一份。 */
const missingCss = (extra: string, css: string): string => {
  try {
    const present = new Set(cssUnits(parse(css, { from: undefined })).flatMap(unit => unit.keys));
    const root = parse(extra, { from: undefined });
    cssUnits(root).forEach(({ node, keys }) => { if (keys.every(key => present.has(key))) node.remove(); });
    const dropEmpty = (nodes: ChildNode[]): void => [...nodes].forEach(node => {
      if (!('nodes' in node) || !node.nodes) return;
      dropEmpty(node.nodes);
      if (!node.nodes.some(child => child.type !== 'comment')) node.remove();
    });
    dropEmpty(root.nodes);
    return root.toString().trim();
  } catch { return extra; /* 解析不了就整段补回，宁可重复也不丢 */ }
};

// ─── 角色聊天装扮 ───

/** 这三类作品直接管的字段，整组一起留、一起恢复。chatWhiteboxBackground 是白框自带的背景。 */
const OUTFIT_FIELDS = ['bubbleStyle', 'chromeCustomCss', 'chatWhiteboxBackground', 'thinkingChainStyle', 'thinkingChainCustomCss', 'thinkingChainCustomColors'] as const;

const partSet = (value: unknown) => new Set<string>(Array.isArray(value) ? value : []);

const readOutfit = (char: CharacterProfile): Record<string, unknown> => ({
  ...Object.fromEntries(OUTFIT_FIELDS.map(key => [key, char[key]])),
  chatBackground: char.chatBackground,
  chatBackgroundStyle: char.chatAppearance?.chatBackgroundStyle,
  chatProfileAppearance: char.chatProfileAppearance,
  chatIndependentParts: char.chatIndependentParts,
  chatFollowWhiteboxParts: char.chatFollowWhiteboxParts,
});

/** 换上之后的样子，用来认出用户后来有没有自己改过，改的是哪一部分。挑聊天背景或名片会把白框里管它们的规则抽走，那不算改了白框。 */
const outfitMarks = (char: CharacterProfile): CollaborationOutfitBefore['applied'] => {
  const independent = partSet(char.chatIndependentParts);
  return {
    outfit: fingerprint([
      cssFingerprint(withdrawWhiteboxParts(char.chromeCustomCss || '', ['background', 'profile'])),
      ...OUTFIT_FIELDS.filter(key => key !== 'chromeCustomCss' && key !== 'chatWhiteboxBackground').map(key => char[key] ?? null),
    ]),
    background: fingerprint([char.chatBackground ?? null, char.chatAppearance?.chatBackgroundStyle ?? null, independent.has('background')]),
    profile: fingerprint([char.chatProfileAppearance ?? null, independent.has('profile')]),
    independent: [...independent],
    following: [...partSet(char.chatFollowWhiteboxParts)],
  };
};

/**
 * 恢复后这个角色该有的字段。气泡、白框、心象整组回到留底；聊天背景和名片只在换装扮时被连带改过，
 * 用户后来自己挑了的就保留他挑的，并照 decorationSelection 的规则让恢复出来的白框给它让位。
 */
const restoredOutfit = (char: CharacterProfile, { fields, applied }: CollaborationOutfitBefore): Partial<CharacterProfile> => {
  const now = outfitMarks(char);
  const embedded = embeddedWhiteboxParts(char.chromeCustomCss || '');
  // 现在的白框自带这一部分时，变化来自换白框，不是用户单独挑的
  const pickedByUser = (part: 'background' | 'profile') => now[part] !== applied[part] && !embedded.has(part);
  const grouped = new Set(['bubbles', 'psyche', 'background', 'profile']);
  const partsOf = (before: unknown, current: string[], used: string[]): WhiteboxPart[] | undefined => {
    const old = partSet(before);
    const kept = [...new Set([...old, ...current])].filter(part => (
      grouped.has(part) || current.includes(part) === used.includes(part) ? old.has(part) : current.includes(part)
    ));
    return kept.length || Array.isArray(before) ? kept as WhiteboxPart[] : undefined;
  };
  const { chatBackgroundStyle: _style, ...appearance } = char.chatAppearance ?? {};
  const chatAppearance = { ...appearance, ...(fields.chatBackgroundStyle === undefined ? {} : { chatBackgroundStyle: fields.chatBackgroundStyle }) };
  let next = {
    ...char,
    ...Object.fromEntries(OUTFIT_FIELDS.map(key => [key, fields[key]])),
    chatBackground: fields.chatBackground,
    chatAppearance: Object.keys(chatAppearance).length ? chatAppearance : undefined,
    chatProfileAppearance: fields.chatProfileAppearance,
    chatIndependentParts: partsOf(fields.chatIndependentParts, now.independent, applied.independent),
    chatFollowWhiteboxParts: partsOf(fields.chatFollowWhiteboxParts, now.following, applied.following),
  } as CharacterProfile;
  const pick = (patch: Partial<CharacterProfile>) => { next = { ...next, ...decorationSelection(next, patch, 'character') } as CharacterProfile; };
  if (pickedByUser('background')) {
    pick(now.independent.includes('background')
      ? { chatBackground: char.chatBackground, chatAppearance: { ...next.chatAppearance, chatBackgroundStyle: char.chatAppearance?.chatBackgroundStyle } }
      : { chatBackground: undefined });
  }
  if (pickedByUser('profile')) pick({ chatProfileAppearance: char.chatProfileAppearance });
  return {
    ...Object.fromEntries(OUTFIT_FIELDS.map(key => [key, next[key]])),
    chatBackground: next.chatBackground,
    chatAppearance: next.chatAppearance,
    chatProfileAppearance: next.chatProfileAppearance,
    chatFollowWhiteboxParts: next.chatFollowWhiteboxParts,
    // 带上这一项，updateCharacter 就原样写入，不再推算一遍连带字段
    chatIndependentParts: next.chatIndependentParts,
  };
};

/** 换上装扮时要写的全部字段，留底也在里面，一次写库。 */
const appliedOutfit = (char: CharacterProfile, patch: Partial<CharacterProfile>): Partial<CharacterProfile> => {
  const saved = char.collabStyleBefore;
  // 现在用的整组还是协同上次换上的样子：沿用最早那份。用户自己动过其中任何一项：以他现在的整组重新留
  const original = saved && outfitMarks(char).outfit === saved.applied.outfit ? { ...char, ...restoredOutfit(char, saved) } : char;
  const changed = decorationSelection(char, patch, 'character') as Partial<CharacterProfile>;
  const next = { ...char, ...changed };
  return {
    ...changed,
    chatIndependentParts: next.chatIndependentParts,
    collabStyleBefore: { fields: readOutfit(original), applied: outfitMarks(next) },
  };
};

// ─── 整机共用的样式 ───

/** 全局白框去掉日记和日程的规则之后剩下的部分，用来认出用户有没有换过白框。 */
const whiteboxBase = (theme: OSTheme): string => cssFingerprint(withdrawWhiteboxParts(theme.chatChromeCustomCss || '', ['journal', 'schedule']));

const rememberGlobal = (before: CollaborationGlobalStyleBefore, theme: OSTheme, kind: CollaborationMakerKind, patch: Partial<OSTheme>): CollaborationGlobalStyleBefore => {
  const { field, part } = GLOBAL_FIELDS[kind]!;
  const previous = before[kind];
  const continued = previous?.applied === fingerprint(theme[field]) ? previous : undefined;
  // 单独设日记或日程的样式，会把全局白框里管它的规则抽走；只留抽走的那一段，恢复时不动白框的其他部分
  const rules = part && followedWhiteboxCss(theme.chatChromeCustomCss || '', [part]);
  const whitebox = rules ? { rules, base: whiteboxBase(theme) } : continued?.whitebox;
  return {
    ...before,
    [kind]: { applied: fingerprint(patch[field]), value: continued ? continued.value : theme[field], ...(whitebox ? { whitebox } : {}) },
  };
};

const restoredGlobal = (theme: OSTheme, kind: CollaborationMakerKind, saved: NonNullable<CollaborationGlobalStyleBefore[string]>): Partial<OSTheme> => {
  const { field, part } = GLOBAL_FIELDS[kind]!;
  const css = theme.chatChromeCustomCss || '';
  const patch = { [field]: saved.value } as Partial<OSTheme>;
  if (!part) return patch;
  if (saved.whitebox && saved.whitebox.base === whiteboxBase(theme)) {
    const rest = withdrawWhiteboxParts(css, [part]).trim();
    return { ...patch, chatChromeCustomCss: [rest, missingCss(saved.whitebox.rules, rest)].filter(Boolean).join('\n') };
  }
  // 用户换了另一份白框，里面也管着这一部分：把白框一起写明，updateTheme 就不会去抽它的规则
  return embeddedWhiteboxParts(css).has(part) ? { ...patch, chatChromeCustomCss: css } : patch;
};

export const loadGlobalStyleBefore = async (): Promise<CollaborationGlobalStyleBefore> => (
  await DB.getAssetRaw(GLOBAL_KEY) ?? {}
);

// ─── 对外 ───

/** 有没有可以恢复的留底；有的话，用户使用之后有没有自己改过，确认框要说清。 */
export const styleBeforeState = (
  kind: CollaborationMakerKind,
  { character, theme, globalBefore }: { character?: CharacterProfile; theme?: OSTheme; globalBefore: CollaborationGlobalStyleBefore },
): { edited: boolean } | null => {
  if (styleScopeOf(kind) === 'character') {
    const saved = character?.collabStyleBefore;
    return saved ? { edited: outfitMarks(character!).outfit !== saved.applied.outfit } : null;
  }
  const saved = globalBefore[kind];
  const global = GLOBAL_FIELDS[kind];
  return saved && global ? { edited: !!theme && fingerprint(theme[global.field]) !== saved.applied } : null;
};

interface StyleWriters {
  theme: OSTheme;
  updateTheme: (patch: Partial<OSTheme>) => Promise<void> | void;
  updateCharacter: (id: string, patch: (current: CharacterProfile) => Partial<CharacterProfile>) => Promise<void>;
}

/** 换上作品的样式。整机的那份留底写好了才换，写不进去就不换。 */
export const applyWorkStyle = async (
  { theme, updateTheme, updateCharacter }: StyleWriters,
  kind: CollaborationMakerKind,
  patch: Partial<CharacterProfile> | Partial<OSTheme>,
  characterId?: string,
): Promise<void> => {
  if (styleScopeOf(kind) === 'global') {
    await DB.saveAssetRaw(GLOBAL_KEY, rememberGlobal(await loadGlobalStyleBefore(), theme, kind, patch as Partial<OSTheme>));
    await updateTheme(patch as Partial<OSTheme>);
    return;
  }
  if (!characterId) return;
  await updateCharacter(characterId, current => appliedOutfit(current, patch as Partial<CharacterProfile>));
  // 按函数写入时 updateCharacter 不知道改了哪些字段，正在使用的分享作品由这里停止记录
  if (kind !== 'psyche-css') stopBeautyUsage(`chat:${characterId}`);
};

/** 恢复使用前的样式，并清掉这份留底。没有留底时返回 false。 */
export const restoreWorkStyle = async (
  { theme, updateTheme, updateCharacter }: StyleWriters,
  kind: CollaborationMakerKind,
  characterId?: string,
): Promise<boolean> => {
  if (styleScopeOf(kind) === 'global') {
    const { [kind]: saved, ...rest } = await loadGlobalStyleBefore();
    if (!saved) return false;
    await updateTheme(restoredGlobal(theme, kind, saved));
    await DB.saveAssetRaw(GLOBAL_KEY, rest);
    return true;
  }
  if (!characterId) return false;
  let found = false;
  await updateCharacter(characterId, current => {
    const saved = current.collabStyleBefore;
    found = !!saved;
    return saved ? { ...restoredOutfit(current, saved), collabStyleBefore: undefined } : {};
  });
  if (found) stopBeautyUsage(`chat:${characterId}`);
  return found;
};
