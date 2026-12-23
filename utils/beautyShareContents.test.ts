import {expect,it} from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {beautyShareContents,incomingAppearanceTheme,mergeAppliedTheme,presetSelectionAnalytics,selectBeautyShareContents} from './beautyShareContents';
import {customAppWidgetKeeper} from './customApps/widgets';
const pack={type:'sully_appearance_preset',version:1,name:'作品',theme:{wallpaper:'image',chatSound:{src:'personal-sound'},chatDefaultBubbleStyle:'b1',chatChromeCustomCss:'/* @sully-sound {"src":"personal"} */ .header{color:red} /* @sully-sound {"src":"second"} */'},chatThemes:[{id:'b1',name:'蓝'},{id:'b2',name:'粉'}]};
it('keeps all supported contents by default and exposes what will be shared',()=>{
 expect(selectBeautyShareContents(pack)).toEqual(pack);expect(beautyShareContents(pack).map(x=>x.key)).toEqual(['theme','desktop','css','layout','bubbles','sound']);
});
it('exports only the active wallpaper, even when a whitebox image is held for reset',()=>{
 const theme={...pack.theme,chatBackground:'picked',chatWhiteboxBackground:{image:'private',style:'paper'}};
 expect(selectBeautyShareContents({...pack,theme}).theme).not.toHaveProperty('chatWhiteboxBackground');
 expect(mergeAppliedTheme(pack.theme,theme,{background:false,css:false}).chatWhiteboxBackground).toEqual(theme.chatWhiteboxBackground);
});
it('omits deselected sound and bubbles only in the outgoing copy, including embedded sound directives',()=>{
 const original=structuredClone(pack);const result=selectBeautyShareContents(pack,{sound:false,bubbles:false});
 expect(result.theme).not.toHaveProperty('chatSound');expect(result.theme.chatChromeCustomCss).not.toContain('sully-sound');
 expect(result.theme.chatChromeCustomCss).toContain('.header{color:red}');expect(result.theme.wallpaper).toBe('image');
 expect(result).not.toHaveProperty('chatThemes');expect(result.theme).not.toHaveProperty('chatDefaultBubbleStyle');expect(pack).toEqual(original);
});
it('keeps bubbles when only sound is unchecked and vice versa',()=>{
 expect(selectBeautyShareContents(pack,{sound:false,bubbles:true}).chatThemes).toEqual(pack.chatThemes);
 expect(selectBeautyShareContents(pack,{sound:true,bubbles:false}).theme.chatSound).toEqual(pack.theme.chatSound);
});
it('also allows omitting a chat outfit sound and an explicit mute',()=>{
 const chat={format:'sullyos-chat-decoration',parts:{css:'.header{}',sound:null,bubbles:{name:'气泡'}}};
 expect(beautyShareContents(chat).some(x=>x.key==='sound')).toBe(true);
 expect(selectBeautyShareContents(chat,{sound:false,bubbles:false}).parts).toEqual({css:'.header{}'});
});

