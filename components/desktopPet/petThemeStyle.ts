import {contrastRatio} from '../../utils/accentTokens';
import type {PetTheme} from '../../utils/desktopPet/theme';

// The stage and the sample bubble share one palette. Never override the app's
// separate day/night controls or the studio artwork itself.
export function petThemeStyle(theme: PetTheme) {
    if (!theme.startsWith('#')) return undefined;
    const tint = (amount: number, base = 255) => '#' + [1, 3, 5].map(i =>
        Math.round(base + (parseInt(theme.slice(i, i + 2), 16) - base) * amount)
            .toString(16).padStart(2, '0')).join('');
    const soft = tint(.17);
    let deep: string = theme;
    for (let i = 9; i >= 0 && contrastRatio(deep, soft) < 4.5; i--) deep = tint(i / 10, 0);
    return {
        '--pet-ink': tint(.25, 29),
        '--pet-muted': tint(.20, 65),
        '--pet-line': tint(.30),
        '--pet-line-strong': contrastRatio(theme, '#ffffff') < 1.5 ? tint(.82, 0) : theme,
        '--pet-surface-soft': tint(.09),
        '--pet-accent': deep,
        '--pet-accent-deep': deep,
        '--pet-accent-soft': soft,
    };
}
