/**
 * 界面里的表情符号图（Twemoji 14.0.2，72x72）随应用发布，放在 public/twemoji/。
 * 只带代码里用到的那些；新用一个表情时把对应的 png 放进去，`twemoji.test.ts` 会检查有没有漏。
 * 设计见 docs/static-resource-cache.md「其他随应用发布的图片」。
 */
const REMOTE_BASE = 'https://cdnjs.cloudflare.com/ajax/libs/twemoji/14.0.2/72x72/';

// 文件名不带 FE0F（带 ZWJ 的组合除外）：1f3d6-fe0f 要取 1f3d6.png。
const fileName = (code: string) => `${code.includes('200d') ? code : code.replace(/-fe0f/g, '')}.png`;

/** 表情码点 → 包内图片地址。只用来显示，不要写进用户数据。 */
export const twemojiUrl = (code: string): string => `${import.meta.env.BASE_URL}twemoji/${fileName(code)}`;

/** 表情码点 → 外部地址。要写进用户数据的用它：站内路径换个部署位置就失效。 */
export const twemojiRemoteUrl = (code: string): string => REMOTE_BASE + fileName(code);
