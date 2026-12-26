import {expect,it,vi} from 'vitest';
import {petEvent,recordLookSync,recordScreenshotRestore,recordPetPerformance,recordStudioAction} from './actions';
import {trackEvent} from '../analytics';

vi.mock('../analytics',()=>({trackEvent:vi.fn()}));

it('色盘只记录打开与应用结果，不传色值或错误',()=>{
    vi.mocked(trackEvent).mockClear();
    const actions=['打开桌宠色盘','应用桌宠主题色','主题色写入失败'] as const;
    actions.forEach(action=>petEvent(action));
    petEvent('#19abce' as never);
    petEvent('主题色写入失败：私人内容' as never);
    expect(vi.mocked(trackEvent).mock.calls).toEqual(actions.map(动作=>['随行桌宠互动',{动作}]));
    vi.mocked(trackEvent).mockClear();
});

it('随行衣柜只记固定结果，不记录搜索词、衣服、分类名称或目录',()=>{
    vi.mocked(trackEvent).mockClear();
    const actions=['打开随行衣柜','悬浮打开衣柜','衣柜读取失败','衣柜存整套','衣柜试穿成功','衣柜试穿失败','衣柜换装'] as const;
    actions.forEach(action=>petEvent(action));
    for(const key of ['add','assign','rename','delete','failed'])recordStudioAction('closet-'+key,'私人收藏');
    petEvent('打开随行衣柜：私人名字' as never);
    recordStudioAction('closet-search','私人搜索词');
    recordStudioAction('closet-assign-content://文件夹');
    expect(vi.mocked(trackEvent).mock.calls).toEqual(
        [...actions,'新建衣柜分类','移动衣柜收藏','重命名衣柜分类','删除衣柜分类','衣柜整理失败'].map(动作=>['随行桌宠互动',{动作}]));
    vi.mocked(trackEvent).mockClear();
});

it('恢复截图与更新悬浮造型只接收白名单结果，禁止传原生错误或伙伴令牌',()=>{
    vi.mocked(trackEvent).mockClear();
    for(const key of ['restored','missing','unavailable','bridge','stale'] as const)recordScreenshotRestore(key);
    for(const key of ['applied','unsupported','prepare','apply','stale','superseded'] as const)recordLookSync(key);
    for(const bad of ['content://私人截图','applied:私人名字',{petId:'私密令牌'},Error('原生错误')]){
        recordScreenshotRestore(bad as never);recordLookSync(bad as never);
    }
    expect(vi.mocked(trackEvent).mock.calls).toEqual([
        ['桌宠截图提醒恢复',{结果:'成功'}],
        ...['授权失效','目录不可用','桥接异常'].map(原因=>['桌宠截图提醒恢复',{结果:'失败',原因}]),
        ['桌宠截图提醒恢复',{结果:'已跳过',原因:'会话已变更'}],
        ['悬浮换装同步',{结果:'成功'}],
        ...['旧包不支持','造型准备','原生更新'].map(原因=>['悬浮换装同步',{结果:'失败',原因}]),
        ...['会话已变更','已被新造型替代'].map(原因=>['悬浮换装同步',{结果:'已跳过',原因}]),
    ]);
    vi.mocked(trackEvent).mockClear();
});

it('手机桌宠只接受交互结果，不带权限详情、图片、位置或伙伴标识',()=>{
    vi.mocked(trackEvent).mockClear();
    const actions=['打开悬浮授权','悬浮窗未授权','放到手机桌面','收回手机桌宠','悬浮状态失败','打开悬浮授权失败','放到手机桌面失败','收回手机桌宠失败'] as const;
    actions.forEach(action=>petEvent(action));
    petEvent('放到手机桌面：私人名字' as never);
    petEvent('收回手机桌宠：id' as never);
    petEvent('放到手机桌面失败：data:image/png;base64,xx' as never);
    expect(vi.mocked(trackEvent).mock.calls).toEqual(actions.map(动作=>['随行桌宠互动',{动作}]));
    vi.mocked(trackEvent).mockClear();
});

it('收回与头像换宠仅上报固定动作，不传出勤位、伙伴身份和错误原文',()=>{
    vi.mocked(trackEvent).mockClear();
    const actions=['收回桌宠','启用','头像换宠','出勤','阵容写入失败'] as const;
    actions.forEach(action=>petEvent(action));
    petEvent('收回桌宠：自己' as never);
    petEvent('头像换宠：2号位' as never);
    petEvent('阵容写入失败：私人内容' as never);
    expect(vi.mocked(trackEvent).mock.calls).toEqual(actions.map(动作=>['随行桌宠互动',{动作}]));
    vi.mocked(trackEvent).mockClear();
});

