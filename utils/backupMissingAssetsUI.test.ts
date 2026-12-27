// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import Settings from '../apps/Settings';
import type { BackupRestorePlan } from './backupRestorePlan';
import { forgetBeautyAuthor, rememberBeautyAuthor } from './beautyAuthorBackup';
import { createOSStatusStore, OSStatusContext } from '../context/osStatus';
import { handleLocalBack } from './localBackHandlers';
import { FloatingSettingsContext } from './settingsNavigation';

const context = vi.hoisted(() => ({
    isDataLoaded: true, // 设置页要等数据读完才渲染
    apiConfig: { baseUrl: '', apiKey: '', model: '' }, theme: {}, realtimeConfig: {}, cloudBackupConfig: {}, characters: [], groups: [], userProfile: {},
    apiPresets: [], availableModels: [], sysOperation: { status: 'idle' }, addToast: vi.fn(), showError: vi.fn(), exportSystem: vi.fn(), importSystem: vi.fn(),
}));
const share = vi.hoisted(() => vi.fn());
vi.mock('../context/OSContext', () => ({ useOS: () => context }));
vi.mock('../components/os/Modal', () => ({ MODAL_PRIMARY_BUTTON_CLASS: '', MODAL_DANGER_BUTTON_CLASS: '', MODAL_SECONDARY_BUTTON_CLASS: '', default: () => null }));
vi.mock('../components/settings/VersionInfo', () => ({ default: () => null }));
vi.mock('../components/settings/StorageUsagePanel', () => ({ default: () => null }));
vi.mock('../components/settings/ActiveMsgGlobalSettingsModal', () => ({ default: () => null }));
vi.mock('../components/settings/PushVapidSettingsModal', () => ({ PushVapidSettingsModal: () => null }));
vi.mock('../components/settings/ApiCallLogModal', () => ({ default: () => null }));
const inventory = vi.hoisted(() => vi.fn(async () => ({ models: [], totalBytes: 0, availableCount: 0, missingCount: 0 })));
vi.mock('./avatarModelBackup', () => ({ getAvatarModelBackupInventory: inventory }));
vi.mock('./shareExport', () => ({ shareOrDownloadBlob: share }));
let host: HTMLDivElement, root: Root;

