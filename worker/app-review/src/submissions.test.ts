// 送审记录：先建记录、再发审核消息、最后填回消息 ID；重试认得出上一次；以作者更晚交的为准。
import { describe, expect, it, vi } from 'vitest';
import JSZip from 'jszip';
import { pruneSubmissions } from './index';
import { ATTACHMENT, AUTHOR, REVIEWER, JPEG, MIGRATIONS, fixture, hashOf, migrate, packedOf, pngShot, zipOf } from './testFixture';

const OTHER = '111222333444555666';
type Json = Record<string, any>;
type Bytes = Uint8Array<ArrayBuffer>;

function records(options?: Parameters<typeof fixture>[0]) {
    const f = fixture(options);
    let clock = Date.now();
    const tick = (ms = 1000) => { clock += ms; vi.spyOn(Date, 'now').mockReturnValue(clock); };
    let message = 5000;
    /** 送审并发到审核频道，返回编号、消息 ID 和被顶掉的消息。 */
    const send = async (kind: string, body: Json = {}) => {
        tick();
        const opened = await f.submit(kind, body);
        expect(opened.res.status, JSON.stringify(opened.value)).toBe(200);
        const { id } = opened.value.submission as Json;
        const messageId = String(++message);
        const posted = await f.admin('/admin/submissions/posted', { submissionId: id, messageId });
        expect(posted.res.status).toBe(200);
        return { id: id as string, messageId, superseded: posted.value.superseded as string[] };
    };
    const sendZip = (zip: Bytes, body: Json = {}) => { f.serve(zip); return send('package', body); };
    const pass = (submissionId: string, body: Json = {}) => { tick(); return f.admin('/admin/approve', { submissionId, reviewerId: REVIEWER, ...body }); };
    const reject = (ref: Json, note?: string) => { tick(); return f.admin('/admin/submissions/reject', { ...ref, note }); };
    const state = async (query: string) => (await f.admin(`/admin/submissions?${query}`)).value as Json;
    const history = async (author = AUTHOR) => (await f.admin(`/admin/submissions/history?author=${author}`)).value.submissions as Json[];
    const decisions = () => Object.fromEntries((f.db.prepare('SELECT id, decision FROM submissions').all() as Array<{ id: string; decision: string | null }>).map(row => [row.id, row.decision]));
    const app = async () => ((await f.admin(`/admin/lookup?author=${AUTHOR}`)).value.results as Json[])[0];
    return { ...f, tick, send, sendZip, pass, reject, state, history, decisions, currentApp: app };
}

