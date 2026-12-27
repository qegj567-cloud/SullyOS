// 自定义 App 申请的权限，用大白话列出来。安装页、应用管理的详情页共用；以后的授权页也读这份文案。
// 用途、请求、密钥和快捷方式的文字，图片和请求的地址都来自不可信的包，只当文本显示。
import React from 'react';
import { MODEL_KIND_PERMISSION, modelPurposeKind, type CustomAppManifest, type CustomAppModelPurpose, type CustomAppPermission, type CustomAppShortcut, type CustomAppShortcutScene, type CustomAppWritePurpose, type CustomAppWriteTarget } from '../../utils/customApps/types';

export const CUSTOM_APP_PERMISSION_TEXT: Record<CustomAppPermission, string> = {
  characters: '读取你选择的角色的名字、头像、设定和挂载的世界书',
  'user.profile': '读取你的名字和人设',
  'chat.read': '读取你允许的角色的最近聊天',
  'memory.recall': '读取你允许的角色的记忆',
  'calendar.read': '读取你允许的角色的纪念日',
  model: '使用你配置的 API 调用模型，会消耗额度',
  vision: '使用你配置的识图 API 识图，会消耗额度',
  speech: '使用角色的音色合成语音并朗读，会消耗额度',
  'images.pick': '使用你选取的图片，每次均由你手动选择',
  audio: '播放声音',
  write: '将内容写入你的数据',
  network: '联网，向其登记的地址发送数据',
  status: '向角色展示状态',
};

/** 列在某项权限下面的调模型用途：对话、识图、语音合成各列在自己的权限下，类型由所在的那一项看出来。 */
export const customAppPurposesOf = (permission: CustomAppPermission, purposes: readonly CustomAppModelPurpose[]): CustomAppModelPurpose[] =>
  purposes.filter((purpose) => MODEL_KIND_PERMISSION[modelPurposeKind(purpose)] === permission);

/** 写入入口写到哪。和 docs/custom-apps.md「写入」的目标表对应。 */
const WRITE_TARGET_TEXT: Record<CustomAppWriteTarget, string> = {
  'chat.text': '私聊里的文字消息',
  'chat.html': '私聊里的卡片',
  'worldbook.entry': '世界书条目',
  'worldbook.character': '世界书条目，挂载至角色',
  'memory.daily': '角色的日度记忆',
  'memory.palace': '角色的记忆宫殿',
  'bank.transaction': '银行收支',
  'life.record': '生活记录',
  'calendar.anniversary': '纪念日',
  'feed.post': '哔哔动态',
};

/** 写到哪、以谁的名义。哔哔动态总是以用户身份发。 */
export const customAppWriteTargetText = (purpose: Pick<CustomAppWritePurpose, 'target' | 'as'>): string => {
  const as = purpose.target === 'feed.post' ? 'user' : purpose.as;
  return `${WRITE_TARGET_TEXT[purpose.target]}${as === 'user' ? '，以你的名义' : as === 'character' ? '，以角色的名义' : ''}`;
};

export const CUSTOM_APP_TRIGGER_TEXT = { user: '手动', auto: '自动' } as const;

export const CUSTOM_APP_SCENE_TEXT: Record<CustomAppShortcutScene, string> = { 'chat.private': '私聊', 'group.groupChat': '群聊' };

/** 清单里快捷方式这一项的说法。它不对应哪项权限，另占一行。 */
export const CUSTOM_APP_SHORTCUTS_TEXT = '向角色提供快捷方式';

/** 逐个列出快捷方式。名字、说明和参数的名字都会进官方聊天的提示词，所以全部列出来。 */
export const CustomAppShortcutList: React.FC<{ shortcuts: readonly CustomAppShortcut[] }> = ({ shortcuts }) => (
  <ul className="space-y-1">
    {shortcuts.map(({ id, label, description, scenes, params = [] }) => (
      <li key={id} className="text-xs text-slate-500">
        <span className="flex items-baseline justify-between gap-3">
          <span className="min-w-0 break-words">{label}</span>
          <span className="shrink-0 text-slate-500">{scenes.map((scene) => CUSTOM_APP_SCENE_TEXT[scene]).join('、')}</span>
        </span>
        <span className="block break-words text-slate-500">{description}</span>
        {params.length > 0 && <span className="block break-words text-slate-500">参数：{params.map((param) => param.label).join('、')}</span>}
      </li>
    ))}
  </ul>
);

