/**
 * 自定义 App 的使用统计（docs/analytics.md「自定义 App」）。
 * 装了哪些 App 是用户的隐私：属性只按白名单重新写成字面量，App 的标识、名字、作者、版本、代码和报错原文一个字都不进上报。
 */
import { trackEvent } from './analytics';
import type { CustomAppHostEvent } from './customApps/hostApi';

const IMPORT_RESULT = {
    invalid: '没通过校验',
    review: '进入安装页',
    installed: '新装',
    updated: '更新',
    failed: '安装失败',
} as const;

/** 包是从哪来的：选的文件、协同工作里让模型做的、用安装链接下载的过审包，还是在应用市场点的获取、更新。 */
const IMPORT_ORIGIN = {
    file: '文件',
    maker: '协同',
    link: '链接',
    catalog: '浏览',
} as const;
export type CustomAppImportOrigin = keyof typeof IMPORT_ORIGIN;

// 值和代码里的停止原因同名；仍按表重新取字面量，不把收到的字符串原样带出去。
const STOP_REASON: Record<string, string> = {
    'node-limit': 'node-limit',
    'message-rate': 'message-rate',
    'worker-error': 'worker-error',
    unresponsive: 'unresponsive',
};

/**
 * 从应用管理导入一个包，每走到一个结局报一次。进入安装页之后没有下文的，就是在安装页点了取消或返回，
 * 所以「进入安装页」减去「新装 + 更新 + 安装失败」就是取消的次数，不另记。
 * 带上来源，才分得出协同工作做出来的 App 最后装上了多少。
 */
export function trackCustomAppImport(result: keyof typeof IMPORT_RESULT, origin: CustomAppImportOrigin): void {
    const has = (table: object, key: string) => Object.prototype.hasOwnProperty.call(table, key);
    if (!has(IMPORT_RESULT, result) || !has(IMPORT_ORIGIN, origin)) return;
    trackEvent('应用管理导入 App', { 结果: IMPORT_RESULT[result], 来源: IMPORT_ORIGIN[origin] });
}

// 只有旧版给过授权的更新才报，键和 grantCarry.ts 的 CustomAppGrantsOutcome 同名（none 不报）。
const UPDATE_GRANTS: Record<string, string> = { kept: '全部沿用', partial: '部分沿用', held: '留待确认', reset: '重新授权' };

/** 更新一个给过授权的 App，旧版的授权怎么了；写库成功后报。 */
export function trackCustomAppUpdateGrants(outcome: unknown, origin: CustomAppImportOrigin): void {
    if (typeof outcome !== 'string' || !Object.prototype.hasOwnProperty.call(UPDATE_GRANTS, outcome) || !Object.prototype.hasOwnProperty.call(IMPORT_ORIGIN, origin)) return;
    trackEvent('更新自定义 App 的授权', { 结果: UPDATE_GRANTS[outcome], 来源: IMPORT_ORIGIN[origin] });
}

const HELD_GRANTS_ANSWER = { restored: '沿用', discarded: '不沿用' } as const;
const HELD_GRANTS_PLACE = { manager: '应用管理', launch: '启动前' } as const;

/** 用户决定要不要沿用上次的授权；写库成功后报。 */
export function trackCustomAppHeldGrants(answer: keyof typeof HELD_GRANTS_ANSWER, place: keyof typeof HELD_GRANTS_PLACE): void {
    trackEvent('自定义 App 上次的授权', { 答复: HELD_GRANTS_ANSWER[answer], 位置: HELD_GRANTS_PLACE[place] });
}

/** 卸载在确认之后、真删掉之后才报（docs/destructive-confirmations.md）。 */
export function trackCustomAppUninstalled(): void {
    trackEvent('应用管理卸载 App');
}

const GUIDE_RESULT = { saved: '已保存', cancelled: '取消', failed: '失败' } as const;

/** 在应用管理里下载开发文档，每次点按报一个结局。 */
export function trackCustomAppGuideDownload(result: keyof typeof GUIDE_RESULT): void {
    if (!Object.prototype.hasOwnProperty.call(GUIDE_RESULT, result)) return;
    trackEvent('应用管理下载开发文档', { 结果: GUIDE_RESULT[result] });
}