it('lists every structured whitebox part and keeps only checked sections',()=>{
 const whitebox={format:'sullyos-chat-decoration',parts:{css:'.header{color:red} /* sully-composer:avatar */ .frame{} /* end-sully-composer:avatar */ /* sully-composer:background */ .bg{} /* end-sully-composer:background */',layout:{chatAvatarShape:'square'},bubbles:{name:'粉'},background:{image:'background'},psyche:{styleId:'echo'},sound:{src:'bell'}}};
 expect(beautyShareContents(whitebox).map(x=>x.key)).toEqual(['css','layout','bubbles','avatar','background','psyche','sound']);
 const selected=selectBeautyShareContents(whitebox,{css:false,layout:false,bubbles:false,background:false,sound:false});
 expect(Object.keys(selected.parts).sort()).toEqual(['css','psyche']);expect(selected.parts.css).toContain('.frame{}');expect(selected.parts.css).not.toContain('.bg{}');expect(selected.parts.css).not.toContain('.header');
});
it('supports each app style and keeps sound declarations when CSS alone is deselected',()=>{
 for(const part of ['date','story','schedule','journal'])expect(beautyShareContents({format:'sullyos-chat-decoration',parts:{[part]:{preset:'paper'}}}).map(x=>x.key)).toEqual([part]);
 const result=selectBeautyShareContents(pack,{css:false});expect(result.theme.chatSound.src).toBe('personal');expect(result.theme.chatChromeCustomCss).toBeUndefined();
});
it('removes each desktop auxiliary section without dropping the base theme',()=>{
 const value={...pack,customIcons:{chat:'icon'},chatLayout:{id:'layout'},theme:{...pack.theme,chatBackground:'bg',chatBackgroundStyle:'plain',chatPsyche:{styleId:'echo'},scheduleCardAppearance:{preset:'paper'},journalAppearance:{preset:'paper'},storyAppearance:{preset:'novel'}}};
 const result=selectBeautyShareContents(value,{icons:false,css:false,layout:false,bubbles:false,background:false,psyche:false,sound:false,schedule:false,journal:false,story:false});
 expect(result.theme).toEqual({wallpaper:'image'});expect(result.customIcons).toBeUndefined();expect(result.chatThemes).toBeUndefined();expect(result.chatLayout).toBeUndefined();
});
// 桌面组件库的几项：布局与组件、自制模板、组件样式、照片组件里的照片
const template=(id:string)=>({id,name:'模板'+id,sizes:['2x2'],html:'<b>x</b>',css:''});
const desktopTheme=()=>({wallpaper:'preset-wall',
 launcherLayouts:{portrait:{pages:1,items:[{id:'app:chat',page:0,col:0,row:0},{id:'widget:photo#a1',page:0,col:0,row:1},{id:'widget:custom:t1#c3',page:0,col:2,row:1}]}},
 launcherAppOrder:['chat'],launcherRemovedWidgets:['widget:clock'],launcherMusicVisible:false,
 launcherWidgetInstances:{'widget:photo#a1':{config:{image:'blobref:secret'}},'widget:chatPreview#b2':{config:{charId:'c1'}},'widget:custom:t1#c3':{},'widget:broken':null},
 launcherCustomWidgets:[template('t1')],launcherWidgetCss:'.sully-widget{color:red}'});
