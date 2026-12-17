import {DEV_ONLY_APP_IDS, INSTALLED_APPS, isAppInPackage} from '../constants';
import {AppID, type OSTheme} from '../types';

type HomeShortcuts = NonNullable<OSTheme['homeShortcuts']>;
export type ShortcutSkin = keyof HomeShortcuts;

// Keep slot names independent of order. The same app can occur in more
// than one part of a home screen, each with its own original action.
const slots = (prefix: string, ...ids: AppID[]): Record<string, AppID> =>
  Object.fromEntries(ids.map(id => [prefix + '-' + id, id]));

const defaults: Record<ShortcutSkin, Record<string, AppID>> = {
  homely: slots('homely', AppID.Call, AppID.CheckPhone, AppID.Date),
  tamagotchi: {
    'tamagotchi-world-vr': AppID.VRWorld,
    ...slots('tamagotchi', AppID.Call),
    ...slots('tamagotchi-dock', AppID.Date, AppID.Character, AppID.MemoryPalace, AppID.Settings),
  },
  mobilegame: {
    ...slots('mobilegame-quick', AppID.Character, AppID.MemoryPalace, AppID.Call, AppID.Room),
    ...slots('mobilegame-grid', AppID.CheckPhone, AppID.Date, AppID.VRWorld, AppID.Bank, AppID.Schedule, AppID.Settings),
    ...slots('mobilegame-dock', AppID.Chat, AppID.Character, AppID.Social, AppID.Appearance),
  },
  companion: {
    ...slots('companion-rail', AppID.Call, AppID.Character, AppID.Appearance),
    ...slots('companion-dock', AppID.Chat, AppID.Schedule, AppID.VRWorld, AppID.Settings),
    ...slots('companion-otome-rail', AppID.Appearance, AppID.CheckPhone, AppID.Date, AppID.Call),
    ...slots('companion-otome-dock', AppID.Chat, AppID.Date, AppID.SpecialMoments),
    ...slots('companion-cat-rail', AppID.Appearance, AppID.Date, AppID.Call),
    ...slots('companion-cat-dock', AppID.Chat, AppID.SpecialMoments, AppID.Settings),
    ...slots('companion-magazine-rail', AppID.Appearance),
    ...slots('companion-magazine-dock', AppID.Chat, AppID.Date, AppID.SpecialMoments),
    ...slots('companion-archive-rail', AppID.Appearance),
    ...slots('companion-archive-dock', AppID.Chat, AppID.Date, AppID.SpecialMoments, AppID.Settings),
    ...slots('companion-idol-rail', AppID.Appearance),
    ...slots('companion-idol-dock', AppID.Chat, AppID.Call, AppID.SpecialMoments, AppID.Music),
  },
};

export const homeShortcutApps = INSTALLED_APPS.filter(app =>
  app.id !== AppID.Launcher && !DEV_ONLY_APP_IDS.has(app.id) && isAppInPackage(app.id));
export const homeShortcutById = new Map(homeShortcutApps.map(app => [app.id, app]));

export function isShortcutSkin(skin: OSTheme['skin']): skin is ShortcutSkin {
  return !!skin && Object.hasOwn(defaults, skin);
}

// Never let shared presets introduce new slots, arbitrary strings, hidden
// apps or package-specific destinations that can't be opened here.
export function cleanHomeShortcuts(value: OSTheme['homeShortcuts']): OSTheme['homeShortcuts'] {
  if (!value || typeof value !== 'object') return;
  const result: HomeShortcuts = {};
  for (const skin of Object.keys(defaults) as ShortcutSkin[]) {
    const saved = value[skin];
    if (!saved || typeof saved !== 'object') continue;
    for (const [slot, fallback] of Object.entries(defaults[skin])) {
      const id = saved[slot];
      if (id !== fallback && homeShortcutById.has(id)) (result[skin] ??= {})[slot] = id;
    }
  }
  return Object.keys(result).length ? result : undefined;
}

export function withCleanHomeShortcuts<T extends Partial<OSTheme>>(theme: T): T {
  if (theme?.homeShortcuts === undefined) return theme;
  const result = {...theme};
  const clean = cleanHomeShortcuts(theme.homeShortcuts);
  if (clean) result.homeShortcuts = clean;
  else delete result.homeShortcuts;
  return result;
}

export function assignHomeShortcut(value: OSTheme['homeShortcuts'], skin: ShortcutSkin, slot: string, id: AppID) {
  return cleanHomeShortcuts({...value, [skin]: {...value?.[skin], [slot]: id}});
}