/** 在详情页给 App 换了图标，或恢复成包里的；写库成功之后才报。 */
export function trackCustomAppIconChanged(reset: boolean): void {
    trackEvent('应用管理换 App 图标', { 动作: reset ? '恢复原图标' : '换图标' });
}

/** App 运行中被宿主自动停掉。分母是「打开自定义 App」。 */
export function trackCustomAppStopped(reason: unknown): void {
    const known = typeof reason === 'string' && Object.prototype.hasOwnProperty.call(STOP_REASON, reason);
    trackEvent('自定义 App 被停止', { 原因: known ? STOP_REASON[reason as string] : '其他' });
}

/** 用户在运行页菜单里进入或退出全屏。 */
export function trackCustomAppFullscreen(on: boolean): void {
    trackEvent('自定义 App 切换全屏', { 动作: on === true ? '进入' : '退出' });
}

export function trackCustomAppCrashNoticeShown(): void {
    trackEvent('弹出自定义 App 未正常退出提醒');
}

// ---- 开放接口（docs/custom-apps.md「开放接口」「调模型」）----

// 文案和界面上的说法一致（应用管理的授权列表、授权弹窗）。
const GRANT_PERMISSION: Record<string, string> = {
    'user.profile': '名字和人设',
    'chat.read': '最近聊天',
    'memory.recall': '记忆',
    'calendar.read': '纪念日',
};

const MODEL_ANSWER: Record<string, string> = {
    once: '同意这一次',
    session: '这次打开期间都同意',
    always: '不再提醒',
    deny: '拒绝',
    timeout: '超时',
};

// 调用类型，和确认胶囊上的标记一致。
const MODEL_KIND: Record<string, string> = { chat: '对话', vision: '识图', speech: '语音合成' };

// 请求没发出去就被拦下的几种；值和宿主回给 App 的短码同名，仍按表重新取字面量。
const MODEL_BLOCKED: Record<string, string> = {
    limit_reached: 'limit_reached',
    not_user_triggered: 'not_user_triggered',
    busy: 'busy',
    denied: 'denied',
    no_api: 'no_api',
    unavailable: 'unavailable',
};

const lookup = (table: Record<string, string>, value: unknown, fallback: string) =>
    typeof value === 'string' && Object.prototype.hasOwnProperty.call(table, value) ? table[value] : fallback;

// ---- 写入（docs/custom-apps.md「写入」）----

// 十个目标，文案和写入记录、举报面板上的说法一致。
const WRITE_TARGET: Record<string, string> = {
    'chat.text': '私聊消息',
    'chat.html': '私聊卡片',
    'worldbook.entry': '世界书条目',
    'worldbook.character': '挂给角色的世界书条目',
    'memory.daily': '日度记忆',
    'memory.palace': '记忆宫殿',
    'bank.transaction': '银行收支',
    'life.record': '生活记录',
    'calendar.anniversary': '纪念日',
    'feed.post': '哔哔动态',
};

// 界面上把用户点出来的叫「手动」、App 自己发起的叫「自动」。
const WRITE_TRIGGER: Record<string, string> = { user: '手动', auto: '自动' };

const APP_SOURCE: Record<string, string> = { file: '文件', reviewed: '过审' };

// 确认之前就被拒的原因，按宿主回给 App 的短码重新取字面量。
const WRITE_BLOCKED: Record<string, string> = {
    permission_not_declared: '没申请权限',
    unknown_purpose: '入口不存在',
    character_not_granted: '角色不可用',
    invalid_argument: '内容不合规',
    not_user_triggered: '没有点按',
    limit_reached: '到了每日上限',
    unavailable: '目标不可用',
    denied: '这次拒绝过',
};

const WRITE_ANSWER: Record<string, string> = {
    allow: '允许',
    always: '允许并不再询问',
    deny: '拒绝',
    dismissed: '关闭时结算',
    'no-ask': '免确认',
};

const WRITE_STORED: Record<string, string> = { ok: '成功', failed: '失败', limit: '到了每日上限', duplicate: '重复跳过', partial: '部分成功' };

const JUDGE_RESULT: Record<string, string> = { done: '完成', failed: '失败', answered: '答复时中止', closed: '关闭时中止' };

// ---- 联网（docs/custom-apps.md「联网」）----

