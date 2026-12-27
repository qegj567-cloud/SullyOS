import { IS_IOS_PACKAGE, IS_PACKAGED_APP } from './iosPackage';

/**
 * 平台相关的常用说法。界面和报错里重复出现的几种都从这里取，别在各处自己写三元：
 * 安装包（iOS 与安卓）里没有浏览器、标签页和刷新，数据在 App 自己的存储里。
 * 只在一处出现、或两边整句意思就不同的，用 IS_PACKAGED_APP 就地分写。
 * 会打进 Worker 的文件不能引用这里，由调用方把 IS_PACKAGED_APP 传进去（例：utils/networkFailureDiagnosis.ts）。
 */

/** 管存储、联网、编解码的那一方：「由${HOST}估算」「${HOST}无法解码该贴图」。 */
export const HOST = IS_PACKAGED_APP ? '系统' : '浏览器';

/** 应用跑在什么上面：「此${DEVICE}不支持…」「自动保存在此${DEVICE}」。 */
export const DEVICE = IS_PACKAGED_APP ? '设备' : '浏览器';

/** 正在运行的这一份：「导出过程中${PAGE}可能被系统关闭」。 */
export const PAGE = IS_PACKAGED_APP ? ' App ' : '页面';

/** 从头载入一遍：「请${RELOAD}后重试」。 */
export const RELOAD = IS_PACKAGED_APP ? '重新打开 App ' : '刷新页面';

/** 会让本机数据一起消失的操作：「请勿${REMOVE_APP}」。安卓的应用设置里还能单独清除应用数据，iPhone 没有。只用在安装包那一支里，网页版各处说法不同。 */
export const REMOVE_APP = IS_IOS_PACKAGE ? '删除 App' : '卸载 App 或清除应用数据';

/** 去哪里打开某项权限。action 写成「访问相机」「使用麦克风」，接在「未获得相机权限，」之类的话后面。 */
export const allowInSettings = (action: string): string => IS_IOS_PACKAGE ? `请在 iPhone 的「设置」中允许糯米机${action}`
  : IS_PACKAGED_APP ? `请在手机的应用设置中允许糯米机${action}`
  : `请在浏览器设置中允许${action}`;
