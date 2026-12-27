import type { CharacterProfile } from '../types';

type UpdateCharacter = (id: string, updates: (latest: CharacterProfile) => Partial<CharacterProfile>) => Promise<void>;

/**
 * 把生成结果写回发起时的那位角色：在写入那一刻基于最新资料合并，只给出这次生成的字段。
 * 角色已被删除时 updateCharacter 不写也不报错，这里返回 false，调用方不能当成功；写库失败照常抛出。
 */
export async function writeBackToCharacter(
    updateCharacter: UpdateCharacter,
    charId: string,
    patch: (latest: CharacterProfile) => Partial<CharacterProfile>,
): Promise<boolean> {
    let found = false;
    await updateCharacter(charId, latest => {
        found = true;
        return patch(latest);
    });
    return found;
}
