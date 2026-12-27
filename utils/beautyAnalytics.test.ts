import {it,expect,vi} from 'vitest';
import {trackEvent} from './analytics';
import {trackBeauty, trackBuiltinWhiteboxApplied, trackElementPick, trackElementPickFailure, trackWhiteboxSave, trackBeautyInbox, trackBeautyWithdraw, trackSystemStyleRejected, trackBeautyImportRejected, trackBeautyRemoteStyle} from './beautyAnalytics';
vi.mock('./analytics',()=>({trackEvent:vi.fn()}));
it('emits fixed enums and drops private or unknown values',()=>{
 vi.mocked(trackEvent).mockClear();trackBeauty('apply','bubbles');trackBeauty('submit','revision');
 expect(trackEvent).toHaveBeenNthCalledWith(1,'应用装扮完成',{分类:'气泡'});
 expect(trackEvent).toHaveBeenNthCalledWith(2,'提交美化审核',{分类:'更新投稿'});
 for(const poison of ['secret-author','S-123456789ABC','https://secret.invalid','__proto__','constructor']){
  trackBeauty('apply',poison);trackBeauty(poison,'bubbles');
 }
 trackBeauty('import','catalog');
 expect(trackEvent).toHaveBeenNthCalledWith(3,'导入装扮完成',{分类:'公开装扮库'});
 expect(trackEvent).toHaveBeenCalledTimes(3);
});
it('only reports known built-in whiteboxes by fixed event name without any payload', () => {
  vi.mocked(trackEvent).mockClear();
  trackBuiltinWhiteboxApplied('builtin-silver-halo');
  trackBuiltinWhiteboxApplied('builtin-snow-knit');
  for (const value of ['黑猫织雪', '银晕', 'builtin-snow-knit-copy', 'private-css', 'S-123456789ABC',
    'constructor', '__proto__', {id: 'builtin-snow-knit', author: 'private'}, null]) {
    trackBuiltinWhiteboxApplied(value);
  }
  expect(vi.mocked(trackEvent).mock.calls).toEqual([['应用内置银晕白框'], ['应用内置黑猫织雪白框']]);
});

it('counts inbox use without sending any information about its letters or author', () => {
  vi.mocked(trackEvent).mockClear();
  trackBeautyInbox('open');
  trackBeautyInbox('success');
  trackBeautyInbox('failure');
  trackBeautyInbox('private message' as never);
  expect(vi.mocked(trackEvent).mock.calls).toEqual([
    ['打开美化作者收件箱'],
    ['拉取美化作者收件箱', {结果: '成功'}],
    ['拉取美化作者收件箱', {结果: '失败'}],
  ]);
});

it('withdrawal telemetry only accepts fixed outcomes, never IDs or error text',()=>{
 vi.mocked(trackEvent).mockClear();
 trackBeautyWithdraw('success');trackBeautyWithdraw('failure');
 for(const value of ['S-123456789ABC','A-PRIVATE','network error','__proto__'])trackBeautyWithdraw(value as never);
 expect(vi.mocked(trackEvent).mock.calls).toEqual([['撤回美化审核',{结果:'成功'}],['撤回美化审核',{结果:'失败'}]]);
});

it('counts only whitebox save attempts and fixed failure stages', () => {
  vi.mocked(trackEvent).mockClear();
  trackWhiteboxSave('start'); trackWhiteboxSave('validation'); trackWhiteboxSave('write');
  trackWhiteboxSave('PRIVATE CSS' as never);
  expect(vi.mocked(trackEvent).mock.calls).toEqual([
    ['尝试保存白框预设'], ['白框预设保存失败', {阶段: '检查草稿'}], ['白框预设保存失败', {阶段: '写入收藏'}],
  ]);
});

it('counts element picking by editor only, never the selector or HTML', () => {
  vi.mocked(trackEvent).mockClear();
  trackElementPick('start', 'whitebox'); trackElementPick('use', 'bubbles'); trackElementPick('copy', 'psyche'); trackElementPick('cancel', 'whitebox', true);
  trackElementPickFailure('load'); trackElementPickFailure('deleted'); trackElementPickFailure('https://secret.invalid' as never);
  for (const editor of ['profile', 'schedule', 'journal', 'widgets', 'system']) trackElementPick('start', editor);
  for (const poison of ['.sully-chat-card-title', '<div>PRIVATE</div>', '__proto__', 'date']) {
    trackElementPick('use', poison); trackElementPick('cancel', poison); trackElementPick('use', 'whitebox', poison as never); trackElementPick(poison as never, 'whitebox');
  }
  expect(vi.mocked(trackEvent).mock.calls).toEqual([
    ['开始选择美化元素', {编辑器: '白框'}], ['使用所选美化元素', {编辑器: '气泡', 遇到无名称元素: '否'}], ['复制美化元素给 AI', {编辑器: '心象'}],
    ['取消选择美化元素', {编辑器: '白框', 遇到无名称元素: '是'}],
    ['美化元素选择失败', {原因: '加载失败'}], ['美化元素选择失败', {原因: '原聊天已删除'}],
    ...['角色名片', '日程卡', '交换日记', '组件样式', '系统样式'].map(label => ['开始选择美化元素', {编辑器: label}]),
    ...Array(4).fill(['使用所选美化元素', {编辑器: '白框', 遇到无名称元素: '否'}]),
  ]);
});

it('reports a rejected system style by fixed reason only', () => {
  vi.mocked(trackEvent).mockClear();
  trackSystemStyleRejected('invalid'); trackSystemStyleRejected('loaded');
  for (const poison of ['.sully-dock{color:red}', '第 1 行：选择器', '__proto__', 'constructor']) trackSystemStyleRejected(poison as never);
  expect(vi.mocked(trackEvent).mock.calls).toEqual([['系统样式未生效', {原因: '校验未通过'}], ['系统样式未生效', {原因: '复核未通过'}]]);
});

it('reports import checks by category and outcome only, never selectors, CSS or hosts', () => {
  vi.mocked(trackEvent).mockClear();
  trackBeautyImportRejected('bubbles'); trackBeautyImportRejected('widgets');
  trackBeautyRemoteStyle(true); trackBeautyRemoteStyle(false);
  for (const poison of ['html{display:none}', 'fonts.example', '__proto__', 'sound']) { trackBeautyImportRejected(poison); trackBeautyRemoteStyle(poison as never); }
  expect(vi.mocked(trackEvent).mock.calls).toEqual([
    ['美化导入被拒', {分类: '气泡'}], ['美化导入被拒', {分类: '组件样式'}],
    ['询问加载外部样式', {结果: '允许'}], ['询问加载外部样式', {结果: '取消'}],
  ]);
});