const NETWORK_HOST_ANSWER: Record<string, string> = { allow: '允许', deny: '拒绝', dismissed: '关闭时结算' };

const NETWORK_CONFIRM_ANSWER: Record<string, string> = { once: '同意这一次', session: '这次打开期间都同意', deny: '拒绝', dismissed: '关闭时结算' };

// 请求没发出去的原因，按宿主回给 App 的短码重新取字面量。
const NETWORK_BLOCKED: Record<string, string> = {
    permission_not_declared: '没申请权限',
    not_reviewed: '没过审',
    unknown_purpose: '请求不存在',
    invalid_argument: '填值不合规',
    limit_reached: '到了次数上限',
    denied: '这次拒绝过',
    unavailable: '不可用',
};

/** 一次运行里调了几次模型、联网几次。自动触发默认每天 25 次，所以 25 单独切一档。 */
function bucketRunCalls(count: number): string {
    if (count <= 0) return '0';
    if (count === 1) return '1';
    if (count <= 5) return '2-5';
    if (count <= 25) return '6-25';
    return '26+';
}

/**
 * 一次运行的统计：运行页给每次运行造一个，track 交给宿主接口和确认界面，App 关掉时调 flush。
 * 挑角色、授权、调模型确认、写入的结局、让 AI 判断是用户亲手点的或每笔都绑着点按和每日上限，逐次报；
 * 联网的目标提示和带填值确认的答复同样逐次报：都是用户亲手点的，拒绝过这次运行不再问。
 * 被拦下的每种原因一次运行只报一次（App 可能在循环里反复撞上限）；
 * 调完的模型请求和联网请求一天能有几百次，逐次报会攒出时间线，只在 flush 时报一条本次运行的汇总，一次都没调过就不报。
 */