beforeEach(() => {
    vi.clearAllMocks();
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    vi.stubGlobal('URL', class extends URL {
        static createObjectURL = () => 'blob:backup';
        static revokeObjectURL = vi.fn();
    });
    share.mockResolvedValue('cancelled');
    host = document.createElement('div'); document.body.append(host); root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

const clickButton = async (label: string) => {
    const target = Array.from(host.querySelectorAll('button')).find(node => node.textContent?.trim() === label)!;
    expect(target).toBeTruthy();
    await act(async () => target.click());
};

it('只在展开本地备份时核对模型，切换页签后不让旧请求覆盖新清单', async () => {
    await act(async () => root.render(createElement(Settings)));
    expect(inventory).not.toHaveBeenCalled();
    let finish!: () => void;
    inventory.mockImplementationOnce(() => new Promise(resolve => {
        finish = () => resolve({ models: [], totalBytes: 0, availableCount: 0, missingCount: 1 });
    }));
    await clickButton('备份与恢复');
    expect(inventory).toHaveBeenCalledOnce();
    await clickButton('云端');
    expect(inventory).toHaveBeenCalledOnce();
    await clickButton('本地文件');
    await act(async () => root.render(createElement(Settings)));
    expect(inventory).toHaveBeenCalledTimes(2);
    await act(async () => finish());
    const card = host.querySelector('[data-testid="avatar-model-backup-section"]')!;
    expect(card.textContent).toContain('0 个 ·');
    expect(card.textContent).not.toContain('模型文件已丢失');
});

it('悬浮备份入口直接显示本地文件时也会读取模型清单', async () => {
    const value = { entry: 'backup' as const, open: vi.fn(), close: vi.fn() };
    await act(async () => root.render(createElement(FloatingSettingsContext.Provider, { value }, createElement(Settings))));
    expect(inventory).toHaveBeenCalledOnce();
    expect(host.querySelector('[data-testid="avatar-model-backup-section"]')?.textContent).toContain('0 个 ·');
});

it('keeps the missing-file warning visible after sharing is cancelled and clears it for the next healthy backup', async () => {
    const file = new Blob(['zip']);
    context.exportSystem.mockImplementation(async (_mode, options) => {
        options.onMissingAssets([{ id: 'img_missing', locations: ['用户「甲」 → 角色「小夏」 → 头像'] }]);
        return file;
    });
    await act(async () => root.render(createElement(Settings)));
    const section = Array.from(host.querySelectorAll('section')).find(node => node.querySelector('h2')?.textContent === '备份与恢复')!;
    await act(async () => section.querySelector('button')!.click());
    const button = Array.from(host.querySelectorAll('button')).find(node => node.textContent?.includes('整合导出 (文字+媒体)'))!;
    await act(async () => button.click());
    await clickButton('继续导出');
    expect(share).toHaveBeenCalledWith(expect.objectContaining({ blob: file }));
    expect(host.textContent).toContain('备份已生成，但有 1 份素材原文件缺失');
    const details = Array.from(host.querySelectorAll('details')).find(node => node.textContent?.includes('img_missing'))!;
    await act(async () => details.querySelector('summary')!.click());
    expect(details.open).toBe(true);
    expect(details.textContent).toContain('用户「甲」 → 角色「小夏」 → 头像');
    context.exportSystem.mockImplementation(async (_mode, options) => { options.onMissingAssets([]); return file; });
    await act(async () => button.click());
    await clickButton('继续导出');
    expect(host.textContent).not.toContain('img_missing');
});

it('offers independent migration explicitly while the original import button keeps normal restore behavior', async () => {
    context.importSystem.mockResolvedValue(undefined);
    await act(async () => root.render(createElement(Settings)));
    const section = Array.from(host.querySelectorAll('section')).find(node => node.querySelector('h2')?.textContent === '备份与恢复')!;
    await act(async () => section.querySelector('button')!.click());
    const independent = host.querySelector<HTMLInputElement>('input[aria-label="迁入独立用户备份"]')!;
    const picker = vi.spyOn(independent, 'click');
    await act(async () => Array.from(host.querySelectorAll('button')).find(node => node.textContent?.includes('从其他网址 / App 迁入独立用户'))!.click());
    expect(picker).toHaveBeenCalledOnce();
    const file = new File(['{}'], 'backup.json');
    Object.defineProperty(independent, 'files', { value: [file], configurable: true });
    await act(async () => independent.dispatchEvent(new Event('change', { bubbles: true })));
    expect(context.importSystem).toHaveBeenLastCalledWith(file, expect.objectContaining({ asNewUsers: true }));
    const normal = independent.previousElementSibling?.previousElementSibling as HTMLInputElement;
    expect(normal.type).toBe('file');
    Object.defineProperty(normal, 'files', { value: [file], configurable: true });
    await act(async () => normal.dispatchEvent(new Event('change', { bubbles: true })));
    expect(context.importSystem).toHaveBeenLastCalledWith(file, expect.objectContaining({ asNewUsers: false }));
});

it('lists exactly which users a backup touches before restoring it', async () => {
    await act(async () => root.render(createElement(Settings)));
    const section = Array.from(host.querySelectorAll('section')).find(node => node.querySelector('h2')?.textContent === '备份与恢复')!;
    await act(async () => section.querySelector('button')!.click());
    const normal = host.querySelector('input[aria-label="迁入独立用户备份"]')!.previousElementSibling?.previousElementSibling as HTMLInputElement;
    const ask = async (plan: BackupRestorePlan, answer: string) => {
        let confirmed: unknown;
        context.importSystem.mockImplementation(async (_file, options) => { confirmed = await options.confirmRestore(plan); });
        Object.defineProperty(normal, 'files', { value: [new File(['zip'], 'users.zip')], configurable: true });
        await act(async () => normal.dispatchEvent(new Event('change', { bubbles: true })));
        const text = host.querySelector('[role="dialog"],[role="alertdialog"]')?.textContent ?? host.textContent!;
        await clickButton(answer);
        return { text, confirmed };
    };
    const covering = await ask({ kind: 'spaces', mode: 'full', overwrite: [{ name: '甲', backupName: '旧名' }], create: ['乙'], sharedSettings: true }, '确认覆盖');
    expect(covering.confirmed).toBe(true);
    expect(covering.text).toContain('将覆盖的用户：甲（备份中的名字：旧名）');
    expect(covering.text).toContain('恢复后使用备份中的名字');
    expect(covering.text).toContain('将新建的用户：乙');
    expect(covering.text).toContain('各用户共用的设置会替换');
    expect(covering.text).not.toMatch(/当前用户|仅含文字/);

    // 恢复后会清掉的角色、可能不是同一位用户，名单长时只列前几个加总数。
    const many = Array.from({ length: 30 }, (_, index) => `角色${index + 1}`);
    const cleared = await ask({ kind: 'spaces', mode: 'full', overwrite: [{ name: '甲', removed: many, unrelated: true }], create: [], sharedSettings: true, clearsSettings: true }, '取消');
    expect(cleared.text).toContain('「甲」恢复后将清除的本机角色：角色1、角色2、角色3、角色4、角色5、角色6、角色7、角色8 等 30 个');
    expect(cleared.text).not.toContain('角色9');
    expect(cleared.text).toContain('此备份可能不属于同一位用户');
    expect(cleared.text).toContain('备份中没有的会清除');
    expect((await ask({ kind: 'current', mode: 'full', removed: ['小夏'] }, '取消')).text).toContain('恢复后将清除的本机角色：小夏');
    expect((await ask({ kind: 'media', fill: ['甲'], skip: [], patched: true, missing: ['小夏', '小秋'] }, '取消')).text).toContain('不在本机、图片将跳过的角色：小夏、小秋');
    expect((await ask({ kind: 'current', mode: 'media_only', patched: true, missing: ['', ''] }, '取消')).text).toContain('不在本机、图片将跳过的角色：2 个');

    // 连着主动消息后端时说明云端会一并清理，也说明会影响共用后端的其他设备。
    for (const kind of [{ kind: 'spaces', mode: 'full', overwrite: [{ name: '甲' }], create: [], sharedSettings: false }, { kind: 'current', mode: 'full' }] as BackupRestorePlan[]) {
        const { text } = await ask({ ...kind, clearsCloud: true } as BackupRestorePlan, '取消');
        expect(text).toContain('其主动消息的云端任务与数据会一并清除');
        expect(text).toContain('仅存在于其他设备的角色也会受影响');
        expect((await ask(kind, '取消')).text).not.toContain('云端任务');
    }

    const creating = await ask({ kind: 'spaces', mode: 'text_only', overwrite: [], create: ['乙', '丙'], sharedSettings: false, leaves: { current: '甲', next: '乙' } }, '取消');
    expect(creating.confirmed).toBe(false);
    expect(creating.text).not.toMatch(/将覆盖的用户|仅含文字/);
    expect(creating.text).toContain('备份不包含当前用户「甲」，当前用户的数据不受影响。恢复完成后将切换到「乙」');

    // 文字备份覆盖已有用户时，说明现有图片保留、多出来的记录会清除。
    const noImages = '此备份仅含文字，本机现有的图片、音频与字体不受影响，表情、贴纸、装扮等图片素材与相册照片同样保留；备份中没有的角色、聊天等文字记录会连同其中的图片一并清除。仍缺少的图片可再导入同一时间导出的媒体备份补回';
    expect((await ask({ kind: 'spaces', mode: 'text_only', overwrite: [{ name: '甲' }], create: [], sharedSettings: false }, '确认覆盖')).text).toContain(noImages);
    expect((await ask({ kind: 'current', mode: 'text_only' }, '确认覆盖')).text).toContain(noImages);
    expect((await ask({ kind: 'current', mode: 'full' }, '确认覆盖')).text).not.toContain(noImages);

    const media = await ask({ kind: 'media', fill: ['甲'], skip: ['丁'], patched: true }, '确认导入');
    expect(media.text).toContain('将补充图片的用户：甲');
    expect(media.text).toContain('不在本机、将跳过的用户：丁');
    expect(media.text).toContain('不覆盖现有图片和文字，不新建用户');
    expect((await ask({ kind: 'current', mode: 'media_only', patched: true }, '确认导入')).text).toContain('仅补充空缺的图片与素材');
    expect((await ask({ kind: 'current', mode: 'media_only', patched: false }, '确认导入')).text).toContain('替换为备份中的内容');
});

it('「连接备份中的后端」：两种做法各自生效，取消和返回键停下整个恢复', async () => {
    let options: any;
    context.importSystem.mockImplementation(async (_file, given) => { options = given; });
    await act(async () => root.render(createElement(Settings)));
    const section = Array.from(host.querySelectorAll('section')).find(node => node.querySelector('h2')?.textContent === '备份与恢复')!;
    await act(async () => section.querySelector('button')!.click());
    const normal = host.querySelector('input[aria-label="迁入独立用户备份"]')!.previousElementSibling?.previousElementSibling as HTMLInputElement;
    Object.defineProperty(normal, 'files', { value: [new File(['zip'], 'users.zip')], configurable: true });
    await act(async () => normal.dispatchEvent(new Event('change', { bubbles: true })));
    let replacesWorker = false;
    const ask = async (answer: () => void) => {
        let result: Promise<unknown>;
        await act(async () => { result = options.confirmBackendRestore(['https://worker.test', 'wss://qq.test'], replacesWorker); result.catch(() => undefined); });
        const text = host.querySelector('[role="dialog"]')!.textContent!;
        await act(async () => answer());
        expect(host.querySelector('[role="dialog"]')).toBeNull();
        return { text, result: result! };
    };
    const REPLACED = '本机现有主动消息后端的连接信息与主密钥将被替换';
    const press = (label: string) => () => { Array.from(host.querySelectorAll('[role="dialog"] button')).find(node => node.textContent === label)!.dispatchEvent(new MouseEvent('click', { bubbles: true })); };
    const connect = await ask(press('连接后端'));
    expect(connect.text).toContain('https://worker.test');
    expect(connect.text).toContain('wss://qq.test');
    expect(await connect.result).toBe(true);
    expect(connect.text).not.toContain(REPLACED);
    replacesWorker = true;
    expect((await ask(press('连接后端'))).text).toContain(REPLACED);
    expect(await (await ask(press('仅导入数据'))).result).toBe(false);
    for (const leave of [press('取消'), () => { handleLocalBack(); }, () => { window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })); }]) {
        await expect((await ask(leave)).result).rejects.toMatchObject({ name: 'BackupImportCancelledError' });
    }
});

