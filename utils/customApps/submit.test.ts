// 应用内送审的客户端：凭证放哪、会不会漏进备份和日志，断网重试会不会送出两条（docs/custom-apps.md「在应用里送审」）。
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const packageHas = vi.hoisted(() => vi.fn((_feature: string) => true));
vi.mock('../iosPackage', () => ({ IS_IOS_PACKAGE: false, IS_PACKAGED_APP: false, packageHas }));
const deployment = vi.hoisted(() => ({ source: 'official' }));
vi.mock('../amsgRelay', async (orig) => ({ ...(await orig<object>()), getRelayDeploymentSource: async () => deployment.source }));
const globalConfig = vi.hoisted(() => ({ relayToken: '' as string | undefined }));
vi.mock('../activeMsgStore', () => ({ ActiveMsgStore: { getGlobalConfig: async () => globalConfig } }));

import { canSubmitCustomApps } from '../../components/customApps/CustomAppSubmitEntry';
import { canMigrateLocalKey } from '../independentUserRemap';
import { privateLocalExcluded } from '../userSpaceBackup';
import { isSharedSpaceKey } from '../userSpaces';
import {
  COMMUNITY_SESSION_KEY, CommunityError, checkDiscordLogin, fetchCommunityConfig,
  logoutCommunity, readCommunitySession, readPendingDiscordLogin, resolveCommunityIdentity, startDiscordLogin,
} from '../community/account';
import { countCharacters } from '../community/upload';
import { fetchCustomAppSubmitOverview, parseCustomAppSubmitOverview, publishCustomApp, reviewedFingerprint, runCustomAppSubmitJob, type CustomAppSubmitJob } from './submit';

const CREDENTIAL = `aps_${'a1B2'.repeat(10)}xyz`;
const TOKEN = 'T'.repeat(43);
const reply = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });
const storeSession = (extra = {}) => localStorage.setItem(COMMUNITY_SESSION_KEY, JSON.stringify({ credential: CREDENTIAL, name: '小明', ...extra }));

/** 只实现用得到的几样；script 按顺序决定每次 PUT 的结局。 */
const uploads: string[] = [];
let script: ('ok' | 'network' | 'hang')[] = [];
class FakeXhr {
  upload: { onprogress?: (event: { loaded: number }) => void } = {};
  status = 0; responseText = '';
  onload?: () => void; onerror?: () => void; onabort?: () => void;
  private url = '';
  open(_method: string, url: string) { this.url = url; }
  setRequestHeader() {}
  abort() { this.onabort?.(); }
  send(blob: Blob) {
    const outcome = script.shift() ?? 'ok';
    uploads.push(`${this.url.split('/').pop()}:${outcome}`);
    this.upload.onprogress?.({ loaded: blob.size });
    if (outcome === 'hang') return;
    queueMicrotask(() => { if (outcome === 'network') this.onerror?.(); else { this.status = 200; this.onload?.(); } });
  }
}

const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
const job = (): CustomAppSubmitJob => ({ kind: 'package', appId: 'a.b', text: ' 新增夜间模式 ', package: new Blob(['PK']), screenshots: [new Blob(['1']), new Blob(['2'])] });

/** 测试环境只有 localStorage。 */
const memoryStorage = () => { const map = new Map<string, string>(); return { getItem: (key: string) => map.get(key) ?? null, setItem: (key: string, value: string) => { map.set(key, value); }, removeItem: (key: string) => { map.delete(key); } }; };

beforeEach(() => {
  localStorage.clear(); vi.stubGlobal('sessionStorage', memoryStorage());
  uploads.length = 0; script = []; globalConfig.relayToken = ''; deployment.source = 'official';
  packageHas.mockImplementation(() => true); warn.mockClear(); logged.mockClear();
  vi.stubGlobal('XMLHttpRequest', FakeXhr);
});
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

describe('谁能送审', () => {
  it('只有官方来源、并且带「App 制作」的构建；iOS 包和自部署站点没有入口', async () => {
    expect(await canSubmitCustomApps()).toBe(true);
    for (const source of ['unofficial', 'unknown']) { deployment.source = source; expect(await canSubmitCustomApps()).toBe(false); }
    deployment.source = 'official';
    for (const missing of ['customApps', 'customAppMaker']) { packageHas.mockImplementation((feature) => feature !== missing); expect(await canSubmitCustomApps()).toBe(false); }
  });

  it('配置拉不到、旧后端、版本不认识都当未开放', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => reply(200, { v: 1, discordLogin: false })));
    expect(await fetchCommunityConfig()).toEqual({ discordLogin: false });
    for (const response of [() => reply(404, {}), () => reply(200, { v: 2, discordLogin: true }), () => { throw new TypeError('offline'); }]) {
      vi.stubGlobal('fetch', vi.fn(async () => response()));
      expect(await fetchCommunityConfig()).toBeNull();
    }
  });
});