export function createCustomAppUsageTracker(): { track(event: CustomAppHostEvent): void; flush(): void } {
    const reportedBlocks = new Set<string>();
    const reportedWriteBlocks = new Set<string>();
    const reportedNetworkBlocks = new Set<string>();
    let network = { calls: 0, failed: false };
    // 按调用类型分开攒：对话、识图、语音合成各报各的汇总
    const runs = new Map<string, { userCalls: number; autoCalls: number; failed: boolean }>();
    return {
        track(event) {
            switch (event?.type) {
                case 'pick':
                    trackEvent('自定义 App 挑角色', {
                        结果: event.picked === true ? '挑了' : '取消',
                        方式: event.many ? '多位' : '一位',
                        // 选择器上顺带授权的选项；取消时勾没勾都不作数，不报
                        ...(event.many && event.picked === true ? { 顺带授权: event.many.offered !== true ? '没有选项' : event.many.extra === true ? '勾了' : '没勾' } : {}),
                    });
                    return;
                case 'launch-gate':
                    trackEvent('自定义 App 启动前要权限', { 结果: event.passed === true ? '给全了' : '没给全' });
                    return;
                case 'grant':
                    trackEvent('自定义 App 授权', {
                        权限: lookup(GRANT_PERMISSION, event.permission, '其他'),
                        结果: event.allowed === true ? '允许' : '拒绝',
                    });
                    return;
                case 'model-confirm':
                    trackEvent('自定义 App 调模型确认', { 答复: lookup(MODEL_ANSWER, event.answer, '其他'), 类型: lookup(MODEL_KIND, event.modelKind, '其他'), 范围: event.batch === true ? '一批' : '单次' });
                    return;
                case 'model-blocked': {
                    // 同一种原因、同一种类型一次运行只报一次
                    const data = { 原因: lookup(MODEL_BLOCKED, event.code, '其他'), 类型: lookup(MODEL_KIND, event.modelKind, '其他') };
                    const key = `${data.原因}|${data.类型}`;
                    if (reportedBlocks.has(key)) return;
                    reportedBlocks.add(key);
                    trackEvent('自定义 App 调模型被拦', data);
                    return;
                }
                case 'model-done': {
                    const kind = lookup(MODEL_KIND, event.modelKind, '其他');
                    const run = runs.get(kind) ?? { userCalls: 0, autoCalls: 0, failed: false };
                    if (event.kind === 'user') run.userCalls += 1;
                    else run.autoCalls += 1;
                    if (event.ok !== true) run.failed = true;
                    runs.set(kind, run);
                    return;
                }
                case 'write-blocked': {
                    // 和调模型被拦一样，App 可能在循环里反复撞，同一种（原因、目标、触发方式）一次运行只报一次
                    // 没申请权限、入口不存在时还不知道目标，就不带目标和触发方式
                    // 写记忆宫殿时拒绝了读取记忆授权：code 也是 denied，但不是「自动入口拒绝过后不再问」
                    const data: Record<string, string> = { 原因: event.grantDenied === true ? '拒绝授权' : lookup(WRITE_BLOCKED, event.code, '其他') };
                    if (event.target !== undefined) data.目标 = lookup(WRITE_TARGET, event.target, '其他');
                    if (event.trigger !== undefined) data.触发 = lookup(WRITE_TRIGGER, event.trigger, '其他');
                    const key = `${data.原因}|${data.目标 ?? ''}|${data.触发 ?? ''}`;
                    if (reportedWriteBlocks.has(key)) return;
                    reportedWriteBlocks.add(key);
                    data.来源 = lookup(APP_SOURCE, event.source, '其他');
                    trackEvent('自定义 App 写入被拦', data);
                    return;
                }
                case 'write': {
                    const data: Record<string, string> = {
                        结果: lookup(WRITE_ANSWER, event.answer, '其他'),
                        目标: lookup(WRITE_TARGET, event.target, '其他'),
                        触发: lookup(WRITE_TRIGGER, event.trigger, '其他'),
                        来源: lookup(APP_SOURCE, event.source, '其他'),
                        范围: event.batch === true ? '一批' : '单笔',
                    };
                    if (event.stored !== undefined) data.写库 = lookup(WRITE_STORED, event.stored, '其他');
                    trackEvent('自定义 App 写入', data);
                    return;
                }
                case 'write-judge':
                    trackEvent('自定义 App 让 AI 判断', { 结果: lookup(JUDGE_RESULT, event.result, '其他'), 目标: lookup(WRITE_TARGET, event.target, '其他') });
                    return;
                case 'write-judged-answer':
                    trackEvent('自定义 App 判断后答复', { 判断: event.judge === 'done' ? '完成' : '失败', 答复: event.allowed === true ? '允许' : '拒绝' });
                    return;
                case 'network-host':
                    trackEvent('自定义 App 连接提示', { 答复: lookup(NETWORK_HOST_ANSWER, event.answer, '其他') });
                    return;
                case 'network-confirm':
                    trackEvent('自定义 App 联网确认', { 答复: lookup(NETWORK_CONFIRM_ANSWER, event.answer, '其他') });
                    return;
                case 'network-blocked': {
                    // 用户没给密钥时 code 也是 denied，和「拒绝过不再问」分开
                    const reason = event.missingSecret === true ? '没给密钥' : lookup(NETWORK_BLOCKED, event.code, '其他');
                    if (reportedNetworkBlocks.has(reason)) return;
                    reportedNetworkBlocks.add(reason);
                    trackEvent('自定义 App 联网被拦', { 原因: reason });
                    return;
                }
                case 'network-done':
                    network.calls += 1;
                    if (event.ok !== true) network.failed = true;
                    return;
                case 'report-pill':
                    trackEvent('弹出自定义 App 举报胶囊');
                    return;
                default:
            }
        },
        flush() {
            for (const [kind, run] of runs) {
                trackEvent('自定义 App 调模型', {
                    用户触发: bucketRunCalls(run.userCalls),
                    自动触发: bucketRunCalls(run.autoCalls),
                    有失败: run.failed ? '是' : '否',
                    类型: kind,
                });
            }
            if (network.calls > 0) trackEvent('自定义 App 联网', { 次数: bucketRunCalls(network.calls), 有失败: network.failed ? '是' : '否' });
            // 报过就清空，重复调 flush 不会把同一批再报一遍。
            runs.clear();
            network = { calls: 0, failed: false };
        },
    };
}

// ---- 供角色使用（docs/custom-apps.md「供角色使用」）----

const CHAT_SCENE: Record<string, string> = { 'chat.private': '私聊', 'group.groupChat': '群聊' };