describe('先建记录，再发审核消息', () => {
    it('没发到审核频道的不算次数、不给作者看；填回消息 ID 之后才算，按编号和消息都找得到', async () => {
        const f = records();
        f.serve(await zipOf());
        const { id } = (await f.submit('package', { notes: '修了闪退' })).value.submission as Json;
        expect(await f.state(`author=${AUTHOR}`)).toEqual({ submission: null, today: 0 });
        expect(await f.history()).toEqual([]);
        expect((await f.admin('/admin/submissions/posted', { submissionId: id, messageId: '42' })).value).toEqual({ superseded: [] });
        expect((await f.state(`author=${AUTHOR}`)).today).toBe(1);
        expect((await f.state('message=42')).submission).toMatchObject({ id, messageId: '42', kind: 'package', notes: '修了闪退', decision: null });
        expect((await f.history()).map(row => [row.id, row.status])).toEqual([[id, 'pending']]);
        // 没有的编号、不合规的编号
        expect((await f.admin('/admin/submissions/posted', { submissionId: 'a'.repeat(32), messageId: '43' })).value.code).toBe('submission_not_found');
        for (const submissionId of [undefined, 'x', 5]) expect((await f.admin('/admin/submissions/posted', { submissionId, messageId: '43' })).res.status).toBe(400);
    });

    it('丢了回音又交一次同样的内容：三种送审都认出原来那条；内容变了才是新的', async () => {
        const f = records();
        await f.approveZip(await zipOf());
        const next = await zipOf('console.log(2)', { version: '1.1.0' });
        const kinds: Array<[string, () => Json, () => Json]> = [
            ['package', () => { f.serve(next); return { notes: '更新' }; }, () => ({ notes: '换了说明' })],
            ['screenshots', () => ({ screenshotUrls: f.serveShots([pngShot(1), JPEG]) }), () => ({ screenshotUrls: f.serveShots([JPEG, pngShot(1)]) })],
            ['description', () => ({ description: '新简介' }), () => ({ description: '又一版简介' })],
        ];
        for (const [kind, same, changed] of kinds) {
            const first = (await f.submit(kind, same())).value.submission as Json;
            expect(first.repeat, kind).toBe(false);
            // 还没发出去就断了的，和已经发出去的，都认得
            expect((await f.submit(kind, same())).value.submission, kind).toMatchObject({ id: first.id, messageId: null, repeat: true });
            await f.admin('/admin/submissions/posted', { submissionId: first.id, messageId: '77' + kinds.findIndex(row => row[0] === kind) });
            expect((await f.submit(kind, same())).value.submission, kind).toMatchObject({ id: first.id, messageId: expect.any(String), repeat: true });
            expect(((await f.submit(kind, changed())).value.submission as Json).repeat, kind).toBe(false);
            // 审核人处理过之后再交同样的，是新的一次
            await f.reject({ submissionId: first.id }, '请改');
            expect(((await f.submit(kind, same())).value.submission as Json).id, kind).not.toBe(first.id);
        }
        // 别人交同样的内容不算同一条
        f.serve(next);
        expect((await f.submit('package', { authorId: OTHER, notes: '更新' })).value.submission).toMatchObject({ authorId: OTHER, repeat: false });
    });

    it('同一张凭单：处理过了也认；重试时换了更新内容的拒掉，原来那条不动', async () => {
        const f = records();
        const upload = async (zip: Bytes) => {
            const { uploadId } = (await f.admin('/admin/uploads/create', { authorId: AUTHOR, kind: 'package', screenshots: 0 })).value;
            f.objects.set(`uploads/${uploadId}/package`, zip);
            return uploadId;
        };
        const zip = await zipOf();
        const uploadId = await upload(zip);
        const submit = (body: Json) => f.submit('package', { attachmentUrl: undefined, ...body });
        const { id } = (await submit({ uploadId, notes: '修了闪退' })).value.submission as Json;
        const changed = await submit({ uploadId, notes: '加了别的' });
        expect([changed.res.status, changed.value.code]).toEqual([409, 'upload_changed']);
        expect(f.db.prepare('SELECT id, notes FROM submissions').all().map(row => ({ ...(row as Json) }))).toEqual([{ id, notes: '修了闪退' }]);

        // 离开送审页再回来，同一份内容换个压法又传了一遍（规范包的字节不同、指纹相同）：还是那条，审核人看的也还是第一次那组文件
        const repacked = await (await JSZip.loadAsync(zip)).generateAsync({ type: 'uint8array', compression: 'DEFLATE' }) as Bytes;
        expect(await packedOf(repacked)).not.toEqual(await packedOf(zip));
        const again = (await submit({ uploadId: await upload(repacked), notes: '修了闪退' })).value as Json;
        expect(again.submission).toMatchObject({ id, uploadId, repeat: true });
        expect(again.upload.view).toBe((await submit({ uploadId, notes: '修了闪退' }) as Json).value.upload.view);

        await f.reject({ submissionId: id }, '请去掉混淆');
        expect((await submit({ uploadId, notes: '修了闪退' })).value.submission).toMatchObject({ id, decision: 'rejected', repeat: true });
    });
});

