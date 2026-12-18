import type {OSTheme} from '../types';

export function isSpecialHome(skin:OSTheme['skin']):skin is keyof NonNullable<OSTheme['homeShortcuts']> {
    return skin==='homely' || skin==='tamagotchi' || skin==='mobilegame' || skin==='companion';
}

// All four illustrated home screens share this widget board. Seed one
// complete page without writing any settings on first visit.
const initialPage:NonNullable<OSTheme['homeWidgetPage']> = {
    launcherRemovedWidgets:['widget:calendar'],
    launcherLayouts:{portrait:{items:[
        {id:'widget:clock',col:0,row:0,page:0,w:2,h:2},
        {id:'widget:music',col:2,row:0,page:0},
        {id:'widget:character',col:0,row:2,page:0},
        {id:'widget:schedule',col:0,row:3,page:0},
    ]}},
};

// Keep the widget registry, custom templates, wallpaper and styling shared.
// Project only the board fields. Never bring in grid apps or decoration slots.
export function homeWidgetTheme(theme:OSTheme):OSTheme {
    const page=theme.homeWidgetPage ?? initialPage;
    return {
        ...theme,
        launcherLayouts:page.launcherLayouts ?? initialPage.launcherLayouts,
        launcherWidgetInstances:page.launcherWidgetInstances,
        launcherRemovedWidgets:page.launcherRemovedWidgets ?? initialPage.launcherRemovedWidgets,
        launcherMusicVisible:page.launcherMusicVisible,
        launcherAppOrder:undefined, launcherPinwheelOrder:undefined,
        launcherWidgets:undefined, desktopDecorations:undefined,
    };
}

export function homeWidgetPatch(theme:OSTheme,patch:Partial<OSTheme>):Partial<OSTheme> {
    const next={...homeWidgetTheme(theme),...patch};
    return {homeWidgetPage:{
        launcherLayouts:next.launcherLayouts,
        launcherWidgetInstances:next.launcherWidgetInstances,
        launcherRemovedWidgets:next.launcherRemovedWidgets,
        launcherMusicVisible:next.launcherMusicVisible,
    }};
}
