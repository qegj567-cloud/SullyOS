/**
 * 发送前同意：iOS 安装包里，把内容发给某家模型服务商之前先征得用户同意，按域名记一次。
 * 手机直接发出的请求在全局 fetch 出口检查；交给主动消息 Worker 代发的，在交出地址和密钥之前检查。
 * 取舍见 docs/in-use-notices.md「发送前同意」。
 *
 * 这里只有记录和排队，不依赖 React，也不引用主动消息的代码：确认卡订阅这里的状态，
 * 云端凭据的清理由主动消息那边登记进来。
 */
import { IS_IOS_PACKAGE } from './iosPackage';

/** `sullyos_notice_` 前缀让各用户空间共用；记的是这台设备上的同意，不进备份。值是 { 域名: 同意时间 }。 */
export const PROVIDER_CONSENT_KEY = 'sullyos_notice_provider_consent_v1';

export class ProviderConsentDeclinedError extends Error {
    readonly providerConsentDeclined = true;
    constructor(readonly host: string) {
        super(`未同意向 ${host} 发送内容，可在设置中更改`);
        this.name = 'ProviderConsentDeclinedError';
    }
}

/** 用户没同意而没发出去，不是故障：调用方据此不重试、不记进「查看报错」。 */
export const isProviderConsentDeclined = (error: unknown): error is ProviderConsentDeclinedError =>
    !!error && typeof error === 'object' && (error as { providerConsentDeclined?: unknown }).providerConsentDeclined === true;

/**
 * 需要征得同意的域名（含端口，小写）；不需要的返回 null。
 * 相对地址发往应用自身。`.invalid` 是保留顶级域、永远解析不到（演示模式和提醒的占位地址用它），
 * 内容不会发给任何人。
 */
export function providerHostOf(url: string | null | undefined): string | null {
    if (!url) return null;
    let parsed: URL;
    try { parsed = new URL(url); } catch { return null; }
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    return parsed.hostname.toLowerCase().endsWith('.invalid') ? null : parsed.host.toLowerCase();
}

/** 'declined' 是在确认卡上拒绝，'revoked' 是在设置里撤回。 */
export type ProviderConsentWithdrawReason = 'declined' | 'revoked';
type WithdrawHandler = (host: string, reason: ProviderConsentWithdrawReason) => Promise<void>;
type GrantHandler = (host: string) => void;

// 存储写不进去时，这次运行里的同意照样算数
const grantedThisRun = new Set<string>();
// 拒绝和撤回只记在内存里：这次运行不再询问（后台同步不会在用户刚说不之后又弹卡），
// 要恢复就在设置里改为同意；重开应用后重新询问
const declined = new Set<string>();
const waiting = new Map<string, { promise: Promise<boolean>; resolve: (agreed: boolean) => void }>();
const listeners = new Set<() => void>();
const withdrawHandlers = new Set<WithdrawHandler>();
const grantHandlers = new Set<GrantHandler>();

function readRecords(): Record<string, number> {
    try {
        const parsed = JSON.parse(localStorage.getItem(PROVIDER_CONSENT_KEY) || '{}');
        return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
    } catch {
        return {}; // 读不到就当没同意过：宁可多问一次
    }
}

/** 写不进去时返回原因；同意靠 grantedThisRun、拒绝和撤回靠 declined 撑过这次运行。 */
function writeRecords(records: Record<string, number>): unknown {
    try { localStorage.setItem(PROVIDER_CONSENT_KEY, JSON.stringify(records)); return undefined; } catch (error) { return error ?? new Error('unknown'); }
}

const notify = () => listeners.forEach(listener => listener());

export function subscribeProviderConsent(listener: () => void): () => void {
    listeners.add(listener);
    return () => { listeners.delete(listener); };
}

// 拒绝和撤回优先：撤回时存储没写进去，旧记录还在，也不能当作同意
const hasConsent = (host: string) => !declined.has(host) && (grantedThisRun.has(host) || host in readRecords());

/**
 * 不询问，只看现在能不能发：不需要同意的地址、已同意的域名返回 true；没答复过、拒绝过的返回 false。
 * 后台同步用它跳过还没同意的服务商，等用户自己发起请求时再问。
 */
export function hasProviderConsent(url: string | null | undefined): boolean {
    const host = IS_IOS_PACKAGE ? providerHostOf(url) : null;
    return !host || hasConsent(host);
}

