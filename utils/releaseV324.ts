import { packageHas } from './iosPackage';

/** v3.24 的更新说明：启动公告（components/os/ReleaseV324Popup.tsx）和使用帮助里的那一页用同一份文字，按构建取舍。 */
export const RELEASE_V324 = { id: 'changelog-2026-12-24', version: 'v3.24', date: '2026-12-24', dateText: '2026 年 12 月 24 日' } as const;

export const RELEASE_V324_HIGHLIGHTS: readonly { title: string; text: string }[] = [
  ...(packageHas('customApps') ? [{
    title: '应用市场',
    // iOS 包没有应用内送审
    text: `桌面新增「应用市场」，可浏览、搜索、获取和更新过审的自定义 App，宣传图可点开查看。${packageHas('customAppMaker') ? '官方版本中还可直接提交自己制作的 App、查看审核进度，并管理已过审的 App。' : ''}`,
  }] : []),
  { title: '手机横屏', text: '内容和按钮避开刘海，弹窗、通话、音乐播放、见面等页面在横屏下可正常使用。本阶段未针对大屏重新排版。' },
  { title: '更多内容可由云端生成', text: '见面、记忆整理、哔哔和查手机的生成可交由主动消息 2.0 的云端完成，交给云端后切出或关闭应用，结果仍会保存。各项开关在「主动消息 2.0 → 功能总览 → 云端生成」。' },
  { title: '聊天美化', text: '聊天里的弹窗、浮动提示和状态胶囊支持用白框美化，可配合「选择元素」点选要修改的位置。' },
];