describe('以作者更晚交的为准', () => {
    it('三种送审共用一条规则：新的顶掉同一种没审完的旧的，别的种类、别的 App、别人的、处理过的不动', async () => {
        const f = records();
        await f.approveZip(await zipOf());
        await f.approveZip(await zipOf('console.log(9)', { id: 'other.app' }));
        await f.approveZip(await zipOf('console.log(8)'), { authorId: OTHER });
        const later = (n: number) => zipOf(`console.log("v${n}")`, { version: `2.${n}.0` });
        const shots = (n: number) => ({ screenshotUrls: f.serveShots([pngShot(n)]) });
        const kept = [
            await f.send('description', { appId: 'other.app', description: '别的 App' }), await f.send('description', { authorId: OTHER, description: '别人的' }),
        ];
        const rejected = await f.send('description', { description: '退回过' });
        await f.reject({ submissionId: rejected.id }, '重写');
        const [p1, s1, d1] = [await f.sendZip(await later(1)), await f.send('screenshots', shots(1)), await f.send('description', { description: '第一稿' })];
        expect([p1, s1, d1].map(row => row.superseded)).toEqual([[], [], []]);
        const p2 = await f.sendZip(await later(2));
        expect(p2.superseded).toEqual([p1.messageId]);
        const s2 = await f.send('screenshots', shots(2));
        expect(s2.superseded).toEqual([s1.messageId]);
        const d2 = await f.send('description', { description: '第二稿' });
        expect(d2.superseded).toEqual([d1.messageId]);
        const decisions = f.decisions();
        expect([p1, s1, d1].map(row => decisions[row.id])).toEqual(['superseded', 'superseded', 'superseded']);
        expect([p2, s2, d2, ...kept].map(row => decisions[row.id])).toEqual([null, null, null, null, null]);
        expect(decisions[rejected.id]).toBe('rejected');
        // 旧的那条再点通过、退回都不行，新的先通过之后也一样
        await f.pass(d2.id);
        for (const old of [d1, s1]) {
            expect((await f.pass(old.id)).value.code).toBe('already_decided');
            expect((await f.reject({ submissionId: old.id })).value.code).toBe('already_decided');
        }
        expect((await f.currentApp()).description).toBe('一个小工具'); // 最新登记的是 other.app
        expect(((await f.admin('/admin/lookup?q=demo.app')).value.results as Json[]).find(row => row.authorDiscordId === AUTHOR)!.description).toBe('第二稿');
    });

    it('没发到审核频道的旧送审也被顶掉，它没有消息要改', async () => {
        const f = records();
        await f.approveZip(await zipOf());
        const lost = (await f.submit('description', { description: '没发出去' })).value.submission as Json;
        expect((await f.send('description', { description: '后来的' })).superseded).toEqual([]);
        expect(f.decisions()[lost.id]).toBe('superseded');
    });

    it('改简介、换图早于新版本：新版本先通过后，旧的不能再通过；没附图的新版本不影响换图', async () => {
        for (const withShots of [true, false]) {
            const f = records();
            await f.approveZip(await zipOf(), { screenshotUrls: f.serveShots([pngShot(1)]) });
            const desc = await f.send('description', { description: '旧稿' });
            const shots = await f.send('screenshots', { screenshotUrls: f.serveShots([pngShot(2)]) });
            const body = withShots ? { screenshotUrls: f.serveShots([pngShot(3)]) } : {};
            const next = await f.sendZip(await zipOf('console.log(2)', { version: '2.0.0', description: '第二版' }), body);
            expect(next.superseded).toEqual([]); // 新版本可能被退回，所以通过时才顶掉
            expect((await f.pass(next.id)).value.superseded).toEqual(withShots ? [desc.messageId, shots.messageId] : [desc.messageId]);
            expect((await f.pass(desc.id)).value.code).toBe('already_decided');
            const old = await f.pass(shots.id, { screenshotUrls: f.serveShots([pngShot(2)]) });
            expect(old.res.status).toBe(withShots ? 409 : 200);
            expect(await f.currentApp()).toMatchObject({ description: '第二版', screenshots: [await hashOf(pngShot(withShots ? 3 : 2))] });
        }
    });

    it('改简介、换图晚于新版本、但先通过：随后通过那个更早的新版本，不盖掉它们', async () => {
        const f = records();
        await f.approveZip(await zipOf(), { screenshotUrls: f.serveShots([pngShot(1)]) });
        const body = { screenshotUrls: f.serveShots([pngShot(3)]) };
        const next = await f.sendZip(await zipOf('console.log(2)', { version: '2.0.0', description: '第二版' }), body);
        await f.pass((await f.send('description', { description: '更晚写的' })).id);
        const shots = await f.send('screenshots', { screenshotUrls: f.serveShots([JPEG]) });
        await f.pass(shots.id, { screenshotUrls: f.serveShots([JPEG]) });
        expect((await f.pass(next.id)).res.status).toBe(200);
        expect(await f.currentApp()).toMatchObject({ version: '2.0.0', description: '更晚写的', screenshots: [await hashOf(JPEG)] });
        expect(f.objects.has(`screenshots/${await hashOf(pngShot(3))}`)).toBe(false); // 没用上的图不留
    });
});

