// 审核名单的公共约定：包的指纹怎么算、名单长什么样。客户端和审核 Worker（worker/app-review）共用这一份，
// 所以这里只能用两边都有的东西（crypto.subtle、TextEncoder），不引浏览器专有的模块。
// 设计见 docs/custom-apps.md「审核」。
import type { CustomAppPackage } from './types';

/** 审核 Worker 的地址。自部署可用构建环境变量覆盖。 */
export const CUSTOM_APP_REVIEW_URL: string = ((import.meta as { env?: Record<string, string | undefined> }).env?.VITE_APP_REVIEW_URL || 'https://apps.atsully.to0v0.com').replace(/\/$/, '');

/** 指纹是 64 位小写十六进制。 */
export const FINGERPRINT_PATTERN = /^[0-9a-f]{64}$/;

/** 键按字典序排好的 JSON：同一份内容不管键的先后都得出同一串文本。数组保持原顺序。 */
export function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  if (value && typeof value === 'object') {
    const record = value as Record<string, unknown>;
    return `{${Object.keys(record).filter(key => record[key] !== undefined).sort().map(key => `${JSON.stringify(key)}:${canonicalJson(record[key])}`).join(',')}}`;
  }
  return JSON.stringify(value);
}

/**
 * 包的指纹：校验过的 manifest、app.js 原文、包里的图标三样一起算 SHA-256。
 * 算的是校验之后实际会被用到的内容，不是 zip 文件的字节：装好的 App 只存这三样，重新打包、恢复备份都能算回同一个值。
 * manifest 也在里面，是因为过审的代码配上改过的 manifest（多登记几个写入入口）不能算过审。
 *
 * 用户换过图标的已装 App 要传包里原来的图标（`packageIcon`），不是他选的那张。
 * `validateManifest` 以后加新字段时，旧包校验出来的结果不能变（缺省的新字段不要补默认值进结果），
 * 否则已经过审的指纹全部对不上；review.test.ts 里有一条固定样本的指纹钉着这件事。
 */
export async function customAppFingerprint(pkg: CustomAppPackage): Promise<string> {
  const bytes = new TextEncoder().encode(canonicalJson([pkg.manifest, pkg.code, pkg.icon]));
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  return [...digest].map(byte => byte.toString(16).padStart(2, '0')).join('');
}

/** `GET {CUSTOM_APP_REVIEW_URL}/list` 的内容。 */
export interface CustomAppReviewList {
  v: 1;
  /** 现在算过审的指纹，不含带敏感标签的。 */
  reviewed: string[];
  /** 带敏感标签的过审指纹和它的标签。另放一个键，是因为不认识这个键的旧客户端就看不到这些包。 */
  restricted: Record<string, CustomAppContentFlag[]>;
  /** 审核被撤销的指纹和撤销原因。原因是审核人写的文字，只当文本显示。 */
  revoked: Record<string, string>;
  /**
   * 登记过的指纹（含已撤销的）→ 归属编号：同一个 App 标识、同一位作者的各个版本编号相同，用来认出新旧两版出自同一位作者。
   * 只在同一份名单里比较才有意义。没登记作者的版本不在里面，旧后端发的名单整个没有这一项。
   */
  owners: Record<string, string>;
}

export const REVOKE_REASON_MAX_LENGTH = 500;

// 审核的口径见 docs/custom-apps.md「审核的口径」。Discord 送审面板（infra/amsg-relay/relay.py）写的是同一个意思，改动两边一起改
/** 应用市场底部和过审 App 的安装页上的声明。 */
export const CUSTOM_APP_REVIEW_DISCLAIMER = 'App 由第三方作者制作。审核主要检查代码安全与用户数据保护，通过审核不代表开发组认同其内容或立场。';
/** 提交审核前给作者看的审核范围。 */
export const CUSTOM_APP_REVIEW_SCOPE = '审核主要检查恶意代码与用户数据安全。冒用他人商标或存在其他侵权内容的 App 将被退回，含敏感内容的将添加标签。';

/**
 * 审核人能给过审版本打的敏感内容标签，按这个顺序存和显示。带任意一个就只在网页版与安卓包可用。
 * 代号和中转机器人（infra/amsg-relay/relay.py）里的那份一致，改动两边一起改。
 */
export const CUSTOM_APP_CONTENT_FLAGS = ['adult', 'gore', 'sensitive'] as const;
export type CustomAppContentFlag = typeof CUSTOM_APP_CONTENT_FLAGS[number];

export const CUSTOM_APP_CONTENT_FLAG_LABELS: Record<CustomAppContentFlag, string> = {
  adult: '成人 / 暴露',
  gore: '血腥 / 猎奇',
  sensitive: '其他敏感内容',
};

/** 不可信输入里的标签：认得的留下，去重并按固定顺序排好；不是数组返回 null。 */
export function normalizeCustomAppContentFlags(raw: unknown): CustomAppContentFlag[] | null {
  if (!Array.isArray(raw)) return null;
  return CUSTOM_APP_CONTENT_FLAGS.filter(flag => raw.includes(flag));
}

