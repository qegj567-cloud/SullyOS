import {it,expect,vi} from 'vitest';
import {trackEvent} from './analytics';
import {trackBeauty, trackBuiltinWhiteboxApplied, trackWhiteboxSave, trackBeautyInbox, trackBeautyWithdraw} from './beautyAnalytics';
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
