// 应用管理里「已给出的授权」一块用到的纯函数：列出给过哪些角色、收回授权、档位选项。
// 写入的「不再询问」按「入口 id|角色 id」记（不分角色的目标只记入口 id），见 hostApi.ts 的写入分支；
// 识图、语音合成的「不再提醒」同样的写法（语音合成带角色，识图只记用途 id）。
import { customAppSecretKey } from './network';
import type { CustomAppGrants, CustomAppNetworkSecret } from './types';

/** 给过任何一项按角色授权的角色。取几处的并集：哪怕只剩某一处还挂着，也要显示出来让用户收得回。 */
export const grantedCharacterIds = (grants: CustomAppGrants): string[] =>
  [...new Set([...(grants.characters ?? []), ...(grants.chatRead ?? []), ...(grants.memoryRecall ?? []), ...(grants.calendarRead ?? [])])];

/** 一项写入的「不再询问」或识图、语音合成的「不再提醒」拆成入口（用途）和角色。id 里不会有「|」（manifest 校验只收小写字母、数字和横线）。 */
export function parseWriteNoAsk(key: string): { purposeId: string; characterId?: string } {
  const at = key.indexOf('|');
  return at < 0 ? { purposeId: key } : { purposeId: key.slice(0, at), characterId: key.slice(at + 1) };
}

/**
 * 收回一个角色：挑选、读聊天、读取记忆、读纪念日几处一起去掉，它名下写入的「不再询问」、语音合成的「不再提醒」和「供角色使用」的开关也一起去掉。
 * 后几样不连带收回的话，同一个角色以后再被挑上，写入、朗读会直接跳过确认，它的私聊也会不经用户打开就带上这个 App。
 */
export function revokeCustomAppCharacter(grants: CustomAppGrants, characterId: string): CustomAppGrants {
  const without = (list: string[] | undefined) => list?.filter((id) => id !== characterId);
  return {
    ...grants,
    characters: without(grants.characters),
    chatRead: without(grants.chatRead),
    memoryRecall: without(grants.memoryRecall),
    calendarRead: without(grants.calendarRead),
    ...(grants.writeNoAsk ? { writeNoAsk: grants.writeNoAsk.filter((key) => parseWriteNoAsk(key).characterId !== characterId) } : {}),
    ...(grants.mediaNoAsk ? { mediaNoAsk: grants.mediaNoAsk.filter((key) => parseWriteNoAsk(key).characterId !== characterId) } : {}),
    ...(grants.shortcutCharacters ? { shortcutCharacters: without(grants.shortcutCharacters) } : {}),
  };
}

const toggled = (list: string[] | undefined, id: string, on: boolean): string[] => {
  const rest = (list ?? []).filter((item) => item !== id);
  return on ? [...rest, id] : rest;
};

/** 「供角色使用」里一个角色的私聊的开关。 */
export const setCustomAppShortcutCharacter = (grants: CustomAppGrants, characterId: string, on: boolean): CustomAppGrants =>
  ({ ...grants, shortcutCharacters: toggled(grants.shortcutCharacters, characterId, on) });

/** 「供角色使用」里一个群的开关。 */
export const setCustomAppShortcutGroup = (grants: CustomAppGrants, groupId: string, on: boolean): CustomAppGrants =>
  ({ ...grants, shortcutGroups: toggled(grants.shortcutGroups, groupId, on) });

/** 收回一项写入的「不再询问」。 */
export const revokeCustomAppWriteNoAsk = (grants: CustomAppGrants, key: string): CustomAppGrants =>
  ({ ...grants, writeNoAsk: grants.writeNoAsk?.filter((item) => item !== key) });

/** 收回一项识图或语音合成的「不再提醒」。 */
export const revokeCustomAppMediaNoAsk = (grants: CustomAppGrants, key: string): CustomAppGrants =>
  ({ ...grants, mediaNoAsk: grants.mediaNoAsk?.filter((item) => item !== key) });

/** 收回一个同意过连接的主机，下次再连重新问。 */
export const revokeCustomAppNetworkHost = (grants: CustomAppGrants, host: string): CustomAppGrants =>
  ({ ...grants, networkHosts: grants.networkHosts?.filter((item) => item !== host) });

/** 改一把密钥；给空的就是删掉。返回新的一份，别的密钥不动。 */
export function editCustomAppSecret(values: Record<string, string> | undefined, secret: CustomAppNetworkSecret, value: string): Record<string, string> {
  const { [customAppSecretKey(secret)]: _old, ...rest } = values ?? {};
  const text = value.trim();
  return text ? { ...rest, [customAppSecretKey(secret)]: text } : rest;
}

/** 档位加上当前值，去重后从小到大。当前值可能是以前存下的、不在档位里的数。 */
export const stepsWithCurrent = (steps: number[], current: number): number[] =>
  [...new Set([...steps, current])].sort((a, b) => a - b);