// 发起没落成卡片的原因，键是 shortcuts.ts 给的代号。
const SHORTCUT_DROP = {
    malformed: '标签写坏',
    'list-failed': '应用列表读取失败',
    'not-installed': '没有安装',
    'cannot-open': '停用或打不开',
    'unknown-shortcut': '快捷方式不存在',
    'scene-unsupported': '不支持此场合',
    'switched-off': '没开开关',
    'over-limit': '超出一轮上限',
    'save-failed': '写库失败',
} as const;
export type CustomAppShortcutDrop = keyof typeof SHORTCUT_DROP;

/** 角色每发起一次报一个结局。source 是落下卡片的 App 过没过审，没落成的给 dropped。同一轮里重复的发起不报。 */
export function trackCustomAppShortcutCall(scene: unknown, fromCloud: boolean, outcome: { source: unknown } | { dropped: CustomAppShortcutDrop }): void {
    trackEvent('角色发起自定义 App 快捷方式', {
        场合: lookup(CHAT_SCENE, scene, '其他'),
        经由: fromCloud === true ? '云端下发' : '本地回复',
        ...('dropped' in outcome
            ? { 结果: '没落卡片', 原因: lookup(SHORTCUT_DROP, outcome.dropped, '其他') }
            : { 结果: '落下卡片', 来源: lookup(APP_SOURCE, outcome.source, '其他') }),
    });
}

// 这次会话里点开过的卡片，只在内存里，编号不上报。
const openedShortcutCards = new Set<number>();

/** 用户点了卡片上的「打开」。同一张卡片每次会话只报一次，反复点不会把点开的比例撑大。 */
export function trackCustomAppShortcutOpened(messageId: number, scene: unknown, source: unknown): void {
    if (openedShortcutCards.has(messageId)) return;
    openedShortcutCards.add(messageId);
    trackEvent('打开自定义 App 快捷方式卡片', { 场合: lookup(CHAT_SCENE, scene, '其他'), 来源: lookup(APP_SOURCE, source, '其他') });
}

// ---- 写入记录、不再询问、自动写入上限（应用管理）----

/** 应用管理详情页里这个 App 有写入记录、列表读出来了。每次进详情页报一次。 */
export function trackCustomAppWriteLogViewed(): void {
    trackEvent('查看自定义 App 写入记录');
}

const UNDO_RESULT = { done: '完成', partial: '没删干净', failed: '失败' } as const;

/** 撤销一笔写入，确认之后才报（docs/destructive-confirmations.md）。partial：有几条没删掉，可以重试。 */
export function trackCustomAppWriteUndo(target: unknown, result: keyof typeof UNDO_RESULT): void {
    if (!Object.prototype.hasOwnProperty.call(UNDO_RESULT, result)) return;
    trackEvent('撤销自定义 App 写入', { 目标: lookup(WRITE_TARGET, target, '其他'), 结果: UNDO_RESULT[result] });
}

/** 在应用管理里收回一项写入的「不再询问」，写库成功后报。 */
export function trackCustomAppWriteNoAskRevoked(): void {
    trackEvent('收回自定义 App 写入不再询问');
}

// 应用管理里「自动每天最多」的档位（limits.ts 的 WRITE_AUTO_PER_DAY_STEPS），档位外的值报其他。
const AUTO_WRITE_STEP: Record<string, string> = { '0': '不允许', '5': '5次', '20': '20次', '50': '50次', '100': '100次' };

/** 调了自动写入的每日上限，写库成功后报调到哪一档。 */
export function trackCustomAppAutoWriteLimit(value: number): void {
    trackEvent('调整自定义 App 自动写入上限', { 档位: lookup(AUTO_WRITE_STEP, String(value), '其他') });
}

// ---- 举报（docs/custom-apps.md「举报」）----

/** 从哪进的举报：拒绝写入后的胶囊（带着那次写入），或应用管理的详情页。 */
const REPORT_ENTRY = { pill: '拒绝后的胶囊', manager: '应用管理' } as const;
export type CustomAppReportEntry = keyof typeof REPORT_ENTRY;

const REPORT_RESULT: Record<string, string> = { sent: '成功', 'rate-limited': '被限速', failed: '没发出去' };

const entryOf = (entry: unknown) => lookup(REPORT_ENTRY, entry, '其他');

