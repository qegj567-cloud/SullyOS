// 跑团存档里的「当前地点」。模型没给起始地点时，旧版本写进存档的是英文占位，
// 这些占位不是真实地点：界面上不显示，提示词里也按「没有地点」处理。
const LEGACY_PLACEHOLDER_LOCATIONS = new Set(['Unknown', 'Start Point']);

export const displayGameLocation = (location: string | undefined | null): string => {
    const trimmed = (location || '').trim();
    return LEGACY_PLACEHOLDER_LOCATIONS.has(trimmed) ? '' : trimmed;
};