const desktopPack=()=>({type:'sully_appearance_preset',version:1,name:'桌面',theme:desktopTheme()});
it('特殊皮肤组件页只分享组件字段，照片、模板和桌面范围与常规桌面共用选择',()=>{
 const photo='widget:photo#a1', anniversary='widget:anniversary#b2', custom='widget:custom:t1#c3';
 const item=(id:string)=>({id,page:0,col:0,row:0});
 const card={anniversaryId:'a',style:'paper',showAvatars:'true'};
 const page={
  launcherLayouts:{
   portrait:{items:[{...item(photo),secret:'secret'},item(custom),item('capp:secret'),item('chat')]},
   landscape:{items:[item(custom),item(anniversary)]},
  },
  launcherRemovedWidgets:['widget:clock','capp:secret'], launcherMusicVisible:false,
  launcherWidgetInstances:{
   [photo]:{config:{image:'blobref:nested',extra:'secret'},private:'secret'},
   [anniversary]:{config:{...card,image:'blobref:anniversary'}},
   [custom]:{config:{charId:'c2',wallpaper:'secret'}},
   'capp:secret':{config:{image:'blobref:secret'}},
  },
  homeWidgetPage:{wallpaper:'secret'},launcherCustomWidgets:[template('secret')],launcherAppOrder:['secret'],
 };
 const value={...desktopPack(),theme:{...desktopTheme(),homeWidgetPage:page}};
 const selected=(selection:Record<string,boolean>)=>selectBeautyShareContents(value,selection).theme.homeWidgetPage;
 expect(beautyShareContents(value).find(x=>x.key==='photos')!.label).toContain('3 张');
 expect(selected({})).toEqual({
  launcherLayouts:{portrait:{items:[item(photo),item(custom)]},landscape:{items:[item(custom),item(anniversary)]}},
  launcherRemovedWidgets:['widget:clock'],launcherMusicVisible:false,
  launcherWidgetInstances:{[photo]:{config:{}},[anniversary]:{config:card},[custom]:{config:{charId:'c2'}}},
 });
 const noTemplates=selected({templates:false,photos:true});
 expect(noTemplates.launcherLayouts).toEqual({portrait:{items:[item(photo)]},landscape:{items:[item(anniversary)]}});
 expect(noTemplates.launcherWidgetInstances).toEqual({
  [photo]:{config:{image:'blobref:nested'}},[anniversary]:{config:{...card,image:'blobref:anniversary'}},
 });
 expect(selected({desktop:false,photos:true})).toBeUndefined();
 const localPage={launcherMusicVisible:true};
 expect(mergeAppliedTheme(value.theme,{homeWidgetPage:localPage},{desktop:false}).homeWidgetPage).toEqual(localPage);
 expect(mergeAppliedTheme(desktopTheme(),{homeWidgetPage:localPage}).homeWidgetPage).toEqual(localPage);
 expect(mergeAppliedTheme(value.theme,{},{photos:false}).homeWidgetPage).toEqual(selected({}));
 expect(page.launcherWidgetInstances[photo].config.image).toBe('blobref:nested');
});
it('lists the desktop widget parts and marks photos as opt-in',()=>{
 const contents=beautyShareContents(desktopPack());
 expect(contents.map(x=>x.key)).toEqual(['theme','desktop','templates','widgetCss','photos']);
 expect(contents.find(x=>x.key==='photos')).toMatchObject({optIn:true,label:'照片组件里的照片（1 张）'});
 expect(contents.find(x=>x.key==='templates')!.label).toContain('模板t1');
});
it('ships photo widget images only when the author explicitly ticks them',()=>{
 const value=desktopPack();
 // 没有简单打个钩、以及任何没明确写 true 的情况都不带：旧的投稿关联一键更新时不会突然把照片带出去
 for(const selection of [undefined,{},{photos:false},{desktop:true}] as Array<Record<string,boolean>|undefined>){
  const result=selectBeautyShareContents(value,selection);
  expect(JSON.stringify(result)).not.toContain('blobref:secret');
  expect(result.theme.launcherWidgetInstances['widget:photo#a1']).toEqual({config:{}});
  expect(result.theme.launcherWidgetInstances['widget:chatPreview#b2']).toEqual({config:{charId:'c1'}});
 }
 expect(selectBeautyShareContents(value,{photos:true}).theme.launcherWidgetInstances['widget:photo#a1'].config.image).toBe('blobref:secret');
 expect(value.theme.launcherWidgetInstances['widget:photo#a1'].config.image).toBe('blobref:secret');
});
it('drops template instances together with deselected templates, and the whole desktop unit when deselected',()=>{
 const noTemplates=selectBeautyShareContents(desktopPack(),{templates:false}).theme;
 expect(noTemplates.launcherCustomWidgets).toBeUndefined();
 expect(Object.keys(noTemplates.launcherWidgetInstances)).not.toContain('widget:custom:t1#c3');
 expect(noTemplates.launcherLayouts.portrait.items.map((item:any)=>item.id)).toEqual(['app:chat','widget:photo#a1']);
 expect(selectBeautyShareContents(desktopPack(),{widgetCss:false}).theme.launcherWidgetCss).toBeUndefined();
 const noDesktop=selectBeautyShareContents(desktopPack(),{desktop:false,photos:true}).theme;
 expect(noDesktop).toEqual({wallpaper:'preset-wall',launcherCustomWidgets:[template('t1')],launcherWidgetCss:'.sully-widget{color:red}'});
});

// 应用预设：没勾的部分保留本机现有的
const local=()=>({wallpaper:'local-wall',chatBackground:'local-bg',chatBackgroundStyle:'blur',chatAvatarShape:'circle',chatSound:{src:'local-sound'},
 chatChromeCustomCss:'.header{color:blue} /* sully-composer:avatar */ .local-frame{} /* end-sully-composer:avatar */',
 launcherLayouts:{portrait:{pages:1,items:[{id:'widget:photo#mine',page:0,col:0,row:0}]}},launcherAppOrder:['notes'],
 launcherWidgetInstances:{'widget:photo#mine':{config:{image:'blobref:mine'}}},
 launcherCustomWidgets:[template('mine'),{...template('t1'),name:'本机旧版'}],launcherWidgetCss:'.sully-widget{color:blue}'});
