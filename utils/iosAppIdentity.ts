import { registerPlugin } from '@capacitor/core';

/** iOS 安装包自己的身份。teamId 是实际签名的团队编号，读不出来时是空串。 */
export interface InstalledIosAppInfo {
  bundleId: string;
  teamId: string;
}

// 原生实现在 ios/App/App/AppIdentityPlugin.swift，由 MainViewController 注册。
const AppIdentity = registerPlugin<{ getInfo(): Promise<InstalledIosAppInfo> }>('AppIdentity');

export const getInstalledIosAppInfo = (): Promise<InstalledIosAppInfo> => AppIdentity.getInfo();