/** 举报面板打开。胶囊出现了没点的，是「弹出自定义 App 举报胶囊」减去这里入口为胶囊的次数。 */
export function trackCustomAppReportOpened(entry: CustomAppReportEntry): void {
    trackEvent('打开自定义 App 举报', { 入口: entryOf(entry) });
}

/** 面板打开后一次都没点发送就关掉了。 */
export function trackCustomAppReportCancelled(entry: CustomAppReportEntry): void {
    trackEvent('取消自定义 App 举报', { 入口: entryOf(entry) });
}

/**
 * 每点一次发送（含重试）报一次结局和附件的勾选。
 * content：被拒内容原文，只有从胶囊进来才有这一项；too-large 是超过附件上限、没法附上。
 * pkg：安装包，fingerprint 是代码超过附件上限、只带 manifest 和代码指纹。
 */
export function trackCustomAppReportSent(
    entry: CustomAppReportEntry,
    result: unknown,
    attachments: { content?: 'yes' | 'no' | 'too-large'; pkg: 'full' | 'fingerprint' | 'no' },
): void {
    const data: Record<string, string> = {
        入口: entryOf(entry),
        结果: lookup(REPORT_RESULT, result, '其他'),
        附安装包: lookup({ full: '完整', fingerprint: '只发指纹', no: '否' }, attachments.pkg, '其他'),
    };
    if (attachments.content !== undefined) data.附内容 = lookup({ yes: '是', no: '否', 'too-large': '过大' }, attachments.content, '其他');
    trackEvent('发送自定义 App 举报', data);
}

/** 没发出去之后点了复制文字或发邮件。 */
export function trackCustomAppReportFallback(action: 'copy' | 'mail'): void {
    trackEvent('自定义 App 举报改用后路', { 动作: action === 'mail' ? '发邮件' : '复制' });
}

// ---- 审核（docs/custom-apps.md「审核」）----

const REVIEW_LIST_FRESHNESS = { fresh: '新拉到的', stored: '本机存的', none: '没有' } as const;

/** 打开自定义 App 时用的是哪份审核名单：限时内拉到的、本机存的，还是一份都没有。每次打开报一次。 */
export function trackCustomAppReviewListLoaded(freshness: keyof typeof REVIEW_LIST_FRESHNESS): void {
    if (!Object.prototype.hasOwnProperty.call(REVIEW_LIST_FRESHNESS, freshness)) return;
    trackEvent('自定义 App 打开时取审核名单', { 结果: REVIEW_LIST_FRESHNESS[freshness] });
}

/** 一个已装 App 按名单核对之后来源变了，每个 App 每次变化报一次。 */
export function trackCustomAppReviewSourceChanged(change: 'up' | 'down'): void {
    if (change !== 'up' && change !== 'down') return;
    trackEvent('自定义 App 审核状态变化', { 变化: change === 'up' ? '升为过审' : '降为未审' });
}

/** 打开一个审核被撤销、还没确认过的 App，弹出撤销提示时报一次。 */
export function trackCustomAppRevokeNoticeShown(): void {
    trackEvent('弹出自定义 App 撤销审核提示');
}

const REVOKE_ANSWER = {
    continue: '继续使用',
    exported: '导出并停用',
    'export-cancelled': '导出取消',
    'export-failed': '导出失败',
    'disable-failed': '停用失败',
} as const;
export type CustomAppRevokeAnswer = keyof typeof REVOKE_ANSWER;

/** 撤销提示上每点一次按钮报一个结局。导出取消、导出失败、停用失败时提示还在，用户可以再选。 */
export function trackCustomAppRevokeNoticeAnswer(answer: CustomAppRevokeAnswer): void {
    if (!Object.prototype.hasOwnProperty.call(REVOKE_ANSWER, answer)) return;
    trackEvent('自定义 App 撤销审核提示答复', { 结果: REVOKE_ANSWER[answer] });
}

// ---- 链接安装与分享（docs/custom-apps.md「安装的几条路」「分享」）----

/** 链接安装从哪进的：在应用管理里粘贴、带着安装链接打开网页，还是在应用市场点的获取、更新。 */
const LINK_ENTRY = { paste: '粘贴', launch: '启动参数', catalog: '浏览' } as const;
export type CustomAppLinkEntry = keyof typeof LINK_ENTRY;