describe('处理结果', () => {
    it('通过：生效和结果一起记下，附言给作者看；回音丢了再点一次不重做，照样拿到结果', async () => {
        const f = records();
        const first = await f.sendZip(await zipOf(), { notes: '第一版' });
        const passed = await f.pass(first.id, { note: '写得很好' });
        expect(passed.value).toMatchObject({ version: '1.0.0', listed: false, unlistedReason: 'off', repeat: false });
        const rows = await f.history();
        expect(rows).toMatchObject([{ id: first.id, status: 'approved', note: '写得很好', text: '第一版', versionStatus: 'reviewed' }]);
        const approvedAt = (await f.currentApp()).approvedAt;
        f.fetch.mockClear();
        const { clearedPostUrl: _cleared, ...again } = (await f.pass(first.id)).value;
        expect(again).toEqual({ ...passed.value, clearedPostUrl: undefined, repeat: true });
        expect(f.fetch).not.toHaveBeenCalled();
        expect((await f.currentApp()).approvedAt).toBe(approvedAt);
        expect(await f.history()).toEqual(rows);

        const desc = await f.send('description', { description: '新简介' });
        await f.pass(desc.id, { note: '好' });
        expect((await f.pass(desc.id)).value).toMatchObject({ repeat: true, description: '新简介', authorDiscordId: AUTHOR });
        expect((await f.pass(desc.id, { note: '字'.repeat(1000) })).res.status).toBe(200);
        expect((await f.pass(desc.id, { note: '字'.repeat(1001) })).res.status).toBe(400);
    });

    it('没生效就不记成已通过，还能再点', async () => {
        const f = records();
        const sent = await f.sendZip(await zipOf());
        const [[key, stored]] = [...f.objects];
        f.objects.set(key, new TextEncoder().encode('broken') as Bytes);
        expect((await f.pass(sent.id)).res.status).toBe(409);
        f.objects.set(key, stored);
        vi.spyOn(f.env.DB, 'batch').mockRejectedValueOnce(new Error('D1_ERROR'));
        expect((await f.pass(sent.id)).res.status).toBe(500);
        expect(f.decisions()[sent.id]).toBeNull();
        expect((await f.pass(sent.id)).res.status).toBe(200);
    });

    it('正在通过时被作者更晚交的顶掉、或者被另一处退回：整批不生效，刚存的文件清掉', async () => {
        for (const decision of ['superseded', 'rejected']) {
            const f = records();
            const zip = await zipOf();
            f.serve(zip);
            const sent = await f.send('package', { screenshotUrls: f.serveShots([pngShot(1)]) });
            const put = f.env.PACKAGES.put;
            vi.spyOn(f.env.PACKAGES, 'put').mockImplementationOnce(async (...args) => {
                f.db.exec(`UPDATE submissions SET decision = '${decision}' WHERE id = '${sent.id}'`);
                return put(...args);
            });
            expect((await f.pass(sent.id)).value.code).toBe('already_decided');
            expect(f.decisions()[sent.id]).toBe(decision);
            expect([(await f.list()).value.reviewed, f.hosted()]).toEqual([[], []]);
        }
    });

    it('数据库其实已经提交、只是没回话：按已通过回，不删刚过审的包', async () => {
        const f = records();
        const lost = () => {
            const batch = f.env.DB.batch;
            vi.spyOn(f.env.DB, 'batch').mockImplementationOnce(async items => { await batch(items); throw new Error('network'); });
        };
        const sent = await f.sendZip(await zipOf());
        lost();
        const { res, value } = await f.pass(sent.id);
        expect([res.status, value.repeat, value.version]).toEqual([200, true, '1.0.0']);
        expect((await f.call(`/packages/${value.fingerprint}.zip`)).status).toBe(200);
        const shots = await f.send('screenshots', { screenshotUrls: f.serveShots([JPEG]) });
        lost();
        expect((await f.pass(shots.id, { screenshotUrls: f.serveShots([JPEG]) })).value).toMatchObject({ repeat: true, screenshots: [await hashOf(JPEG)] });
        expect((await f.call(`/screenshots/${await hashOf(JPEG)}`)).status).toBe(200);
    });

    it('新版本还在通过时，更晚的改简介、换图先通过了：不盖掉它们', async () => {
        const f = records();
        await f.approveZip(await zipOf());
        const next = await f.sendZip(await zipOf('console.log(2)', { version: '2.0.0', description: '第二版' }), { screenshotUrls: f.serveShots([pngShot(3)]) });
        const [desc, shots] = [await f.send('description', { description: '更晚写的' }), await f.send('screenshots', { screenshotUrls: f.serveShots([JPEG]) })];
        const batch = f.env.DB.batch;
        vi.spyOn(f.env.DB, 'batch').mockImplementationOnce(async items => {
            await f.pass(desc.id);
            await f.pass(shots.id, { screenshotUrls: f.serveShots([JPEG]) });
            return batch(items);
        });
        expect((await f.pass(next.id)).res.status).toBe(200);
        expect(await f.currentApp()).toMatchObject({ version: '2.0.0', description: '更晚写的', screenshots: [await hashOf(JPEG)] });
        expect(f.objects.has(`screenshots/${await hashOf(pngShot(3))}`)).toBe(false);
    });

    it('发到频道那次没登记上的新版本先通过：还在等的旧版本跟着失效，不会反过来变成最新', async () => {
        const f = records();
        const old = await f.sendZip(await zipOf());
        f.serve(await zipOf('console.log(2)', { version: '2.0.0' }));
        f.tick();
        const { id } = (await f.submit('package')).value.submission as Json;
        expect((await f.pass(id)).value.superseded).toEqual([old.messageId]);
        expect((await f.pass(old.id)).value.code).toBe('already_decided');
        expect((await f.currentApp()).version).toBe('2.0.0');
    });

    it('退回带原因，只认第一次；历史只有本人的，新的在前，最多 20 条', async () => {
        const f = records();
        const first = await f.sendZip(await zipOf('console.log(1)'), { notes: '第一版' });
        const second = await f.sendZip(await zipOf('console.log(2)', { version: '1.1.0' }));
        await f.sendZip(await zipOf('console.log(3)'), { authorId: OTHER });
        expect((await f.reject({ submissionId: second.id }, '请去掉混淆过的代码')).value.submission).toMatchObject({ name: '小工具', version: '1.1.0' });
        expect((await f.reject({ submissionId: second.id }, '晚了一步')).value.code).toBe('already_decided');
        expect((await f.pass(second.id)).value.code).toBe('already_decided');
        expect((await f.history()).map(row => [row.id, row.status, row.note, row.text, row.versionStatus])).toEqual([
            [second.id, 'rejected', '请去掉混淆过的代码', null, null], [first.id, 'superseded', null, '第一版', null],
        ]);
        expect(await f.history(OTHER)).toHaveLength(1);
        expect((await f.admin('/admin/submissions/history')).res.status).toBe(400);
        for (let i = 0; i < 21; i++) { f.tick(); f.pending(); }
        expect(await f.history()).toHaveLength(20);
    });

    it('每一版的状态各看各的：只撤销旧版时，新版仍可安装', async () => {
        const f = records();
        const fingerprints: string[] = [];
        for (const version of ['1.0.0', '1.1.0']) {
            const zip = await zipOf(`console.log("${version}")`, { version });
            const sent = await f.sendZip(zip);
            fingerprints.push((await f.pass(sent.id)).value.fingerprint as string);
        }
        const statuses = async () => (await f.history()).map(row => [row.version, row.versionStatus]);
        await f.revoke(fingerprints[0]);
        expect(await statuses()).toEqual([['1.1.0', 'reviewed'], ['1.0.0', 'revoked']]);
        await f.revoke(fingerprints[1]);
        f.serve(await zipOf('console.log("1.0.0")', { version: '1.0.0' }));
        await f.approve();
        expect((await statuses()).slice(-2)).toEqual([['1.1.0', 'revoked'], ['1.0.0', 'reviewed']]);
    });

    it('次数按北京时间切日，只数发到审核频道的包；一直没发出去的一天后清掉、处理完 90 天后清掉，等着审的留着', async () => {
        const f = records();
        const at = (time: string) => vi.spyOn(Date, 'now').mockReturnValue(Date.parse(time));
        const row = (kind: string, sent = true) => { const id = f.pending({ kind }); if (!sent) f.db.exec(`UPDATE submissions SET message_id = NULL WHERE id = '${id}'`); return id; };
        at('2026-12-21T15:59:00Z'); // 北京时间 23:59
        const yesterday = row('package');
        at('2026-12-21T16:01:00Z');
        expect((await f.state(`author=${AUTHOR}`)).today).toBe(0);
        const [waiting, unsent] = [row('package'), row('package', false)];
        row('screenshots');
        expect((await f.state(`author=${AUTHOR}`)).today).toBe(1);
        await f.admin('/admin/submissions/reject', { submissionId: yesterday });
        const left = async (time: string) => { at(time); await pruneSubmissions(f.env); return [yesterday, waiting, unsent].map(id => id in f.decisions()); };
        expect(await left('2026-12-22T15:00:00Z')).toEqual([true, true, true]);
        expect(await left('2026-12-22T17:00:00Z')).toEqual([true, true, false]);
        expect(await left('2027-04-01T00:00:00Z')).toEqual([false, true, false]);
        // 等了很久才处理的，从处理那天起算
        await f.admin('/admin/submissions/reject', { submissionId: waiting });
        expect(await left('2027-06-29T00:00:00Z')).toEqual([false, true, false]);
        expect(await left('2027-07-01T00:00:00Z')).toEqual([false, false, false]);
        expect((await f.admin('/admin/submissions?message=1', undefined, 'wrong')).res.status).toBe(401);
    });
});

