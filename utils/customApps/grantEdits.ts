// 应用管理里「已给出的授权」一块用到的纯函数：列出给过哪些角色、收回授权、档位选项。
import type { CustomAppGrants } from './types';

/** 给过任何一项按角色授权的角色。取三处的并集：哪怕只剩某一处还挂着，也要显示出来让用户收得回。 */
export const grantedCharacterIds = (grants: CustomAppGrants): string[] =>
  [...new Set([...(grants.characters ?? []), ...(grants.chatRead ?? []), ...(grants.memoryRecall ?? [])])];

/** 收回一个角色：挑选、读聊天、召回记忆三处一起去掉。 */
export function revokeCustomAppCharacter(grants: CustomAppGrants, characterId: string): CustomAppGrants {
  const without = (list: string[] | undefined) => list?.filter((id) => id !== characterId);
  return { ...grants, characters: without(grants.characters), chatRead: without(grants.chatRead), memoryRecall: without(grants.memoryRecall) };
}

/** 档位加上当前值，去重后从小到大。当前值可能是以前存下的、不在档位里的数。 */
export const stepsWithCurrent = (steps: number[], current: number): number[] =>
  [...new Set([...steps, current])].sort((a, b) => a - b);
