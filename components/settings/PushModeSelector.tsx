import React, { useId } from 'react';
import ChoiceMark from './ChoiceMark';
import { CARD_CLASS, CARD_HEADER_CLASS, CARD_TITLE_CLASS, ROW_CLASS, ROW_SUB_CLASS, ROW_TITLE_CLASS } from '../os/fieldStyles';
import { IS_IOS_PACKAGE } from '../../utils/iosPackage';
import { THIRD_PARTY_PUSH_PROVIDERS, getThirdPartyPushProviderMeta, type ThirdPartyPushProviderMeta } from '../../utils/amsgThirdPartyPush';

// iOS 包默认用系统推送（APNs，docs/ios-native-push.md，通知带角色头像），第三方推送 App 是备选；其中 Bark 同样走苹果推送，排第一。
// provider 元数据和 worker 共用、不能读构建开关，所以 iOS 的名字和说明只在界面这层换。
// 审核指南 2.3.10：iOS 包里的文字不提其他移动平台，所以标签也要换掉。
const IOS_PROVIDER_TEXT: Record<ThirdPartyPushProviderMeta['id'], Pick<ThirdPartyPushProviderMeta, 'label' | 'badge' | 'helpText'>> = {
  bark: { label: 'Bark', badge: '通过苹果推送', helpText: '通过苹果推送，通知可显示角色头像（需角色头像为公开 http/https 链接）。消息由你的 Worker 发给 Bark 的服务器（默认 api.day.app）再推送至手机，消息正文不加密。直接粘贴 Bark 首页复制的链接或 Device Key 即可。' },
  wxpusher: { label: 'WxPusher', badge: '个人免费', helpText: '个人免费且无需网络代理工具。在 WxPusher App 或公众号获取 SPT_ 开头的极简推送 Token 填入即可。' },
  meow: { label: 'MeoW', badge: '备用', helpText: '在 MeoW App 中设置昵称后填入即可。' },
};

/** 设置页列出的第三方推送 App：网页版和安卓包原样，iOS 包换顺序、名字和说明。 */
export const thirdPartyPushProvidersForDisplay = (): readonly ThirdPartyPushProviderMeta[] => IS_IOS_PACKAGE
  ? (['bark', 'wxpusher', 'meow'] as const).map(id => ({ ...getThirdPartyPushProviderMeta(id), ...IOS_PROVIDER_TEXT[id] }))
  : THIRD_PARTY_PUSH_PROVIDERS;

export default function PushModeSelector({ nativeApp, thirdParty, disabled, onSelect }: {
  nativeApp: boolean;
  thirdParty: boolean;
  disabled: boolean;
  onSelect: (mode: 'web-push' | 'third-party') => void;
}) {
  // The guide and notification panel can both be mounted; each needs its own radio group.
  const id = useId();
  const options = [
    { value: 'web-push' as const, title: '系统推送', description: nativeApp ? '仅网页 / PWA 可用，当前 App 不适用' : IS_IOS_PACKAGE ? '通过苹果推送接收通知，显示角色头像（推荐）' : '直接通过当前浏览器接收通知', selected: !thirdParty, unavailable: nativeApp },
    { value: 'third-party' as const, title: '第三方推送 App', description: '选择一个推送 App 来接收通知', selected: thirdParty, unavailable: false },
  ];
  // 原生 radio 留着（视觉隐藏）：方向键切换、表单语义都是现成的；看得见的是 ChoiceMark 圆点。
  return <>
    <div role="radiogroup" aria-labelledby={`${id}-title`} className={CARD_CLASS}>
      <div className={CARD_HEADER_CLASS}><span id={`${id}-title`} className={CARD_TITLE_CLASS}>通知接收方式</span></div>
      {options.map(option => {
        const off = disabled || option.unavailable;
        return <label key={option.value} className={`${ROW_CLASS} ${off ? 'cursor-default' : 'cursor-pointer'}`}>
          <input type="radio" className="peer sr-only" name={`${id}-push-mode`} value={option.value} checked={option.selected} disabled={off}
            aria-label={option.title} aria-describedby={`${id}-${option.value}-description`} onChange={() => onSelect(option.value)} />
          <ChoiceMark checked={option.selected} className="peer-focus-visible:ring-2 peer-focus-visible:ring-primary/40 peer-focus-visible:ring-offset-2" />
          <span className={`min-w-0 flex-1 ${off ? 'opacity-60' : ''}`}>
            <span className={ROW_TITLE_CLASS}>{option.title}</span>
            <span id={`${id}-${option.value}-description`} className={ROW_SUB_CLASS}>{option.description}</span>
          </span>
        </label>;
      })}
    </div>
  </>;
}