describe('凭证', () => {
  it('是设备状态：各用户空间共用、不进备份、不随迁入独立用户', () => {
    expect(isSharedSpaceKey(COMMUNITY_SESSION_KEY)).toBe(true);
    expect(privateLocalExcluded(COMMUNITY_SESSION_KEY)).toBe(true);
    expect(canMigrateLocalKey(COMMUNITY_SESSION_KEY)).toBe(false);
  });

  it('没登录时用本机的中转令牌；登录过就用登录凭证，过没过期不由本机判断', async () => {
    expect(await resolveCommunityIdentity()).toBeNull();
    globalConfig.relayToken = ` ${TOKEN} `;
    expect(await resolveCommunityIdentity()).toEqual({ kind: 'token', credential: TOKEN, name: '' });
    storeSession();
    expect(await resolveCommunityIdentity()).toEqual({ kind: 'discord', credential: CREDENTIAL, name: '小明' });
    // 以前的版本存过到期时间；后端每次使用都顺延，本机那个数不算数
    storeSession({ expiresAt: 1 });
    expect((await resolveCommunityIdentity())?.kind).toBe('discord');
  });

  it('失效后删掉本机那枚；报错和日志里没有凭证', async () => {
    storeSession();
    vi.stubGlobal('fetch', vi.fn(async () => reply(401, { error: 'invalid_session', message: '登录已失效，请重新登录' })));
    await expect(fetchCustomAppSubmitOverview(CREDENTIAL)).rejects.toMatchObject({ code: 'invalid_session', message: '登录已失效，请重新登录' });
    expect(readCommunitySession()).toBeNull();
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('Failed to fetch'); }));
    await expect(fetchCustomAppSubmitOverview(CREDENTIAL)).rejects.toMatchObject({ code: 'network' });
    // 后端说明了原因的只记一行，断网的把原始错误留进「查看报错」
    expect(warn).toHaveBeenCalledTimes(1);
    expect(logged).toHaveBeenCalledTimes(1);
    expect(logged.mock.calls[0].some((item) => item instanceof TypeError)).toBe(true);
    expect([...warn.mock.calls, ...logged.mock.calls].flat().map(String).join(' ')).not.toContain(CREDENTIAL);
  });

  it('退出登录时没通知到后端：本机照样退出，只记警告，不进「查看报错」', async () => {
    storeSession();
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('Failed to fetch'); }));
    await logoutCommunity(CREDENTIAL);
    expect(readCommunitySession()).toBeNull();
    expect(warn).toHaveBeenCalledOnce();
    expect(logged).not.toHaveBeenCalled();
  });

  it('登录：编号只放 sessionStorage，取到凭证后编号作废；登录地址只收网址', async () => {
    const pending = { loginId: 'id', loginUrl: 'https://discord.com/oauth2/authorize?x=1', code: '482 913', expiresAt: Date.now() + 60_000 };
    vi.stubGlobal('fetch', vi.fn(async () => reply(200, { ...pending, loginUrl: 'javascript:alert(1)' })));
    await expect(startDiscordLogin()).rejects.toMatchObject({ code: 'bad_response' });
    vi.stubGlobal('fetch', vi.fn(async () => reply(200, pending)));
    await startDiscordLogin();
    expect(readPendingDiscordLogin()).toEqual(pending);
    expect(localStorage.length).toBe(0);
    vi.stubGlobal('fetch', vi.fn(async () => reply(200, { status: 'pending' })));
    expect(await checkDiscordLogin('id')).toBe('pending');
    vi.stubGlobal('fetch', vi.fn(async () => reply(200, { status: 'done', credential: CREDENTIAL, expiresAt: Date.now() + 1000, user: { name: '小明' } })));
    expect(await checkDiscordLogin('id')).toBe('done');
    expect(readCommunitySession()).toMatchObject({ credential: CREDENTIAL, name: '小明' });
    expect(readPendingDiscordLogin()).toBeNull();
  });

  it('登录成了、凭证却存不下或读不懂：明说失败、记下原因，不当成还在等', async () => {
    const done = { status: 'done', credential: CREDENTIAL, expiresAt: Date.now() + 1000 };
    vi.stubGlobal('fetch', vi.fn(async () => reply(200, { ...done, credential: 'x' })));
    expect(await checkDiscordLogin('id')).toBe('failed');
    vi.stubGlobal('fetch', vi.fn(async () => reply(200, done)));
    vi.stubGlobal('localStorage', { setItem: () => { throw new DOMException('满了', 'QuotaExceededError'); } });
    expect(await checkDiscordLogin('id')).toBe('failed');
    expect(logged).toHaveBeenCalledTimes(2);
    expect(logged.mock.calls.flat().map(String).join(' ')).not.toContain(CREDENTIAL);
  });
});