const LINK_RESULT = {
    review: '进入安装页',
    'invalid-input': '链接无效',
    'list-unavailable': '名单拉不到',
    revoked: '已撤销',
    'not-listed': '不在名单',
    'platform-restricted': '此平台不可用',
    'download-failed': '下载失败',
    mismatch: '指纹不符',
    'invalid-package': '包不合规',
    cancelled: '取消',
} as const;
export type CustomAppLinkResult = keyof typeof LINK_RESULT;

/**
 * 一次链接安装的结局，每次尝试报一次。进入安装页之后的结局（装上、更新、取消）看「应用管理导入 App」里来源为链接的那几条。
 * 链接无效只有粘贴才有：启动参数格式不对时悄悄忽略，不算一次尝试。
 */
export function trackCustomAppLinkInstall(entry: CustomAppLinkEntry, result: CustomAppLinkResult): void {
    const has = (table: object, key: string) => Object.prototype.hasOwnProperty.call(table, key);
    if (!has(LINK_ENTRY, entry) || !has(LINK_RESULT, result)) return;
    trackEvent('应用管理链接安装', { 入口: LINK_ENTRY[entry], 结果: LINK_RESULT[result] });
}

const CATALOG_LOAD = { fresh: '新拉到的', stored: '本机存的', none: '没有' } as const;
export type CustomAppCatalogLoad = keyof typeof CATALOG_LOAD;

/**
 * 打开应用市场，第一次取目录有了结果时报一次：新拉到的、拉不到用本机存的、两样都没有（显示失败）。
 * 失败后点重试不再报。不带目录里有几个 App、看了哪个。
 */
export function trackCustomAppCatalogOpened(load: CustomAppCatalogLoad): void {
    if (!Object.prototype.hasOwnProperty.call(CATALOG_LOAD, load)) return;
    trackEvent('应用管理打开浏览', { 结果: CATALOG_LOAD[load] });
}

const MARKET_BLOCK_ACTION = { block: '屏蔽', unblock: '取消屏蔽' } as const;
const MARKET_BLOCK_ENTRY = { press: '长按', detail: '详情页', list: '已屏蔽列表' } as const;

/** 在应用市场屏蔽或取消屏蔽一个 App，存好（或存失败）后报一次。确认框里取消的不报；不带是哪个 App、屏蔽了几个。 */
export function trackCustomAppMarketBlock(action: keyof typeof MARKET_BLOCK_ACTION, entry: keyof typeof MARKET_BLOCK_ENTRY, saved: boolean): void {
    const has = (table: object, key: string) => Object.prototype.hasOwnProperty.call(table, key);
    if (!has(MARKET_BLOCK_ACTION, action) || !has(MARKET_BLOCK_ENTRY, entry)) return;
    trackEvent('应用市场屏蔽 App', { 操作: MARKET_BLOCK_ACTION[action], 入口: MARKET_BLOCK_ENTRY[entry], 结果: saved ? '成功' : '保存失败' });
}

const SHARE_METHOD = { link: '复制链接', file: '导出文件' } as const;
const SHARE_RESULT = { done: '成功', cancelled: '取消', failed: '失败' } as const;

/** 在应用管理或应用市场的详情页分享一个 App，每次点按报一个结局。复制链接没有取消。 */
export function trackCustomAppShare(method: keyof typeof SHARE_METHOD, result: keyof typeof SHARE_RESULT, source: unknown): void {
    const has = (table: object, key: string) => Object.prototype.hasOwnProperty.call(table, key);
    if (!has(SHARE_METHOD, method) || !has(SHARE_RESULT, result)) return;
    trackEvent('分享自定义 App', { 方式: SHARE_METHOD[method], 结果: SHARE_RESULT[result], 来源: lookup(APP_SOURCE, source, '其他') });
}

// ---- 应用内送审（docs/custom-apps.md「在应用里送审」）----

/** 从哪进的送审页：协同工作的「App 制作」，还是应用市场的「我的送审」。 */
const SUBMIT_ENTRY = { maker: '协同', market: '应用市场' } as const;
export type CustomAppSubmitEntryPoint = keyof typeof SUBMIT_ENTRY;

