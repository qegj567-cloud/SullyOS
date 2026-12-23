import { registerPlugin } from '@capacitor/core';

/** iOS 安装包自己的身份。teamId 是实际签名的团队编号，读不出来时是空串。 */
export interface InstalledIosAppInfo {
  bundleId: string;
  teamId: string;
}

/**
 * 向系统请求年龄范围的结果。上下限没有时不带这个键；declaration 是苹果枚举的名字，没有时是空串。
 * error 是苹果错误枚举的名字，或 unsupported（系统低于 iOS 26、构建所用 SDK 没有这个接口）、bridge（没到原生就失败）。
 */
export type IosAgeRangeResult =
  | { status: 'sharing'; lowerBound?: number; upperBound?: number; declaration: string }
  | { status: 'declined' }
  | { status: 'error'; error: string; detail?: string };

// 原生实现在 ios/App/App/AppIdentityPlugin.swift，由 MainViewController 注册。
const AppIdentity = registerPlugin<{
  getInfo(): Promise<InstalledIosAppInfo>;
  getSystemRegion(): Promise<{ region: string }>;
  getStoreRegion(): Promise<{ region: string }>;
  isAppStoreRelease(): Promise<{ release: boolean; error?: string }>;
  requestAgeRange(): Promise<IosAgeRangeResult>;
}>('AppIdentity');

export const getInstalledIosAppInfo = (): Promise<InstalledIosAppInfo> => AppIdentity.getInfo();

/** 系统设置里的地区，alpha-2；没有时是空串。 */
export const getIosSystemRegion = (): Promise<string> => AppIdentity.getSystemRegion().then(result => result.region);

/** App Store 商店地区，alpha-3；读不到时是空串。随时会变，每次现读，不要存。 */
export const getIosStoreRegion = (): Promise<string> => AppIdentity.getStoreRegion().then(result => result.region);

/** 是不是从 App Store 正式下载的包。error 是 StoreKit 没给出答案、改看收据文件时的原因。 */
export const getIosReleaseStatus = (): Promise<{ release: boolean; error?: string }> => AppIdentity.isAppStoreRelease();

/** 以 18 岁为门槛请求年龄范围，系统可能弹窗询问。只由 utils/ageSignal.ts 在需要的地区调用。 */
export const requestIosAgeRange = (): Promise<IosAgeRangeResult> => AppIdentity.requestAgeRange();
