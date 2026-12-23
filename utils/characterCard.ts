import { CharacterProfile } from '../types';
import { dataUrlToBlob, isBlobRef, putImageBlob, resolveRefToDataUrl } from './blobRef';
import { COMPANION_BG_PRESETS } from './companionBackgrounds';

/**
 * 角色卡分享时必须剥离的字段清单。
 *
 * 角色卡是拿来分享「角色」本身的（人设、世界观、立绘、世界书……），
 * 不该把发卡人自己的私密凭据、界面美化、本地偏好和运行时残留一起带出去。
 * 历史上导出走的是「黑名单只剔 6 个字段、其余 ...cardProps 全导出」的写法，
 * 导致下面这些东西全被打包进卡里，别人一导入就整套接管——尤其是 API 密钥，
 * 属于灾难级泄漏。这里改成一份显式清单，**导出时不写出、导入时也不读入**，
 * 双向都过一遍：即便别人给你一张老版本（已经把密钥打进去的）卡，导入这侧也会剥掉。
 *
 * 分四类：
 *  1) 凭据：任何内嵌 API key 的配置对象，整体剔除（emotion buff / 向量 / 主动消息副 API）。
 *  2) 美化：主题、白框 CSS、气泡、背景、提示音、思考链、名片和见面样式——接收方用自己的。
 *     聊天装扮的字段以 utils/decorationMediaBackup.ts 的清单为准，那边加了字段这里要跟着加（有测试）。
 *     其中 CARD_OPTIONAL_BACKGROUNDS 列出的几项默认剥离，用户在导出、导入时可以勾选保留。
 *  3) 语言：各处语音语言 / 开关偏好——接收方的本地偏好，不该被卡覆盖。
 *  4) 运行时状态：buff、宫殿注入、见面/小屋存档、查手机数据等发卡人当下状态残留。
 */
export const CARD_STRIPPED_FIELDS = [
  'userPersona',
  // 1) 凭据（含 apiKey，灾难级泄漏）
  'dialogueApi', 'stickerVision',
  'emotionConfig',
  'embeddingConfig',
  'proactiveConfig',         // 已下线的主动消息 1.0，旧数据里可能还带着副 API 凭据
  'activeMsg2Config',
  'awayMessage',             // 离开后消息：发卡人本机的提醒偏好
  'dateLeaveReminder',       // 见面离开提醒：同上
  'appLockEnabled',          // 应用锁：允许 TA 锁收卡人的手机，要收卡人自己决定开不开
  'appLockProactive',        // 同上：允许主动上锁

  // 2) 美化
  'embeddedTheme',           // CharacterExportData 上的内嵌主题（导入侧一并剥离）
  'bubbleStyle',
  'chatFineTune',            // 聊天装扮（细节微调的角色级覆盖）：发卡人的界面偏好，接收方用自己的
  'chatAppearance',
  'chromeCustomCss',
  'chatDecorationCssIsolated', // 白框的归属标记：白框 CSS 不带，只带标记会让收卡人的全局白框对这个角色失效
  'chatIndependentParts',
  'chatFollowWhiteboxParts',
  'chatSound',
  'chatSoundBound',
  'chatBackground',
  'chatWhiteboxBackground',
  'dateBackground',
  'dateEntryBackground',
  'dateAvatarOnly',
  'dateAppearance',
  'dateLightReading',
  'dateReadingShowAvatars',
  'chatProfileAppearance',
  'videoCallBackground',
  'companionBackground',
  'companionThemeColor',
  'thinkingChainStyle',
  'thinkingChainCustomColors',
  'thinkingChainCustomPrompt',
  'thinkingChainPromptMode',
  'thinkingChainPromptScope',
  'thinkingChainCustomCss',
  'chatCollaborationEnabled', // 用户在本机选择的日常聊天注意力模式
  'chatShowRemark',          // 聊天顶栏显示备注还是名字，由接收方自己决定

  // 3) 语言 / 语音 / 组织类本地偏好
  'groupId',                 // 角色分组是发卡人自己的整理方式，指向的分组 id 在接收方本地也不存在
  'chatVoiceLang',
  'dateVoiceLang',
  'callVoiceLang',
  'chatVoiceEnabled',
  'chatVoiceAutoPlay',
  'dateVoiceEnabled',
  'dateActionChoicesEnabled', // 本地交互偏好，随个人备份保存
  'dateExtraPresets',        // 用户私有补充预设随系统备份保存，不随角色卡分享
  'dateStyleConfig',         // 陪伴默认体验含用户场景与私人补充，保留在个人备份
  'memoryPalaceWaterline', // 发卡人的使用节奏；接收方按自己的聊天习惯选择
  'hideMonthlyRecallPrompt', // ChatApp 的旧版记忆调阅提示偏好由接收方自己决定
  'monthlyRecallEnabled', // 自主月度查阅与 API 消耗偏好由接收方决定

  // 4) 运行时状态残留
  'activeBuffs',
  'buffInjection',
  'memoryPalaceInjection',
  'videoCallPerformancePersona',
  'videoCallPerformancePersonaGeneratedAt',
  'companionTouchSettings',
  'companionAvatar',
  'savedDateState',
  'savedRoomState',
  'lastRoomDate',
  'phoneState',
  'dreamLogs',
  'specialMomentRecords',
  'vrState',
  'chibiStudio',
  'home3D',
  'homeDefinition',
  'homeContextBridgeVersion',
] as const;

/**
 * 背景与场景：导出、导入时可以勾选保留的字段和界面上的名称，不勾选时照清单剥离。
 * 这几项只是一张图或一个颜色，值能逐项校验，也只影响这个角色自己的画面。其余美化字段带 CSS、
 * 会改动聊天和弹窗的布局，或者（chatWhiteboxBackground）依附于白框，不提供选项，走美化分享。
 */