it('美化作者身份：导出前说明文件里有没有，恢复时两边不同由用户选择', async () => {
    const mine = 'A-BBBBBBBBBBBBBBBB', theirs = 'A-AAAAAAAAAAAAAAAA';
    context.exportSystem.mockResolvedValue(new Blob(['zip']));
    await act(async () => root.render(createElement(Settings)));
    const section = Array.from(host.querySelectorAll('section')).find(node => node.querySelector('h2')?.textContent === '备份与恢复')!;
    await act(async () => section.querySelector('button')!.click());
    const ask = async (label: string) => {
        await act(async () => Array.from(host.querySelectorAll('button')).find(node => node.textContent?.includes(label))!.click());
        const text = host.querySelector('[role="dialog"]')!.textContent!;
        await act(async () => { Array.from(host.querySelectorAll<HTMLButtonElement>('[role="dialog"] button')).find(node => node.textContent === '取消')!.click(); });
        return text;
    };
    expect(await ask('整合导出 (文字+媒体)')).not.toContain('美化作者身份');
    rememberBeautyAuthor(mine, 'secret-password-1');
    expect(await ask('整合导出 (文字+媒体)')).toContain('文件包含美化作者身份（作者码与密码）。');
    expect(await ask('纯文字备份')).toContain('文件包含美化作者身份');
    expect(await ask('媒体与美化素材')).not.toContain('美化作者身份');
    await act(async () => Array.from(host.querySelectorAll<HTMLElement>('[role="switch"]')).find(node => node.getAttribute('aria-label')?.includes('API 密钥') || node.parentElement?.textContent?.includes('导出文件包含 API 密钥'))!.click());
    expect(await ask('整合导出 (文字+媒体)')).toContain('文件不包含美化作者身份（作者码与密码），请另行保存。');
    forgetBeautyAuthor();

    let options: any;
    context.importSystem.mockImplementation(async (_file, given) => { options = given; });
    const normal = host.querySelector('input[aria-label="迁入独立用户备份"]')!.previousElementSibling?.previousElementSibling as HTMLInputElement;
    Object.defineProperty(normal, 'files', { value: [new File(['zip'], 'users.zip')], configurable: true });
    await act(async () => normal.dispatchEvent(new Event('change', { bubbles: true })));
    const choose = async (backup: string, label: string) => {
        let result!: Promise<unknown>;
        await act(async () => { result = options.confirmBeautyAuthorRestore({ local: mine, backup }); result.catch(() => undefined); });
        const text = host.querySelector('[role="dialog"]')!.textContent!;
        await act(async () => { Array.from(host.querySelectorAll<HTMLButtonElement>('[role="dialog"] button')).find(node => node.textContent === label)!.click(); });
        return { text, result };
    };
    const kept = await choose(theirs, '保留本机的');
    expect(kept.text).toContain(mine);
    expect(kept.text).toContain(theirs);
    expect(kept.text).toContain('未另行保存则无法找回');
    expect(await kept.result).toBe(false);
    const replaced = await choose(mine, '使用备份中的');
    expect(replaced.text).toContain('作者码相同，密码不同');
    expect(await replaced.result).toBe(true);
    await expect((await choose(theirs, '取消')).result).rejects.toMatchObject({ name: 'BackupImportCancelledError' });
});