it('桌面养成与截图提醒只记固定动作，拒绝截图内容、目录、回执及伙伴身份',()=>{
    vi.mocked(trackEvent).mockClear();
    const actions=['桌面养成失败','开启截图提醒','关闭截图提醒','截图提醒失败','桌面截图确认','桌面截图拒绝'] as const;
    actions.forEach(action=>petEvent(action,'gif'));
    petEvent('桌面养成失败：私人错误' as never);
    petEvent('开启截图提醒：content://目录/截图.png' as never);
    petEvent('桌面截图确认：data:image/png;base64,xx' as never);
    petEvent('桌面截图拒绝：私人角色' as never);
    petEvent({动作:'截图提醒失败',ticket:'临时回执',petId:'私人角色'} as never);
    expect(vi.mocked(trackEvent).mock.calls).toEqual(actions.map(动作=>['随行桌宠互动',{动作}]));
    vi.mocked(trackEvent).mockClear();
});

it('写信只记录固定动作，不接收地名、见闻或错误原文',()=>{
    vi.mocked(trackEvent).mockClear();
    const actions=['归来写信','旅行册补写','旅行册重写','来信写好','来信失败'] as const;
    actions.forEach(action=>petEvent(action));
    petEvent('归来写信：私人见闻' as never);
    petEvent('来信失败：服务地址' as never);
    expect(vi.mocked(trackEvent).mock.calls).toEqual(actions.map(动作=>['随行桌宠互动',{动作}]));
    vi.mocked(trackEvent).mockClear();
});

it('跟唱只发送固定动作，拒绝歌名、主唱和歌词',()=>{
    vi.mocked(trackEvent).mockClear();
    const actions=['跟唱开始','跟唱失败','指定主唱','这首休息'] as const;
    actions.forEach(action=>petEvent(action));
    petEvent('指定主唱：角色姓名' as never);
    petEvent('跟唱开始：私有歌词与曲名' as never);
    expect(vi.mocked(trackEvent).mock.calls).toEqual(actions.map(动作=>['随行桌宠互动',{动作}]));
    vi.mocked(trackEvent).mockClear();
});

it('全局 Roll 只记录随机造型的成功或失败，拒绝角色名、素材名和报错原文',()=>{
    vi.mocked(trackEvent).mockClear();
    recordStudioAction('random','角色名');
    recordStudioAction('random-failed','私人文件.svg');
    recordStudioAction('random:私人文件.svg');
    recordStudioAction('random-failed:私人报错','svg');
    expect(vi.mocked(trackEvent).mock.calls).toEqual([
        ['随行桌宠互动',{动作:'随机造型'}],
        ['随行桌宠互动',{动作:'随机造型失败'}],
    ]);
    vi.mocked(trackEvent).mockClear();
});

it('造型室组合仅统计套用范围，丢弃素材名、颜色、预设编号和未知消息',()=>{
    vi.mocked(trackEvent).mockClear();
    recordStudioAction('pick-part-color',{x:10,y:24});
    recordStudioAction('set-gradient-color','#123456');
    recordStudioAction('pick-part-color:部件名称');
    recordStudioAction('preset-hair','私人素材.svg');
    recordStudioAction('preset-front','#ff7621');
    recordStudioAction('preset-back','back2_03');
    recordStudioAction('preset-face',{name:'私人角色'});
    recordStudioAction('preset-face:私人素材','svg');
    recordStudioAction('preset-hair-03','bitmap');
    recordStudioAction(['preset-front']);
    recordStudioAction('constructor');
    expect(vi.mocked(trackEvent).mock.calls).toEqual([
        ['随行桌宠互动',{动作:'从部件吸色'}],
        ['随行桌宠互动',{动作:'自定发片渐变色'}],
        ['随行桌宠互动',{动作:'套用整套发型'}],
        ['随行桌宠互动',{动作:'套用前发组合'}],
        ['随行桌宠互动',{动作:'套用后发组合'}],
        ['随行桌宠互动',{动作:'套用整脸组合'}],
    ]);
    vi.mocked(trackEvent).mockClear();
});

