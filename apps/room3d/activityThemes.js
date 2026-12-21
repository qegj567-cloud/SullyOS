export const activityThemes=[
 {key:'halloween',name:'万圣节小屋',icon:'🎃',pack:'halloween-furniture'},
 {key:'christmas',name:'圣诞小屋',icon:'🎄',pack:'christmas'},
];
export const activityTheme=key=>activityThemes.find(theme=>theme.key===key);
export const furniturePack=id=>activityThemes.find(theme=>id?.startsWith(theme.key+'_'))?.pack;
