/// <reference types="vite/client" />

declare const __BUILD_BRANCH__: string;
declare const __BUILD_COMMIT__: string;
declare const __BUILD_TIME__: string;
declare const __BUILD_BADGE_VISIBLE__: boolean;
declare const __APP_BUILD_ID__: string;
declare const __RELEASE_CHANNEL__: 'stable' | 'canary';

/** 自定义 App 的运行库和渲染器，各打成一段 IIFE 源码（scripts/custom-app-sandbox-plugin.ts）。 */
declare module 'virtual:custom-app-sandbox' {
  export const runtimeSource: string;
  export const rendererSource: string;
}