const CustomAppPermissions: React.FC<Pick<CustomAppManifest, 'permissions' | 'requiredPermissions' | 'modelPurposes' | 'writePurposes' | 'imageUrls' | 'requests' | 'secrets' | 'shortcuts'>> = ({ permissions, requiredPermissions = [], modelPurposes, writePurposes = [], imageUrls = [], requests = [], secrets = [], shortcuts = [] }) => {
  if (!permissions.length && !shortcuts.length) return <p className="text-sm text-slate-600">仅使用自身的存储</p>;
  return (
    <ul className="space-y-2">
      {permissions.map((permission) => (
        <li key={permission} className="text-sm text-slate-700">
          <span className="flex gap-2">
            <span className="text-slate-300">•</span>
            <span className="min-w-0 flex-1">{CUSTOM_APP_PERMISSION_TEXT[permission]}</span>
            {/* 必需的：打开前就会问，拒绝就不启动 */}
            {requiredPermissions.includes(permission) && <span className="shrink-0 self-start rounded-full bg-slate-100 px-1.5 py-0.5 text-[11px] font-bold text-slate-600">必需</span>}
          </span>
          {customAppPurposesOf(permission, modelPurposes).length > 0 && (
            <ul className="mt-1.5 ml-4 space-y-1">
              {customAppPurposesOf(permission, modelPurposes).map((purpose) => (
                <li key={purpose.id} className="flex items-baseline justify-between gap-3 text-xs text-slate-500">
                  <span className="min-w-0 break-words">{purpose.label}</span>
                  <span className={`shrink-0 ${purpose.trigger === 'auto' ? 'text-amber-700' : 'text-slate-500'}`}>{CUSTOM_APP_TRIGGER_TEXT[purpose.trigger]}</span>
                </li>
              ))}
            </ul>
          )}
          {permission === 'write' && writePurposes.length > 0 && (
            <ul className="mt-1.5 ml-4 space-y-1">
              {writePurposes.map((purpose) => (
                <li key={purpose.id} className="text-xs text-slate-500">
                  <span className="flex items-baseline justify-between gap-3">
                    <span className="min-w-0 break-words">{purpose.label}</span>
                    <span className={`shrink-0 ${purpose.trigger === 'auto' ? 'text-amber-700' : 'text-slate-500'}`}>{CUSTOM_APP_TRIGGER_TEXT[purpose.trigger]}</span>
                  </span>
                  <span className="block text-slate-500">{customAppWriteTargetText(purpose)}</span>
                </li>
              ))}
            </ul>
          )}
          {/* 卡片里会去加载的外部图片，逐条列出 */}
          {permission === 'write' && imageUrls.length > 0 && (
            <div className="mt-1.5 ml-4 text-xs text-slate-500">
              <p>卡片里的外部图片</p>
              <ul className="mt-0.5 space-y-0.5">
                {imageUrls.map((url) => <li key={url} className="break-all font-mono text-[11px] text-slate-500">{url}</li>)}
              </ul>
            </div>
          )}
          {permission === 'network' && requests.length > 0 && (
            <ul className="mt-1.5 ml-4 space-y-1">
              {requests.map((request) => (
                <li key={request.id} className="text-xs text-slate-500">
                  <span className="block break-words">{request.label}</span>
                  <span className="block break-all font-mono text-[11px] text-slate-500">{request.method} {request.url}</span>
                </li>
              ))}
            </ul>
          )}
          {permission === 'network' && secrets.length > 0 && (
            <div className="mt-1.5 ml-4 text-xs text-slate-500">
              <p>需填写的密钥</p>
              <ul className="mt-0.5 space-y-1">
                {secrets.map((secret) => (
                  <li key={secret.id}>
                    <span className="block break-words">{secret.label}</span>
                    <span className="block break-all text-slate-500">发送至 {secret.host}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </li>
      ))}
      {shortcuts.length > 0 && (
        <li className="text-sm text-slate-700">
          <span className="flex gap-2">
            <span className="text-slate-300">•</span>
            <span className="min-w-0 flex-1">{CUSTOM_APP_SHORTCUTS_TEXT}</span>
          </span>
          <div className="mt-1.5 ml-4"><CustomAppShortcutList shortcuts={shortcuts} /></div>
        </li>
      )}
    </ul>
  );
};

export default CustomAppPermissions;