/** 已同意的服务商，按同意时间从新到旧。 */
export function listProviderConsents(): { host: string; acceptedAt: number }[] {
    const records = readRecords();
    for (const host of grantedThisRun) if (!(host in records)) records[host] = Date.now();
    for (const host of declined) delete records[host];
    return Object.entries(records).map(([host, acceptedAt]) => ({ host, acceptedAt })).sort((a, b) => b.acceptedAt - a.acceptedAt);
}

/** 这次运行里拒绝或撤回过的服务商。 */
export const listDeclinedProviders = (): string[] => [...declined];

/** 正在等用户答复的那一家；同时有几家时一次只问一家。 */
export const pendingProviderConsentHost = (): string | null => waiting.keys().next().value ?? null;

/**
 * 同意过返回 true；这次运行里拒绝过返回 false；都没有就排队询问，等用户答复。
 * 同一家同时被多处询问时只出一张确认卡。iOS 安装包之外不询问。
 */
export function ensureProviderConsent(url: string | null | undefined): Promise<boolean> {
    const host = IS_IOS_PACKAGE ? providerHostOf(url) : null;
    if (!host || hasConsent(host)) return Promise.resolve(true);
    if (declined.has(host)) return Promise.resolve(false);
    let entry = waiting.get(host);
    if (!entry) {
        let resolve!: (agreed: boolean) => void;
        const promise = new Promise<boolean>(r => { resolve = r; });
        entry = { promise, resolve };
        waiting.set(host, entry);
        notify();
    }
    return entry.promise;
}

/** 逐个确认；有一家没同意就抛 ProviderConsentDeclinedError，后面的不再问。 */
export async function requireProviderConsent(urls: readonly (string | null | undefined)[]): Promise<void> {
    for (const url of urls) {
        if (!(await ensureProviderConsent(url))) throw new ProviderConsentDeclinedError(providerHostOf(url)!);
    }
}

/** 记下同意：确认卡上点同意，或在设置里对拒绝过的那一家改为同意。 */
export function grantProviderConsent(host: string): void {
    declined.delete(host);
    grantedThisRun.add(host);
    writeRecords({ ...readRecords(), [host]: Date.now() });
    waiting.get(host)?.resolve(true);
    waiting.delete(host);
    notify();
    grantHandlers.forEach(handler => handler(host));
}

async function runWithdrawHandlers(host: string, reason: ProviderConsentWithdrawReason): Promise<void> {
    for (const handler of withdrawHandlers) await handler(host, reason);
}

/** 确认卡的答复。 */
export function answerProviderConsent(host: string, agreed: boolean): void {
    if (agreed) { grantProviderConsent(host); return; }
    declined.add(host);
    waiting.get(host)?.resolve(false);
    waiting.delete(host);
    notify();
    // 升级前就在用的服务商，云端可能还存着它的凭据。清理失败时云端会继续向它发送，必须留下记录。
    runWithdrawHandlers(host, 'declined').catch(error => console.error('[provider-consent] 拒绝后清理云端凭据失败', error));
}

/**
 * 撤回同意：先删本机记录并按拒绝处理，再等云端清理做完。
 * 清理失败时抛出原错误，本机记录保持已撤回。
 */
export async function revokeProviderConsent(host: string): Promise<void> {
    grantedThisRun.delete(host);
    declined.add(host);
    const { [host]: _removed, ...rest } = readRecords();
    const writeError = writeRecords(rest);
    // 这次运行里已按拒绝处理；记录没删掉的话重开应用后同意会回来，要让用户查得到
    if (writeError) console.error('[provider-consent] 撤回未能写入本机存储', PROVIDER_CONSENT_KEY, writeError);
    notify();
    await runWithdrawHandlers(host, 'revoked');
}

/** 登记「不再同意某家服务商」时要做的清理（主动消息删除云端存的模型凭据）。 */
export function registerProviderConsentWithdrawHandler(handler: WithdrawHandler): () => void {
    withdrawHandlers.add(handler);
    return () => { withdrawHandlers.delete(handler); };
}

/** 登记「同意了某家服务商」之后要做的事（主动消息把这家的凭据补传上云）。 */
export function registerProviderConsentGrantHandler(handler: GrantHandler): () => void {
    grantHandlers.add(handler);
    return () => { grantHandlers.delete(handler); };
}

/** 仅测试用：清掉内存里的状态。 */
export function resetProviderConsentForTest(): void {
    grantedThisRun.clear();
    declined.clear();
    waiting.clear();
    listeners.clear();
    withdrawHandlers.clear();
    grantHandlers.clear();
}