it('离开设置页后，等待确认的恢复按取消处理，不会一直挂着', async () => {
    const asked: Promise<unknown>[] = [];
    let options: any;
    context.importSystem.mockImplementation(async (_file, given) => { options = given; });
    await act(async () => root.render(createElement(Settings)));
    const section = Array.from(host.querySelectorAll('section')).find(node => node.querySelector('h2')?.textContent === '备份与恢复')!;
    await act(async () => section.querySelector('button')!.click());
    const normal = host.querySelector('input[aria-label="迁入独立用户备份"]')!.previousElementSibling?.previousElementSibling as HTMLInputElement;
    Object.defineProperty(normal, 'files', { value: [new File(['zip'], 'users.zip')], configurable: true });
    await act(async () => normal.dispatchEvent(new Event('change', { bubbles: true })));
    await act(async () => { asked.push(options.confirmRestore({ kind: 'current' })); });
    await act(async () => root.render(null));
    expect(await asked[0]).toBe(false);
    expect(await options.confirmRestore({ kind: 'current' })).toBe(false);
    // 「仅导入数据」会继续恢复；离开页面不能当成这个回答。
    await expect(options.confirmBackendRestore(['https://worker.test'])).rejects.toMatchObject({ name: 'BackupImportCancelledError' });
});