describe('旧库升级', () => {
    const upgrade = MIGRATIONS.indexOf('0011_submission_id.sql');
    /** 迁移之前的样子：审核频道里等着的三种、处理过的一条。 */
    const old = async () => {
        const f = records({ migrations: upgrade });
        const row = f.db.prepare(`INSERT INTO submissions (message_id, kind, author_discord_id, app_id, name, version, notes, decision, created_at) VALUES (?, ?, ?, 'demo.app', '小工具', '1.0.0', ?, ?, ?)`);
        row.run('901', 'package', AUTHOR, '旧的更新内容', null, 1);
        row.run('902', 'screenshots', AUTHOR, null, null, 2);
        row.run('903', 'description', AUTHOR, '旧消息里的简介', null, 3);
        row.run('904', 'package', AUTHOR, null, 'rejected', 4);
        // 以前改简介不互相顶掉：更晚交的已经通过，更早的还在等
        f.db.exec(`INSERT INTO submissions (message_id, kind, author_discord_id, app_id, decision, created_at) VALUES ('801', 'description', '${AUTHOR}', 'other.app', NULL, -2), ('802', 'description', '${AUTHOR}', 'other.app', 'approved', -1)`);
        // 更早的“只按消息认领”：没有作者和 App
        f.db.exec(`INSERT INTO submissions (message_id, decision, created_at) VALUES ('900', 'approved', 0)`);
        // 审着的几条都是它的
        f.db.exec(`INSERT INTO apps (fingerprint, app_id, name, version, author, description, code_sha256, zip_bytes, status, author_discord_id, reviewer_discord_id, approved_at, content_flags)
            VALUES ('${'a'.repeat(64)}', 'demo.app', '小工具', '0.9.0', '小明', '一个小工具', '${'b'.repeat(64)}', 1, 'reviewed', '${AUTHOR}', '${REVIEWER}', 1, '[]')`);
        return { ...f, row };
    };

    it('旧记录：已经发出去的截图、简介按消息 ID 通过、退回，作者看得到，也会被新的顶掉；没存下规范包的送审包不能通过', async () => {
        const f = await old();
        for (const name of MIGRATIONS.slice(upgrade)) migrate(f.db, name);
        expect((await f.history()).map(row => [row.id, row.status])).toEqual([['904', 'rejected'], ['903', 'pending'], ['902', 'pending'], ['901', 'pending'], ['802', 'approved'], ['801', 'superseded']]);
        expect((await f.admin('/admin/approve', { messageId: '900', reviewerId: REVIEWER })).value.code).toBe('already_decided');
        const refused = await f.admin('/admin/approve', { messageId: '901', reviewerId: REVIEWER, attachmentUrl: ATTACHMENT });
        expect([refused.res.status, refused.value.error]).toEqual([409, '无法确认存放的文件与审核时一致，请退回并联系作者重新送审']);
        expect([f.decisions()['901'], (await f.list()).value.reviewed]).toEqual([null, []]); // 名单还没重拼过
        expect((await f.admin('/admin/approve', { messageId: '903', reviewerId: REVIEWER })).value.description).toBe('旧消息里的简介');
        expect((await f.reject({ messageId: '904' })).value.code).toBe('already_decided');
        expect((await f.reject({ messageId: '905' })).value.code).toBe('submission_not_found');
        expect((await f.send('screenshots', { screenshotUrls: f.serveShots([JPEG]) })).superseded).toEqual(['902']);
        // 同一个包重新送审不算「已经在等审核」，旧的那条作废
        expect((await f.sendZip(await zipOf(), { notes: '旧的更新内容' })).superseded).toEqual(['901']);
    });

    it('旧系统里同一种的两条都在等：先通过新的，旧的跟着失效', async () => {
        const f = await old();
        f.row.run('905', 'description', AUTHOR, '更晚的简介', null, 5);
        for (const name of MIGRATIONS.slice(upgrade)) migrate(f.db, name);
        expect((await f.admin('/admin/approve', { messageId: '905', reviewerId: REVIEWER })).value.superseded).toEqual(['903']);
        expect((await f.admin('/admin/approve', { messageId: '903', reviewerId: REVIEWER })).value.code).toBe('already_decided');
        expect((await f.currentApp()).description).toBe('更晚的简介');
    });

    it('迁移之后旧 Worker 又写进来的记录，把补编号那句再跑一遍就能用', async () => {
        const f = await old();
        for (const name of MIGRATIONS.slice(upgrade)) migrate(f.db, name);
        f.row.run('906', 'description', AUTHOR, '窗口里交的', null, 6);
        f.db.exec('UPDATE submissions SET id = message_id WHERE id IS NULL');
        expect((await f.pass('906')).value.description).toBe('窗口里交的');
    });
});