it('applies everything by default, takes preset photos, and never deletes local templates',()=>{
 const applied=mergeAppliedTheme(desktopTheme(),local());
 expect(applied.launcherWidgetInstances['widget:photo#a1'].config.image).toBe('blobref:secret');
 expect(applied.launcherWidgetInstances).not.toHaveProperty('widget:photo#mine');
 expect(applied.launcherWidgetCss).toBe('.sully-widget{color:red}');
 // 同 id 的换成预设里的，本机独有的留着
 expect(applied.launcherCustomWidgets).toEqual([template('mine'),template('t1')]);
 // 预设里没有的部分不在勾选项里，照旧整份替换
 expect(applied.chatBackground).toBeUndefined();expect(applied.wallpaper).toBe('preset-wall');
 // 预设没带模板时本机的模板库也原样留着
 expect(mergeAppliedTheme({wallpaper:'w'},local()).launcherCustomWidgets).toHaveLength(2);
});
it('treats the system style like the widget style: listed, removable, and kept when unticked',()=>{
 const theme={...desktopTheme(),systemCustomCss:'.sully-dock{color:red}'},pack={type:'sully_appearance_preset',version:1,name:'x',theme};
 expect(beautyShareContents(pack)).toContainEqual({key:'systemCss',label:'系统样式'});
 expect(beautyShareContents({...pack,theme:desktopTheme()}).map(item=>item.key)).not.toContain('systemCss');
 expect(selectBeautyShareContents(pack,{systemCss:false}).theme.systemCustomCss).toBeUndefined();
 const mine={...local(),systemCustomCss:'.sully-dock{color:blue}'};
 expect(mergeAppliedTheme(theme,mine).systemCustomCss).toBe('.sully-dock{color:red}');
 expect(mergeAppliedTheme(theme,mine,{systemCss:false}).systemCustomCss).toBe('.sully-dock{color:blue}');
 // 预设里没有这一项（旧预设）时保留本机的，写了空的才清掉；不是文本的一律丢弃
 expect(mergeAppliedTheme(desktopTheme(),mine).systemCustomCss).toBe('.sully-dock{color:blue}');
 expect(mergeAppliedTheme({...desktopTheme(),systemCustomCss:''},mine).systemCustomCss).toBe('');
 expect(mergeAppliedTheme({...desktopTheme(),systemCustomCss:42},mine).systemCustomCss).toBe('.sully-dock{color:blue}');
 expect(mergeAppliedTheme({...desktopTheme(),systemCustomCss:42},{...local(),systemCustomCss:{}})).not.toHaveProperty('systemCustomCss');
});
it('keeps the local desktop, widget css and templates when they are unticked',()=>{
 const mine=local();
 const applied=mergeAppliedTheme(desktopTheme(),mine,{desktop:false,widgetCss:false,templates:false});
 expect(applied.wallpaper).toBe('preset-wall');
 expect(applied.launcherLayouts).toEqual(mine.launcherLayouts);expect(applied.launcherAppOrder).toEqual(['notes']);
 expect(applied.launcherWidgetInstances).toEqual(mine.launcherWidgetInstances);
 // 本机没有的字段跟着清掉，不留预设的
 expect(applied).not.toHaveProperty('launcherRemovedWidgets');expect(applied).not.toHaveProperty('launcherMusicVisible');
 expect(applied.launcherWidgetCss).toBe('.sully-widget{color:blue}');
 expect(applied.launcherCustomWidgets).toEqual(mine.launcherCustomWidgets);
 // 只是不要预设的模板：预设里用这些模板的组件也不放上来
 const noTemplates=mergeAppliedTheme(desktopTheme(),mine,{templates:false});
 expect(Object.keys(noTemplates.launcherWidgetInstances)).not.toContain('widget:custom:t1#c3');
 expect(noTemplates.launcherCustomWidgets).toEqual(mine.launcherCustomWidgets);
 // 不要照片：预设的照片组件留着空框
 expect(mergeAppliedTheme(desktopTheme(),mine,{photos:false}).launcherWidgetInstances['widget:photo#a1']).toEqual({config:{}});
});
it('keeps unticked chat parts from the local theme, splitting marked CSS blocks',()=>{
 const preset={wallpaper:'w',chatBackground:'preset-bg',chatBackgroundStyle:'plain',chatAvatarShape:'square',chatSound:{src:'preset-sound'},
  chatChromeCustomCss:'.header{color:red} /* sully-composer:avatar */ .preset-frame{} /* end-sully-composer:avatar */'};
 const kept=mergeAppliedTheme(preset,local(),{background:false,layout:false,sound:false,avatar:false});
 expect(kept).toMatchObject({chatBackground:'local-bg',chatBackgroundStyle:'blur',chatAvatarShape:'circle',chatSound:{src:'local-sound'}});
 expect(kept.chatChromeCustomCss).toContain('.header{color:red}');expect(kept.chatChromeCustomCss).toContain('.local-frame{}');
 expect(kept.chatChromeCustomCss).not.toContain('.preset-frame');expect(kept.chatChromeCustomCss).not.toContain('color:blue');
 const body=mergeAppliedTheme(preset,local(),{css:false});
 expect(body.chatChromeCustomCss).toContain('.header{color:blue}');expect(body.chatChromeCustomCss).toContain('.preset-frame{}');
 expect(body.chatChromeCustomCss).not.toContain('.local-frame');expect(body.chatBackground).toBe('preset-bg');
 // 本机提示音写在白框正文里：正文换成预设的，提示音仍是本机那个
 const embedded={...local(),chatSound:undefined,chatChromeCustomCss:'/* @sully-sound {"src":"local-embedded"} */ .header{}'};
 expect(mergeAppliedTheme(preset,embedded,{sound:false}).chatSound.src).toBe('local-embedded');
});
// 自定义 App 的桌面条目（docs/custom-apps.md「桌面图标」「桌面组件」）：分享出去不带，应用别人的预设不丢自己的图标。
// App 自带的组件（widget:capp:…）连实例带坐标都不带出去，组件页里的也一样
const appWidget='widget:capp:diary:today#k1';
const withCustomApps=()=>({...desktopTheme(),
 launcherLayouts:{portrait:{items:[{id:'chat',page:0,col:0,row:0},{id:'capp:diary',page:0,col:1,row:0},{id:appWidget,page:0,col:0,row:1}]},landscape:{items:[{id:'capp:diary',page:0,col:7,row:0},{id:appWidget,page:0,col:0,row:1}]}},
 launcherWidgetInstances:{...desktopTheme().launcherWidgetInstances,[appWidget]:{}},
 homeWidgetPage:{launcherWidgetInstances:{[appWidget]:{}},launcherLayouts:{portrait:{items:[{id:appWidget,page:0,col:0,row:0}]}}},
 launcherAppOrder:['chat','capp:diary'],launcherDockOrder:['chat','capp:diary']});