it('任务进行中不响应返回，结束后恢复', async () => {
    const status = createOSStatusStore();
    await act(async () => root.render(createElement(OSStatusContext.Provider, { value: status }, createElement(Settings))));
    expect(handleLocalBack()).toBe(false);
    await act(async () => status.setSysOperation({ status: 'processing', message: '', progress: 0 }));
    expect(handleLocalBack()).toBe(true);
    await act(async () => status.setSysOperation({ status: 'idle', message: '', progress: 0 }));
    expect(handleLocalBack()).toBe(false);
});

it('leaves logging a failed restore to importSystem, so one failure is one entry', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    context.importSystem.mockRejectedValue(new Error('媒体备份中的用户不在本机，请先导入对应的文字备份'));
    await act(async () => root.render(createElement(Settings)));
    const section = Array.from(host.querySelectorAll('section')).find(node => node.querySelector('h2')?.textContent === '备份与恢复')!;
    await act(async () => section.querySelector('button')!.click());
    const normal = host.querySelector('input[aria-label="迁入独立用户备份"]')!.previousElementSibling?.previousElementSibling as HTMLInputElement;
    Object.defineProperty(normal, 'files', { value: [new File(['zip'], 'users.zip')], configurable: true });
    await act(async () => normal.dispatchEvent(new Event('change', { bubbles: true })));
    expect(context.showError).toHaveBeenCalledWith('导入失败', expect.stringContaining('媒体备份中的用户不在本机'), undefined, expect.stringContaining('媒体备份中的用户不在本机'));
    expect(error).not.toHaveBeenCalled();
});
