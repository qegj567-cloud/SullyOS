import { readFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { resetLayoutsForLegacyOrder, resolveLauncherLayout, type LauncherLayoutThemeFields } from './launcherLayout';
import { LEGACY_SQUARE_IMAGE_ID, needsSquareImageMigration, squareImageMigrationPatch, type SquareImageMigrationFields } from './launcherSquareImageMigration';
import type { LauncherLayout, OSTheme } from '../types';
import { BUILTIN_APPEARANCE_PRESETS, readBuiltinAppearance } from './builtinAppearance';
import { mergeAppliedTheme } from './beautyShareContents';

const apps = (n: number) => Array.from({ length: n }, (_, i) => `app${i}`);
const gridAppIds = apps(12);
const zero = () => 0;
const PHOTO = 'widget:photo#aaaaa';
const TOKEN = 'blobref:b_square';

/** 布局压成一行「id@页,列,行[,宽x高]」。 */
const flat = (layout: LauncherLayout) => layout.items.map(item => `${item.id}@${item.page},${item.col},${item.row}${item.w ? `,${item.w}x${item.h}` : ''}`).join(' ');
const migrate = <T extends SquareImageMigrationFields>(theme: T): T => ({ ...theme, ...squareImageMigrationPatch(theme, gridAppIds, zero) });

// 方图还是默认实例时，没整理过的用户看到的两个方向（同 launcherLayout.test.ts 改动前钉住的坐标）
const OLD_PORTRAIT = 'widget:clock@0,0,0,4x2 widget:character@0,0,2,4x1 app0@0,0,3 app1@0,1,3 app2@0,2,3 app3@0,3,3 app4@0,0,4 app5@0,1,4 app6@0,2,4 app7@0,3,4 '
    + 'widget:schedule@1,0,0,4x2 widget:music@1,0,2,2x2 app8@1,2,2 app9@1,3,2 app10@1,2,3 app11@1,3,3 widget:image@1,2,4,2x2 widget:calendar@2,0,0,4x6';
const OLD_LANDSCAPE = 'widget:clock@0,0,0,4x2 widget:character@0,4,0,4x1 app0@0,4,1 app1@0,5,1 app2@0,6,1 app3@0,7,1 app4@0,0,2 app5@0,1,2 app6@0,2,2 app7@0,3,2 '
    + 'widget:schedule@0,4,2,4x2 widget:music@1,0,0,2x2 app8@0,0,3 app9@0,1,3 app10@0,2,3 app11@0,3,3 widget:image@1,2,0,2x2 widget:calendar@1,4,0,4x4';
const sorted = (text: string) => text.split(' ').sort().join(' ');

describe('方图迁移成照片组件', () => {
    it('有图、没整理过桌面：先落盘竖屏布局，照片原位顶替方图，横屏跟着竖屏推', () => {
        const theme: SquareImageMigrationFields = { launcherWidgets: { dsq: TOKEN, tl: 'blobref:b_tl' } };
        const patch = squareImageMigrationPatch(theme, gridAppIds, zero)!;
        expect(patch.launcherWidgetInstances).toEqual({ [PHOTO]: { config: { image: TOKEN } } });
        expect(patch.launcherWidgets).toEqual({ tl: 'blobref:b_tl' });
        expect(patch.launcherImageVisible).toBe(false);
        // 只落盘竖屏；横屏没存过，照旧从竖屏推
        expect(Object.keys(patch.launcherLayouts!)).toEqual(['portrait']);
        expect(JSON.stringify(patch.launcherLayouts)).not.toContain('"w"');

        const migrated = { ...theme, ...patch } as LauncherLayoutThemeFields;
        const portrait = flat(resolveLauncherLayout(migrated, 'portrait', gridAppIds).layout);
        expect(portrait).toContain(`${PHOTO}@1,2,4,2x2`);
        expect(portrait).not.toMatch(/widget:image@/);
    });

    it('有图、没整理过、没有装饰图：两个方向的坐标和迁移前逐格一致，只是方图换成照片', () => {
        const migrated = migrate<LauncherLayoutThemeFields>({ launcherWidgets: { dsq: TOKEN } });
        expect(sorted(flat(resolveLauncherLayout(migrated, 'portrait', gridAppIds).layout)))
            .toBe(sorted(OLD_PORTRAIT.replace(LEGACY_SQUARE_IMAGE_ID, PHOTO)));
        expect(sorted(flat(resolveLauncherLayout(migrated, 'landscape', gridAppIds).layout)))
            .toBe(sorted(OLD_LANDSCAPE.replace(LEGACY_SQUARE_IMAGE_ID, PHOTO)));
    });

    it('有图、两个方向都存过：原位换 id，其余条目原样', () => {
        const theme: SquareImageMigrationFields = {
            launcherWidgets: { dsq: TOKEN },
            launcherLayouts: {
                portrait: { items: [{ id: 'app0', page: 0, col: 0, row: 0 }, { id: LEGACY_SQUARE_IMAGE_ID, page: 2, col: 2, row: 3 }] },
                landscape: { items: [{ id: LEGACY_SQUARE_IMAGE_ID, page: 0, col: 6, row: 2 }, { id: 'widget:gone#x', page: 0, col: 0, row: 0 }] },
            },
        };
        const patch = squareImageMigrationPatch(theme, gridAppIds, zero)!;
        expect(patch.launcherLayouts).toEqual({
            portrait: { items: [{ id: 'app0', page: 0, col: 0, row: 0 }, { id: PHOTO, page: 2, col: 2, row: 3 }] },
            landscape: { items: [{ id: PHOTO, page: 0, col: 6, row: 2 }, { id: 'widget:gone#x', page: 0, col: 0, row: 0 }] },
        });
        const migrated = { ...theme, ...patch } as LauncherLayoutThemeFields;
        expect(resolveLauncherLayout(migrated, 'landscape', gridAppIds).layout.items.find(item => item.id === PHOTO))
            .toEqual({ id: PHOTO, page: 0, col: 6, row: 2, w: 2, h: 2 });
    });

    it('没图：方图直接拿掉，不留占位，也不新建照片', () => {
        const stored = { items: [{ id: LEGACY_SQUARE_IMAGE_ID, page: 1, col: 2, row: 4 }, { id: 'app0', page: 0, col: 0, row: 0 }] };
        const patch = squareImageMigrationPatch({ launcherLayouts: { portrait: stored } }, gridAppIds, zero)!;
        expect(patch).toEqual({ launcherImageVisible: false, launcherLayouts: { portrait: { items: [{ id: 'app0', page: 0, col: 0, row: 0 }] } } });

        // 没整理过的新用户：只把开关写成 false，不落盘布局；推出来的布局里方图那一格不占位
        const fresh = squareImageMigrationPatch({}, gridAppIds, zero);
        expect(fresh).toEqual({ launcherImageVisible: false });
        const portrait = flat(resolveLauncherLayout({ ...fresh }, 'portrait', gridAppIds).layout);
        expect(portrait).not.toContain('widget:image');
        expect(portrait).not.toContain('widget:photo');
    });

    it('dsq 里留着空串（localStorage 剥掉 data: 后的样子）按没图处理，并清掉这个键', () => {
        expect(squareImageMigrationPatch({ launcherWidgets: { dsq: '', wide: 'w' } }, gridAppIds, zero))
            .toEqual({ launcherImageVisible: false, launcherWidgets: { wide: 'w' } });
    });

    it('方图被用户关掉过：不再变成照片放回桌面，只清掉槽位', () => {
        const patch = squareImageMigrationPatch({ launcherImageVisible: false, launcherWidgets: { dsq: TOKEN } }, gridAppIds, zero)!;
        expect(patch.launcherWidgetInstances).toBeUndefined();
        expect(patch.launcherWidgets).toEqual({});
    });

    it('重复跑是无操作', () => {
        for (const theme of [
            { launcherWidgets: { dsq: TOKEN } },
            {},
            { launcherLayouts: { portrait: { items: [{ id: LEGACY_SQUARE_IMAGE_ID, page: 0, col: 0, row: 0 }] } } },
        ] as SquareImageMigrationFields[]) {
            const once = migrate(theme);
            expect(needsSquareImageMigration(once)).toBe(false);
            expect(squareImageMigrationPatch(once, gridAppIds, zero)).toBeNull();
        }
    });

    it('同一张图已经有照片实例：不加第二个', () => {
        const once = migrate<SquareImageMigrationFields>({ launcherWidgets: { dsq: TOKEN } });
        const again = { ...once, launcherWidgets: { dsq: TOKEN }, launcherImageVisible: true };
        const patch = squareImageMigrationPatch(again, gridAppIds, zero)!;
        expect(patch.launcherWidgetInstances).toBeUndefined();
        expect(patch.launcherWidgets).toEqual({});
    });

    it('新实例 id 避开实例表和存储布局里已有的 id', () => {
        const theme: SquareImageMigrationFields = {
            launcherWidgets: { dsq: TOKEN },
            launcherWidgetInstances: { [PHOTO]: { config: { image: 'blobref:other' } } },
            launcherLayouts: { portrait: { items: [{ id: 'widget:photo#aaaaaa', page: 0, col: 0, row: 0 }] } },
        };
        const ids = Object.keys(squareImageMigrationPatch(theme, gridAppIds, zero)!.launcherWidgetInstances!);
        expect(ids).toHaveLength(2);
        expect(new Set(ids).size).toBe(2);
        expect(ids).not.toContain('widget:photo#aaaaaa');
    });

    it('恢复旧备份之后再迁移：备份里的图标顺序生效，方图那一格换成照片', () => {
        const migrated = migrate<LauncherLayoutThemeFields & SquareImageMigrationFields>({ launcherWidgets: { dsq: TOKEN } });
        expect(needsSquareImageMigration(migrated)).toBe(false);
        // 旧备份：没有坐标布局和组件实例，有图标顺序、开着的方图和另一张 dsq 图。恢复走 updateTheme(data.theme)
        const backup: Partial<OSTheme> = { launcherAppOrder: ['app11', 'app10'], launcherImageVisible: true, launcherWidgets: { dsq: 'blobref:b_backup' } };
        const restored = { ...migrated, ...resetLayoutsForLegacyOrder(backup) } as LauncherLayoutThemeFields & SquareImageMigrationFields;
        expect(needsSquareImageMigration(restored)).toBe(true);
        const patch = squareImageMigrationPatch(restored, gridAppIds, () => 0.5)!;
        const newId = Object.keys(patch.launcherWidgetInstances!).find(id => id !== PHOTO)!;
        expect(patch.launcherWidgetInstances![newId]).toEqual({ config: { image: 'blobref:b_backup' } });
        const final = { ...restored, ...patch } as LauncherLayoutThemeFields;
        const portrait = resolveLauncherLayout(final, 'portrait', gridAppIds).layout;
        expect(portrait.items.find(item => item.id === newId)).toMatchObject({ page: 1, col: 2, row: 4 });
        // 备份里的图标顺序生效：app11、app10 排在最前
        expect(portrait.items.filter(item => !item.id.startsWith('widget:')).slice(0, 2).map(item => item.id)).toEqual(['app11', 'app10']);
        expect(needsSquareImageMigration(final as SquareImageMigrationFields)).toBe(false);
    });
});

describe('触发点', () => {
    it('OSContext 在主题变化时跑迁移，竖屏落盘用的桌面 App 和桌面上看到的一致', () => {
        const source = readFileSync(path.resolve(__dirname, '../context/OSContext.tsx'), 'utf8');
        const effect = source.slice(source.indexOf('const squareImageMigratingRef'), source.indexOf('const updateApiConfig'));
        expect(effect).toContain('needsSquareImageMigration(theme)');
        // 启动读主题或 assets 出错时 isDataLoaded 也会变 true，这时不能自动写主题
        expect(effect).toContain('!themeLoadedRef.current');
        expect(source).toContain('themeLoadedRef.current = startupAssetsRead;');
        expect(effect).toContain('squareImageMigrationPatch(theme, gridAppIds)');
        // 开发用 App 跟桌面一样只在开发模式下算、底栏按存储算：两边差一个 App，没整理过的横屏会整页挪位
        expect(effect).toContain('!DEV_ONLY_APP_IDS.has(app.id) || isDevDebugAvailable()');
        expect(effect).toContain('resolveDockApps(theme.launcherDockOrder, DOCK_APPS, allAppIds)');
        expect(effect).toContain('[isDataLoaded, theme.launcherWidgets, theme.launcherImageVisible, theme.launcherLayouts]');
    });
});

describe('套用内置 SULLY 外观（真实的应用路径）', () => {
    // readBuiltinAppearance 读素材要 fetch 和 FileReader；落库时 data: 转令牌，同内容的图同一个令牌（migrateDataUrlToRef）
    beforeEach(() => {
        vi.stubGlobal('fetch', async () => new Response(new Blob(['sully'], { type: 'image/webp' })));
        vi.stubGlobal('FileReader', class {
            result: string | null = null;
            onload: (() => void) | null = null;
            onerror: (() => void) | null = null;
            readAsDataURL(blob: Blob) {
                void blob.text().then(text => { this.result = `data:${blob.type};base64,${btoa(text)}`; this.onload?.(); });
            }
        });
    });
    afterEach(() => vi.unstubAllGlobals());

    const SULLY = BUILTIN_APPEARANCE_PRESETS[0].id;
    /** OSContext.applyAppearancePreset 对主题做的事：内置预设叠在本机主题上、按勾选合并、小组件图落库成令牌；之后主题变化触发迁移。 */
    const applySully = async (local: SquareImageMigrationFields) => {
        const source = await readBuiltinAppearance(SULLY, local as OSTheme);
        const theme = mergeAppliedTheme(source.theme, local);
        theme.launcherWidgets = Object.fromEntries(Object.entries(theme.launcherWidgets || {})
            .map(([slot, value]) => [slot, String(value).startsWith('data:') ? TOKEN : value]));
        return migrate<SquareImageMigrationFields>(theme);
    };
    const photoIds = (theme: SquareImageMigrationFields) =>
        Object.keys(theme.launcherWidgetInstances || {}).filter(id => id.startsWith('widget:photo#'));

    it('新数据启动迁移后套用：桌面上多一个照片，图是 SULLY 那张；再套用一次不加第二个', async () => {
        const started = migrate<SquareImageMigrationFields>({});
        const once = await applySully(started);
        expect(photoIds(once)).toEqual([PHOTO]);
        expect(once.launcherWidgetInstances![PHOTO]).toEqual({ config: { image: TOKEN } });
        expect(once.launcherWidgets).toEqual({});
        expect(flat(resolveLauncherLayout(once as LauncherLayoutThemeFields, 'portrait', gridAppIds).layout)).toContain(`${PHOTO}@1,2,4,2x2`);

        const twice = await applySully(once);
        expect(photoIds(twice)).toEqual([PHOTO]);
        expect(needsSquareImageMigration(twice)).toBe(false);
    });
});