const SUBMIT_IDENTITY = { token: '中转令牌', discord: 'Discord 登录', none: '未确认', closed: '未开放' } as const;

/** 打开送审页，查清楚开没开放、用什么身份之后报一次。 */
export function trackCustomAppSubmitOpened(entry: CustomAppSubmitEntryPoint, identity: keyof typeof SUBMIT_IDENTITY): void {
    const has = (table: object, key: string) => Object.prototype.hasOwnProperty.call(table, key);
    if (!has(SUBMIT_ENTRY, entry) || !has(SUBMIT_IDENTITY, identity)) return;
    trackEvent('打开应用内送审', { 入口: SUBMIT_ENTRY[entry], 身份: SUBMIT_IDENTITY[identity] });
}

const SUBMIT_LOGIN = { started: '开始', done: '成功', denied: '在登录页取消', cancelled: '在应用里取消', expired: '过期', failed: '失败' } as const;

/** 应用内送审的 Discord 登录：发起算一次开始，之后走到一个结局。发起就失败的只报失败。 */
export function trackCustomAppSubmitLogin(result: keyof typeof SUBMIT_LOGIN): void {
    if (!Object.prototype.hasOwnProperty.call(SUBMIT_LOGIN, result)) return;
    trackEvent('应用内送审登录', { 结果: SUBMIT_LOGIN[result] });
}

const SUBMIT_KIND = { package: '新版本', screenshots: '宣传图', description: '简介' } as const;
const SUBMIT_RESULT = { started: '开始', done: '成功', failed: '失败', cancelled: '取消' } as const;

// 后端和本机给的报错代号，按表重新取字面量；认不出的报「其他」
const SUBMIT_REASON: Record<string, string> = {
    network: '网络', timeout: '超时', bad_response: '返回有误',
    invalid_token: '身份失效', invalid_session: '身份失效', not_member: '不在社区', blocked: '被限制',
    quota_full: '次数用完', rate_limited: '过于频繁', busy: '上一次未处理完',
    invalid_package: '包不合规', not_zip: '包不合规', not_image: '图片不合规', too_large: '文件过大',
    already_reviewed: '已过审', version_revoked: '已撤销过',
    upload_expired: '上传过期', upload_changed: '上传过期', upload_locked: '上传过期',
    app_not_found: 'App 不存在', app_revoked: '审核已撤销', publish_failed: '发帖失败', publish_unrecorded: '发帖失败',
    storage_failed: '服务出错', review_unavailable: '服务出错', discord_unavailable: '服务出错', interrupted: '网络',
    unofficial_client: '未开放', not_open: '未开放', not_relayable: '未开放', invalid_request: '请求有误',
};

/** 一次提交（或重试）报一条开始、一条结局；失败另带原因。不带 App 的任何信息、字数和大小。 */
export function trackCustomAppSubmission(kind: keyof typeof SUBMIT_KIND, result: keyof typeof SUBMIT_RESULT, code?: unknown): void {
    const has = (table: object, key: string) => Object.prototype.hasOwnProperty.call(table, key);
    if (!has(SUBMIT_KIND, kind) || !has(SUBMIT_RESULT, result)) return;
    trackEvent('提交应用内送审', { 内容: SUBMIT_KIND[kind], 结果: SUBMIT_RESULT[result], ...(result === 'failed' ? { 原因: lookup(SUBMIT_REASON, code, '其他') } : {}) });
}

const SUBMIT_MANAGE = { list: '开启展示', unlist: '关闭展示', 'auto-on': '开启自动发布', 'auto-off': '关闭自动发布', publish: '发布到论坛', delete: '删除', link: '复制安装链接' } as const;
export type CustomAppManageAction = keyof typeof SUBMIT_MANAGE;

/** 在送审页管理自己过审的 App。要确认的动作在确认之后才报。 */
export function trackCustomAppManaged(action: CustomAppManageAction, ok: boolean, code?: unknown): void {
    if (!Object.prototype.hasOwnProperty.call(SUBMIT_MANAGE, action)) return;
    trackEvent('管理过审的 App', { 操作: SUBMIT_MANAGE[action], 结果: ok === true ? '成功' : '失败', ...(ok === true ? {} : { 原因: lookup(SUBMIT_REASON, code, '其他') }) });
}
