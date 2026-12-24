const firstCharacter = (text: string): string => typeof Intl !== 'undefined' && 'Segmenter' in Intl
    ? new Intl.Segmenter().segment(text)[Symbol.iterator]().next().value?.segment ?? '' : Array.from(text)[0] ?? '';

/** 按名字首字生成的纯色字母头像（data URL），新建角色、默认用户和救援导入共用。 */
export const generateAvatar = (seed: string) => {
    const colors = ['FF9AA2', 'FFB7B2', 'FFDAC1', 'E2F0CB', 'B5EAD7', 'C7CEEA', 'e2e8f0', 'fcd34d', 'fca5a5'];
    const color = colors[(seed.charCodeAt(0) || 0) % colors.length];
    // 首字按完整字符取，表情不能切成半个；在 SVG 和 data: 地址里有特殊含义的符号转成实体再编码
    const letter = firstCharacter(seed.trim()).toUpperCase().replace(/[&<>"'#%]/g, char => encodeURIComponent(`&#${char.charCodeAt(0)};`));
    return `data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><rect width="100" height="100" fill="%23${color}"/><text x="50" y="55" font-family="sans-serif" font-weight="bold" font-size="50" text-anchor="middle" dy=".3em" fill="white" opacity="0.9">${letter}</text></svg>`;
};