describe('上传和提交', () => {
  /** 中转那一侧：发一张凭单，submit 按 answers 依次回。 */
  const relay = (answers: (() => Response)[]) => {
    const calls: { action: string; body: any }[] = [];
    vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit) => {
      const action = url.split('/').pop()!;
      calls.push({ action, body: JSON.parse(String(init.body)) });
      return action === 'upload' ? reply(200, { uploadId: `u${calls.length}`, uploadUrl: 'https://review.test/uploads/x' }) : (answers.shift() ?? (() => reply(200, { ok: true, superseded: 0 })))();
    }));
    return calls;
  };
  const run = (item: CustomAppSubmitJob, signal = new AbortController().signal, onProgress = vi.fn()) => runCustomAppSubmitJob(CREDENTIAL, item, signal, onProgress);

  it('先要凭单，传包和图，再带着更新内容提交', async () => {
    const calls = relay([]);
    const progress = vi.fn();
    await run(job(), undefined, progress);
    expect(calls).toEqual([{ action: 'upload', body: { kind: 'package', screenshots: 2 } }, { action: 'submit', body: { uploadId: 'u1', notes: '新增夜间模式' } }]);
    expect(uploads).toEqual(['package:ok', 'shot-1:ok', 'shot-2:ok']);
    expect(progress.mock.calls.at(-2)?.[0]).toEqual({ phase: 'uploading', percent: 100 });
    expect(progress.mock.calls.at(-1)?.[0]).toEqual({ phase: 'committing' });
  });

  it('传到一半断网：重试沿用凭单，只补没传完的', async () => {
    const calls = relay([]);
    script = ['ok', 'network'];
    const item = job();
    await expect(run(item)).rejects.toMatchObject({ code: 'network' });
    expect(calls.map((call) => call.action)).toEqual(['upload']);
    await run(item);
    expect(uploads).toEqual(['package:ok', 'shot-1:network', 'shot-1:ok', 'shot-2:ok']);
    expect(calls.map((call) => call.action)).toEqual(['upload', 'submit']);
  });

  it('提交没等到回音：重试用同一张凭单，不重传、不另要凭单', async () => {
    const calls = relay([() => { throw new TypeError('Failed to fetch'); }]);
    const item = job();
    await expect(run(item)).rejects.toMatchObject({ code: 'network' });
    await run(item);
    expect(calls.map((call) => [call.action, call.body.uploadId])).toEqual([['upload', undefined], ['submit', 'u1'], ['submit', 'u1']]);
    expect(uploads).toHaveLength(3);
  });

  it('改简介没有要传的文件：直接提交，重试时原样再交一次', async () => {
    const calls = relay([() => { throw new TypeError('Failed to fetch'); }]);
    const item: CustomAppSubmitJob = { kind: 'description', appId: 'a.b', text: ' 新简介\n第二行 ', screenshots: [] };
    const progress = vi.fn();
    await expect(run(item, undefined, progress)).rejects.toMatchObject({ code: 'network' });
    await run(item);
    const sent = { action: 'description', body: { appId: 'a.b', description: '新简介\n第二行' } };
    expect(calls).toEqual([sent, sent]);
    expect(progress.mock.calls).toEqual([[{ phase: 'committing' }]]);
  });

  it('上一次还在处理时等几秒，用同一张凭单再问', async () => {
    vi.useFakeTimers();
    const calls = relay([() => reply(409, { error: 'busy', message: '正在处理' })]);
    const done = run(job());
    await vi.advanceTimersByTimeAsync(6_000);
    await done;
    expect(calls.map((call) => call.action)).toEqual(['upload', 'submit', 'submit']);
  });

  it('凭单过期后重试重新要一张、整组重传', async () => {
    const calls = relay([() => reply(404, { error: 'upload_expired', message: '上传已过期' })]);
    const item = job();
    await expect(run(item)).rejects.toMatchObject({ code: 'upload_expired' });
    await run(item);
    expect(calls.map((call) => call.action)).toEqual(['upload', 'submit', 'upload', 'submit']);
    expect(uploads).toHaveLength(6);
  });

  it('上传中取消：请求中止，不提交，也不算失败', async () => {
    const calls = relay([]);
    script = ['ok', 'hang'];
    const controller = new AbortController();
    const done = run(job(), controller.signal).catch((caught) => caught);
    await vi.waitFor(() => expect(uploads).toHaveLength(2));
    controller.abort();
    expect(await done).not.toBeInstanceOf(CommunityError);
    expect(calls.map((call) => call.action)).toEqual(['upload']);
  });

  it('要凭单时取消：立刻停下，不等超时', async () => {
    vi.stubGlobal('fetch', vi.fn((_url: string, init: RequestInit) => new Promise((_resolve, reject) => init.signal!.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError'))))));
    const controller = new AbortController();
    const done = run(job(), controller.signal).catch((caught) => caught);
    controller.abort();
    expect(await done).not.toBeInstanceOf(CommunityError);
    expect(logged).not.toHaveBeenCalled();
  });

  it('上传一分钟没有动静按断了处理', async () => {
    vi.useFakeTimers();
    relay([]);
    script = ['hang'];
    const done = run(job()).catch((caught) => caught);
    await vi.advanceTimersByTimeAsync(61_000);
    expect(await done).toMatchObject({ code: 'timeout' });
  });

  it('已过审的包带回指纹，形状不对的指纹不要', async () => {
    const fingerprint = 'a'.repeat(64);
    relay([() => reply(409, { error: 'already_reviewed', message: '此包已过审', fingerprint })]);
    const error = await run(job()).catch((caught) => caught);
    expect(error).toMatchObject({ code: 'already_reviewed' });
    expect(reviewedFingerprint(error)).toBe(fingerprint);
    relay([() => reply(409, { error: 'already_reviewed', message: '此包已过审', fingerprint: 'x' })]);
    expect(reviewedFingerprint(await run(job()).catch((caught) => caught))).toBeUndefined();
  });
});

describe('我的 App 和送审记录', () => {
  it('展示状态、每一版能不能安装都照后端给的，认不出的当没列出来、不可安装', () => {
    const parsed = parseCustomAppSubmitOverview({
      today: {},
      apps: [{ listed: true, unlistedReason: null }, { listed: false, unlistedReason: 'taken' }, { listed: false, unlistedReason: '新原因' }, {}].map((state) => ({ appId: 'a.b', name: '小日记', status: 'reviewed', publicListing: true, ...state })),
      submissions: [['approved', 'reviewed'], ['approved', 'revoked'], ['rejected', 'reviewed'], ['approved', null]].map(([status, versionStatus], index) => ({ id: String(index), kind: 'package', status, versionStatus })),
    });
    expect(parsed.apps.map((app) => [app.listed, app.unlistedReason])).toEqual([[true, null], [false, 'taken'], [false, null], [false, null]]);
    expect(parsed.submissions.map((item) => item.installable)).toEqual([true, false, false, false]);
  });

  it('发布到论坛：帖子发了、地址没登记上按失败抛出并记日志；附注带回', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => reply(200, { ok: true, postUrl: 'https://discord.com/channels/1/2', recorded: true, note: '旧帖没改成。' })));
    expect(await publishCustomApp(CREDENTIAL, 'a.b')).toBe('旧帖没改成。');
    vi.stubGlobal('fetch', vi.fn(async () => reply(200, { ok: true, postUrl: 'https://discord.com/channels/1/2', recorded: false, note: '' })));
    await expect(publishCustomApp(CREDENTIAL, 'a.b')).rejects.toMatchObject({ code: 'publish_unrecorded', message: expect.stringContaining('不会重复发帖') });
    expect(warn).toHaveBeenCalledOnce();
  });

  it('认不出的条目跳过，帖子地址只收 https，缺的上限用默认值', () => {
    const parsed = parseCustomAppSubmitOverview({
      today: { used: 2, limit: 6 },
      apps: [{ appId: 'a.b', name: '小日记', status: 'revoked', revokeReason: '有问题', postUrl: 'javascript:alert(1)', screenshots: ['x', 'b'.repeat(64)], contentFlags: ['adult', '?'] }, { appId: 'no.name' }, 3],
      submissions: [{ id: '1', kind: 'package', status: 'rejected', note: '请修改' }, { id: '2', kind: 'package', status: '新状态' }, { id: '3', kind: '新种类', status: 'pending' }],
    });
    expect(parsed.apps).toHaveLength(1);
    expect(parsed.apps[0]).toMatchObject({ revoked: true, postUrl: '', screenshots: ['b'.repeat(64)], contentFlags: ['adult'], publicListing: false });
    expect(parsed.submissions.map((item) => [item.id, item.note, item.text])).toEqual([['1', '请修改', '']]);
    expect(parsed.limits).toMatchObject({ screenshots: 4, notes: 500, description: 300 });
    expect(() => parseCustomAppSubmitOverview({ apps: [] })).toThrow(CommunityError);
  });

  it('字数按字符数算，和后端一致', () => {
    expect(countCharacters(' 你好🌙\n')).toBe(3);
  });
});