export const CARD_OPTIONAL_BACKGROUNDS = {
  chatBackground: '聊天背景',
  dateBackground: '见面背景',
  dateEntryBackground: '见面入口背景',
  videoCallBackground: '视频通话背景',
  companionBackground: '陪伴桌面背景',
  companionThemeColor: '陪伴桌面主题色',
} as const;
export type CardBackgroundKey = keyof typeof CARD_OPTIONAL_BACKGROUNDS;
export const CARD_BACKGROUND_KEYS = Object.keys(CARD_OPTIONAL_BACKGROUNDS) as CardBackgroundKey[];

// SVG 不收：它能引用外部资源，显示时会向别处发请求。
const CARD_IMAGE_HEADER = /^data:image\/(?:a?png|jpe?g|gif|webp|avif|bmp|hei[cf]);base64,/i;

/** 卡里的值是别人写的：只认能直接使用的几种写法，其余（别人本机的图片编号、SVG、夹带引号括号的地址等）返回 undefined，按没带处理。 */
export function cleanCardBackground(key: CardBackgroundKey, value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  if (key === 'companionThemeColor') return /^#[0-9a-f]{6}$/i.test(value) ? value : undefined;
  if (key === 'companionBackground' && COMPANION_BG_PRESETS.some(preset => value === `preset:${preset.id}`)) return value;
  const header = CARD_IMAGE_HEADER.exec(value);
  if (header) {
    // 只找有没有不合法的字符，不用一条正则匹配整段：几十 MB 的图会撑爆正则的回溯栈
    const base64 = value.slice(header[0].length);
    return base64 && base64.length % 4 === 0 && !/[^A-Za-z0-9+/]/.test(base64.replace(/={1,2}$/, '')) ? value : undefined;
  }
  return !/[\s"'()\\<>]/.test(value) && externalImageHost(value) ? value : undefined;
}

/** 外部图片的域名；不是 http(s) 地址时返回空串。 */
export function externalImageHost(value: unknown): string {
  if (typeof value !== 'string' || !/^https?:\/\//i.test(value)) return '';
  try { return new URL(value).hostname; } catch { return ''; /* 地址写坏了，按不是外部图片处理 */ }
}

/** 导出：把勾选的背景换成对方能用的值（本机图片内嵌）。带不出去的从 card 上去掉，返回它们的名称。原地修改，传副本。 */
export async function embedCardBackgrounds(card: Record<string, any>, keys: readonly CardBackgroundKey[]): Promise<string[]> {
  const skipped: string[] = [];
  for (const key of keys) {
    try {
      const value: string = isBlobRef(card[key]) ? await resolveRefToDataUrl(card[key]) : card[key];
      if (!value) throw new Error('本机图片已丢失');
      // 自己填的地址里可能有空格、括号，转义后导入那边才认
      const portable = externalImageHost(value) ? new URL(value).href.replace(/['()]/g, c => `%${c.charCodeAt(0).toString(16)}`) : value;
      if (!cleanCardBackground(key, portable)) throw new Error('图片格式不支持随角色卡导出');
      card[key] = portable;
    } catch (error) {
      delete card[key];
      skipped.push(CARD_OPTIONAL_BACKGROUNDS[key]);
      console.warn(`[角色卡] ${key} 未能随卡导出`, error);
    }
  }
  return skipped;
}

/** 导入：勾选的内嵌图片存进本机，字段改写成本机的图片编号。原地修改。 */
export async function adoptCardBackgrounds(card: Record<string, any>, keys: readonly CardBackgroundKey[]): Promise<void> {
  for (const key of keys) {
    if (!String(card[key]).startsWith('data:')) continue;
    // 每个字段存独立的编号：视频通话、陪伴桌面换背景时会直接删掉旧图，不能和别处共用
    try { card[key] = await putImageBlob(dataUrlToBlob(card[key])); }
    catch (cause) { throw new Error(`无法保存${CARD_OPTIONAL_BACKGROUNDS[key]}，角色卡未导入。请重试，或不勾选此项`, { cause }); }
  }
}

/**
 * 从一份角色卡数据里剔除所有敏感 / 私密 / 运行时字段，返回浅拷贝。
 * 导出（生成分享文件）和导入（落库前）都调用它，保证两个方向一致。
 * keep 是用户勾选保留的背景与场景，只认 CARD_OPTIONAL_BACKGROUNDS 里的字段，传别的不起作用。
 */
export function stripSensitiveCardFields<T extends Record<string, any>>(data: T, keep: readonly string[] = []): T {
  const clone: Record<string, any> = { ...data };
  for (const key of CARD_STRIPPED_FIELDS) {
    if (key in CARD_OPTIONAL_BACKGROUNDS && keep.includes(key)) continue;
    delete clone[key];
  }
  // 发卡人本机的世界书外层分组与临时整书静音不随角色卡带出，免得暴露私人分组名或让收卡人导入后整本书默认失效；词条自身的 disable 保留。
  if (Array.isArray(clone.mountedWorldbooks)) {
    clone.mountedWorldbooks = clone.mountedWorldbooks.map((wb: Record<string, any>) => {
      if (!wb || typeof wb !== 'object') return wb;
      const { group: _group, bookDisabled: _bookDisabled, ...rest } = wb;
      return rest;
    });
  }
  return clone as T;
}

/** 供类型收窄用：CharacterProfile 上被剥离掉的键。 */
export type StrippedCardField = Extract<keyof CharacterProfile, typeof CARD_STRIPPED_FIELDS[number]>;