it('never ships custom app entries, whatever is ticked',()=>{
 const value={type:'sully_appearance_preset',version:1,name:'桌面',theme:withCustomApps()};
 for(const selection of [undefined,{},{photos:true},{templates:false},{desktop:true}] as Array<Record<string,boolean>|undefined>){
  const result=selectBeautyShareContents(value,selection);
  expect(JSON.stringify(result)).not.toContain('capp:');
  expect(result.theme.launcherLayouts.portrait.items).toEqual([{id:'chat',page:0,col:0,row:0}]);
 }
 expect(JSON.stringify(value)).toContain('capp:diary');
});
it('keeps the local custom app entries when applying a preset that replaces the desktop',()=>{
 // 预设里夹带的 capp: 条目不认，本机自己的接在预设布局后面
 const preset={...desktopTheme(),launcherLayouts:{portrait:{items:[{id:'chat',page:0,col:0,row:0},{id:'capp:theirs',page:0,col:2,row:0}]}}};
 const applied=mergeAppliedTheme(preset,withCustomApps());
 expect(applied.launcherLayouts.portrait.items).toEqual([{id:'chat',page:0,col:0,row:0},{id:'capp:diary',page:0,col:1,row:0}]);
 expect(JSON.stringify(applied)).not.toContain('capp:theirs');
 // 不换桌面时本机的布局整份留着
 expect(mergeAppliedTheme(preset,withCustomApps(),{desktop:false}).launcherLayouts).toEqual(withCustomApps().launcherLayouts);
});
// App 自带的组件：套用预设就照预设盖掉桌面，自己存的预设套回来 App 组件还在；没主人的（App 卸载了、不再登记）不带回来
const appWidgetOf=(app:string,widget:string,suffix:string)=>`widget:capp:${app}:${widget}#${suffix}`;
const mine=appWidgetOf('diary','today','k1'), gone=appWidgetOf('removed.app','today','k2'), dropped=appWidgetOf('diary','old','k3');
const savedPreset=()=>({...desktopTheme(),
 launcherLayouts:{portrait:{items:[{id:'chat',page:0,col:0,row:0},{id:mine,page:1,col:0,row:2,w:4,h:2},{id:gone,page:0,col:0,row:1},{id:dropped,page:0,col:2,row:1}]},landscape:{items:[{id:mine,page:0,col:4,row:0}]}},
 launcherWidgetInstances:{...desktopTheme().launcherWidgetInstances,[mine]:{},[gone]:{},[dropped]:{}},
 homeWidgetPage:{launcherWidgetInstances:{[mine]:{},[gone]:{}},launcherLayouts:{portrait:{items:[{id:mine,page:0,col:0,row:0},{id:gone,page:0,col:2,row:0}]}}}});
