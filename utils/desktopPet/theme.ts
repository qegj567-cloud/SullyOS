type Builtin = 'sakura' | 'mint' | 'peach';
export type PetTheme = Builtin | `#${string}`;

// Keep the original IDs and their existing CSS palettes in old saves.
const original = {
    sakura: '#f195ae', mint: '#69bcb2', peach: '#f1a274',
} as const;

export const petThemes: ReadonlyArray<{id: PetTheme; label: string}> = [
    {id: 'sakura', label: '樱花牛奶'},
    {id: 'mint', label: '薄荷苏打'},
    {id: 'peach', label: '奶油蜜桃'},
    {id: '#edc560', label: '蜂蜜柠檬'},
    {id: '#a3c37c', label: '抹茶'},
    {id: '#62bbd6', label: '晴空'},
    {id: '#7897dd', label: '雾蓝'},
    {id: '#b19be3', label: '紫藤'},
    {id: '#d47b92', label: '莓果'},
    {id: '#b38a76', label: '奶咖'},
    {id: '#9299a7', label: '银灰'},
    {id: '#393e52', label: '墨蓝'},
];

export function parsePetTheme(value: unknown): PetTheme | undefined {
    if (value === 'sakura' || value === 'mint' || value === 'peach') return value;
    if (typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value)) return value.toLowerCase() as PetTheme;
}

export function petThemeHex(theme: PetTheme) {
    return theme === 'sakura' || theme === 'mint' || theme === 'peach' ? original[theme] : theme;
}

export function petThemeKind(value: unknown) {
    const theme = parsePetTheme(value);
    if (!theme || !theme.startsWith('#')) return '原三色';
    return petThemes.some(t => t.id === theme) ? '新增预设' : '自定义';
}
