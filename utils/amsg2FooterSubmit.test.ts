// 主动消息 2.0 角色面板底部主按钮的文案守卫。
//
// 两个开关都关着时，底部最显眼的按钮曾写着「关闭 2.0」，看着像要去关一个已经关着的东西。
// 文案必须跟按钮真实会做的事对上：没有可做的事就不显示，只剩取消排期就写取消排期。
import { describe, expect, it } from 'vitest';
import { describeFooterSubmit } from '../components/chat/ActiveMsg2SettingsModal';

const base = {
  enabled: false,
  savedEnabled: false,
  globalReady: true,
  taskCount: 0,
  taskEditorOpen: false,
  editing: false,
};

describe('主动消息 2.0 面板底部主按钮', () => {
  it('从没开过、也没有排期：不显示主按钮', () => {
    expect(describeFooterSubmit(base)).toBeNull();
  });

  it('已经关着但还挂着排期：按钮写取消排期，不写「关闭」', () => {
    const action = describeFooterSubmit({ ...base, taskCount: 2 });
    expect(action?.label).toBe('取消全部排期');
    expect(action?.label).not.toMatch(/关闭/);
  });

  it('后台没连上时取消不了远端排期，不给按钮', () => {
    expect(describeFooterSubmit({ ...base, taskCount: 2, globalReady: false })).toBeNull();
  });

  it('已保存是开、面板上刚拨成关：按钮确认这次关闭', () => {
    expect(describeFooterSubmit({ ...base, savedEnabled: true })).toEqual({ label: '确认关闭', danger: true });
  });

  it('开着时只在任务编辑页出现，按新建 / 编辑写', () => {
    expect(describeFooterSubmit({ ...base, enabled: true, savedEnabled: true })).toBeNull();
    expect(describeFooterSubmit({ ...base, enabled: true, savedEnabled: true, taskEditorOpen: true })?.label).toBe('新建任务');
    expect(describeFooterSubmit({ ...base, enabled: true, savedEnabled: true, taskEditorOpen: true, editing: true })?.label).toBe('保存修改');
  });
});