const installed=customAppWidgetKeeper([{id:'diary',widgets:[{id:'today'}]}]);
it('applying a saved preset brings back its app widgets where the preset put them, dropping the ownerless ones',()=>{
 const applied=mergeAppliedTheme(savedPreset(),{},{},installed);
 expect(applied.launcherLayouts.portrait.items).toEqual([{id:'chat',page:0,col:0,row:0},{id:mine,page:1,col:0,row:2,w:4,h:2}]);
 expect(applied.launcherLayouts.landscape.items).toEqual([{id:mine,page:0,col:4,row:0}]);
 expect(Object.keys(applied.launcherWidgetInstances)).toContain(mine);
 expect(JSON.stringify(applied)).not.toContain('removed.app');
 expect(JSON.stringify(applied)).not.toContain(':old#');
 expect(applied.homeWidgetPage.launcherWidgetInstances).toEqual({[mine]:{}});
 expect(applied.homeWidgetPage.launcherLayouts.portrait.items).toEqual([{id:mine,page:0,col:0,row:0}]);
 // 不告诉它谁有主人时一个都不留
 expect(JSON.stringify(mergeAppliedTheme(savedPreset(),{}))).not.toContain('widget:capp:');
});
it('drops app widgets from presets that come in from outside, before they are stored',()=>{
 const incoming=incomingAppearanceTheme(savedPreset());
 expect(JSON.stringify(incoming)).not.toContain('widget:capp:');
 expect(incoming.launcherLayouts.portrait.items).toEqual([{id:'chat',page:0,col:0,row:0}]);
 expect(incoming.launcherWidgetInstances).toEqual(desktopTheme().launcherWidgetInstances);
 expect(incoming.launcherCustomWidgets).toEqual(desktopTheme().launcherCustomWidgets);
 // 导出、分享照旧全去
 expect(JSON.stringify(selectBeautyShareContents({type:'sully_appearance_preset',theme:savedPreset()}))).not.toContain('widget:capp:');
});
it('every way a preset comes in from outside goes through incomingAppearanceTheme; applying keeps owned app widgets',()=>{
 const read=(file:string)=>fs.readFileSync(path.resolve(process.cwd(),file),'utf8');
 const os=read('context/OSContext.tsx');
 const body=(start:string,end:string)=>os.slice(os.indexOf(start),os.indexOf(end,os.indexOf(start)));
 // 文件导入、用码领取、装扮库、PNG 卡片都走 importAppearancePreset；投稿更新走 replaceAppearancePreset
 expect(body('const importAppearancePreset = ','addToast(`已导入预设')).toContain('incomingAppearanceTheme(raw.theme)');
 expect(body('const replaceAppearancePreset = ','setAppearancePresets(')).toContain('incomingAppearanceTheme(');
 expect(body('const applyAppearancePreset = ','const sanitizedPresetTheme')).toContain('mergeAppliedTheme(source.theme, theme, selection, keepAppWidget)');
 // 外观页和美化频道的导入入口都直接交给 importAppearancePreset，只有「用当前桌面另存」标成本机自己的
 const channel=read('components/appearance/BeautyShareChannel.tsx');
 expect(channel.match(/,own\)/g)!.length).toBe(2);
 expect(channel).toContain('const own={keepAppWidgets:desktopEdit.useCurrent,local:true};');
 for(const file of ['apps/Appearance.tsx','components/chat/ChatAppearanceWardrobe.tsx','components/date/MeetingAppearanceControl.tsx','features/collaboration/CollaborationBeautyLibrary.tsx','components/chat/LegacyBubbleMakerEntry.tsx'])expect(read(file)).not.toContain('keepAppWidgets');
});
it('reports only fixed labels about the selection, never preset contents',()=>{
 const value=desktopPack();
 expect(presetSelectionAnalytics(value,{},'apply')).toEqual({范围:'全部',桌面布局与组件:'换成预设的'});
 expect(presetSelectionAnalytics(value,{desktop:false},'apply')).toEqual({范围:'部分',桌面布局与组件:'保留本机的'});
 expect(presetSelectionAnalytics(value,{photos:false},'apply')).toEqual({范围:'部分',桌面布局与组件:'换成预设的'});
 // 分享方向照片本来就默认不带，不勾它不算「部分」
 expect(presetSelectionAnalytics(value,{},'share')).toEqual({范围:'全部',照片:'不带'});
 expect(presetSelectionAnalytics(value,{photos:true,widgetCss:false},'share')).toEqual({范围:'部分',照片:'带'});
 expect(presetSelectionAnalytics(pack,{},'share')).toEqual({范围:'全部',照片:'没有照片'});
});