it('造型室按固定来源记录导入结果，丢弃文件名、角色和未知消息',()=>{
    vi.mocked(trackEvent).mockClear();
    recordStudioAction('success','pack');
    recordStudioAction('read','pack');
    recordStudioAction('pack-shared','私人图层');
    recordStudioAction('pack-downloaded','角色名');
    recordStudioAction('pack-cancelled');
    recordStudioAction('pack-failed');
    recordStudioAction('pack-private');
    recordStudioAction('success','svg');
    recordStudioAction('read','bitmap');
    recordStudioAction('apply','draw');
    recordStudioAction('cancelled','svg');
    recordStudioAction('hide','角色名');
    recordStudioAction('show');
    recordStudioAction('help-open');
    recordStudioAction('help-close');
    recordStudioAction('delete-art','私人文件.svg');
    recordStudioAction('delete-art:私人文件.svg');
    recordStudioAction('success','私人文件.svg');
    recordStudioAction('用户内容','svg');
    recordStudioAction({action:'hide'});
    expect(vi.mocked(trackEvent).mock.calls).toEqual([
        ['导入桌宠自制素材',{来源:'素材包',结果:'成功'}],
        ['导入桌宠自制素材',{来源:'素材包',结果:'失败',原因:'素材读取'}],
        ['分享桌宠素材包',{结果:'已分享'}],
        ['分享桌宠素材包',{结果:'已下载'}],
        ['分享桌宠素材包',{结果:'已取消'}],
        ['分享桌宠素材包',{结果:'失败',原因:'文件导出'}],
        ['导入桌宠自制素材',{来源:'SVG',结果:'成功'}],
        ['导入桌宠自制素材',{来源:'位图',结果:'失败',原因:'素材读取'}],
        ['导入桌宠自制素材',{来源:'手绘',结果:'失败',原因:'穿戴'}],
        ['导入桌宠自制素材',{来源:'SVG',结果:'已取消',原因:'操作已变更'}],
        ['切换桌宠隐藏五官',{动作:'开'}],['切换桌宠隐藏五官',{动作:'关'}],
        ['桌宠隐藏五官说明',{动作:'展开'}],['桌宠隐藏五官说明',{动作:'收起'}],
        ['删除桌宠自制素材'],
    ]);
    vi.mocked(trackEvent).mockClear();
});

it('形象切换只接受固定的结果，不发送名字或错误原文',()=>{
    vi.mocked(trackEvent).mockClear();
    const actions=['切回手办','切回动态造型','形象切换写入失败'] as const;
    actions.forEach(action=>petEvent(action));
    petEvent('切回手办：私人角色' as never);
    expect(vi.mocked(trackEvent).mock.calls).toEqual(actions.map(动作=>['随行桌宠互动',{动作}]));
    vi.mocked(trackEvent).mockClear();
});

it('导出格式只记录 GIF 和 APNG，忽略文件名和其他动作的格式',()=>{
    vi.mocked(trackEvent).mockClear();
    petEvent('导出表情','gif');petEvent('表情失败','apng');
    petEvent('导出表情','私人文件.gif' as never);petEvent('寄出表情','gif');
    expect(vi.mocked(trackEvent).mock.calls).toEqual([
        ['随行桌宠互动',{动作:'导出表情',格式:'GIF'}],['随行桌宠互动',{动作:'表情失败',格式:'APNG'}],
        ['随行桌宠互动',{动作:'导出表情'}],['随行桌宠互动',{动作:'寄出表情'}],
    ]);
    vi.mocked(trackEvent).mockClear();
});

it('透明立绘只记固定结果，不传名称或错误详情',()=>{
    vi.mocked(trackEvent).mockClear();
    petEvent('导出透明立绘');petEvent('立绘导出失败');petEvent('导出透明立绘：私人文件名.png' as never);
    expect(vi.mocked(trackEvent).mock.calls).toEqual([
        ['随行桌宠互动',{动作:'导出透明立绘'}],['随行桌宠互动',{动作:'立绘导出失败'}],
    ]);
    vi.mocked(trackEvent).mockClear();
});

it('桌宠演出统计仅上报固定类别，过滤无效人数',()=>{
    for(const count of [1,2,3,0,4,NaN])recordPetPerformance(count);
    expect(vi.mocked(trackEvent).mock.calls).toEqual([
        ['随行桌宠互动',{动作:'动作点播'}],
        ['随行桌宠互动',{动作:'同台演出'}],
        ['随行桌宠互动',{动作:'同台演出'}],
    ]);
});

it('看页、分享和表情命令只接受固定类别',()=>{
    vi.mocked(trackEvent).mockClear();
    petEvent('截图看页');petEvent('寄出表情');petEvent('装入表情');petEvent('任意页面正文' as never);
    expect(vi.mocked(trackEvent).mock.calls).toEqual([['随行桌宠互动',{动作:'截图看页'}],['随行桌宠互动',{动作:'寄出表情'}],['随行桌宠互动',{动作:'装入表情'}]]);
});

it('语料工坊只发送固定动作，不夹带角色或改写内容',()=>{
    vi.mocked(trackEvent).mockClear();
    const names=['语料工坊','语料扫描','语料改写','语料生成成功','语料生成失败','语料保存','语料保存失败'] as const;
    names.forEach(action=>petEvent(action));
    petEvent('语料改写：阿梨喜欢猫' as never);
    expect(vi.mocked(trackEvent).mock.calls).toEqual(names.map(动作=>['随行桌宠互动',{动作}]));
});

it('图鉴只记录固定动作，不附带搜索词或站名',()=>{
    vi.mocked(trackEvent).mockClear();
    petEvent('打开旅行图鉴');petEvent('查看图鉴藏品');petEvent('查看图鉴藏品：127.0.0.1' as never);
    expect(vi.mocked(trackEvent).mock.calls).toEqual([['随行桌宠互动',{动作:'打开旅行图鉴'}],['随行桌宠互动',{动作:'查看图鉴藏品'}]]);
});
