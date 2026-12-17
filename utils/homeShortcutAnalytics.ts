import type {OSTheme} from '../types';
import {trackEvent} from './analytics';

function skinLabel(skin:OSTheme['skin']){
    switch(skin){
        case 'homely':return '居家';
        case 'mobilegame':return '手游';
        case 'companion':return '陪伴';
        case 'tamagotchi':return '电子宠物';
    }
}

export function trackHomeShortcut(action:'打开'|'替换'|'还原'|'保存失败',skin:OSTheme['skin']){
    const label=skinLabel(skin);
    if(!label)return;
    switch(action){
        case '打开':trackEvent('特殊桌面常用应用',{皮肤:label,动作:'打开'});break;
        case '替换':trackEvent('特殊桌面常用应用',{皮肤:label,动作:'替换'});break;
        case '还原':trackEvent('特殊桌面常用应用',{皮肤:label,动作:'还原'});break;
        case '保存失败':trackEvent('特殊桌面常用应用',{皮肤:label,动作:'保存失败'});break;
    }
}

export function trackWidgetPage(skin:OSTheme['skin'],swiped:boolean){
    const label=skinLabel(skin);
    if(label)trackEvent('打开特殊桌面组件页',{皮肤:label,方式:swiped?'滑动':'键盘'});
}