/** 名单是网络上来的，当不可信输入读：格式不对返回 null，条目不合规的丢掉。没有 restricted、owners 的旧名单当它们是空的。 */
export function parseCustomAppReviewList(raw: unknown): CustomAppReviewList | null {
  if (!raw || typeof raw !== 'object') return null;
  const { v, reviewed, restricted, revoked, owners } = raw as Record<string, unknown>;
  if (v !== 1 || !Array.isArray(reviewed) || !revoked || typeof revoked !== 'object' || Array.isArray(revoked)) return null;
  const cleanRevoked: Record<string, string> = {};
  for (const [fingerprint, reason] of Object.entries(revoked)) {
    if (FINGERPRINT_PATTERN.test(fingerprint) && typeof reason === 'string') cleanRevoked[fingerprint] = reason.slice(0, REVOKE_REASON_MAX_LENGTH);
  }
  const cleanRestricted: Record<string, CustomAppContentFlag[]> = {};
  if (restricted && typeof restricted === 'object' && !Array.isArray(restricted)) {
    for (const [fingerprint, flags] of Object.entries(restricted)) {
      const clean = normalizeCustomAppContentFlags(flags);
      // 一个认得的标签都没有就不算带标，也不当过审：说不清它该不该进 iOS 包
      if (FINGERPRINT_PATTERN.test(fingerprint) && clean?.length && !(fingerprint in cleanRevoked)) cleanRestricted[fingerprint] = clean;
    }
  }
  const cleanOwners: Record<string, string> = {};
  if (owners && typeof owners === 'object' && !Array.isArray(owners)) {
    for (const [fingerprint, owner] of Object.entries(owners)) {
      if (FINGERPRINT_PATTERN.test(fingerprint) && typeof owner === 'string' && FINGERPRINT_PATTERN.test(owner)) cleanOwners[fingerprint] = owner;
    }
  }
  return {
    v: 1,
    // 同一个指纹两边都有时按撤销算；又在带标里的按带标算，宁可少放行一个平台
    reviewed: reviewed.filter((item): item is string => typeof item === 'string' && FINGERPRINT_PATTERN.test(item) && !(item in cleanRevoked) && !(item in cleanRestricted)),
    restricted: cleanRestricted,
    revoked: cleanRevoked,
    owners: cleanOwners,
  };
}

export type CustomAppReviewStatus = 'reviewed' | 'restricted' | 'revoked' | 'none';

const hasOwn = (record: object, key: string) => Object.prototype.hasOwnProperty.call(record, key);

export function customAppReviewStatus(fingerprint: string, list: CustomAppReviewList): CustomAppReviewStatus {
  if (hasOwn(list.revoked, fingerprint)) return 'revoked';
  if (hasOwn(list.restricted, fingerprint)) return 'restricted';
  return list.reviewed.includes(fingerprint) ? 'reviewed' : 'none';
}

/**
 * 两个版本是不是同一位作者的，只认审核后端的登记，不看包里写的署名和标识。
 * 任一版没登记作者、名单是旧格式或一份都没有时是 unknown。
 */
export function customAppAuthorRelation(a: string, b: string, list: CustomAppReviewList | null): 'same' | 'different' | 'unknown' {
  if (a === b) return 'same';
  const [ownerA, ownerB] = [list?.owners[a], list?.owners[b]];
  if (!ownerA || !ownerB) return 'unknown';
  return ownerA === ownerB ? 'same' : 'different';
}

/** 这个指纹带的敏感标签；没带、没过审、没有名单都是空数组。 */
export const customAppContentFlags = (fingerprint: string, list: CustomAppReviewList | null): CustomAppContentFlag[] =>
  list && customAppReviewStatus(fingerprint, list) === 'restricted' ? list.restricted[fingerprint] : [];

/** 带敏感标签的包在不带它们的构建（iOS 安装包）里装不上、打不开时给用户看的话。 */
export const CUSTOM_APP_RESTRICTED_MESSAGE = '此应用包含敏感内容，不支持在此版本中使用';
/** App Store 构建不带自定义 App（docs/ios-package.md），点安装链接、装协同作品时给用户看。 */
export const CUSTOM_APP_UNSUPPORTED_MESSAGE = '此版本不支持自定义应用';

/** 过审的包的下载地址（原样的 zip）。 */
export const customAppPackageUrl = (fingerprint: string): string => `${CUSTOM_APP_REVIEW_URL}/packages/${fingerprint}.zip`;

/** 安装链接里放指纹的查询参数。 */
export const CUSTOM_APP_INSTALL_PARAM = 'install-app';

/** 安装链接指向的站点。链接发出去就收不回来，所以写死，不随自部署的构建变量变。 */
export const CUSTOM_APP_INSTALL_SITE = 'https://friedsully.com';

/** 过审的包的安装链接，审核机器人发给作者的也是这个形态。 */
export const customAppInstallLink = (fingerprint: string): string => `${CUSTOM_APP_INSTALL_SITE}/?${CUSTOM_APP_INSTALL_PARAM}=${fingerprint}`;
