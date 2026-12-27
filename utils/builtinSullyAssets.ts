/**
 * 内置角色 Sully 的出厂图片（见面立绘、Q 版形象、头像、小屋墙纸与家具、专属表情）随应用发布，
 * 放在 public/sully/ 下，设计见 docs/static-resource-cache.md「内置角色的图片」。
 *
 * 角色记录、表情记录和备份里存的一直是素材仓库的外部地址，这里只在取图那一刻换成包内文件：
 * 站内路径会随部署子路径和安装包变化，写进用户数据后换个环境恢复就会失效。
 */
const REMOTE_BASE = 'https://cdn.jsdelivr.net/gh/qegj567-cloud/SullyOS-assets@main/bgm/SULLY/';

const BUNDLED = new Set([
    '01', '02', '03', '04', '05', // 见面立绘
    'VNormal', 'Vha', 'Vsad', 'VAn', 'Vshy', 'VBl', // 见面立绘 · Valentine
    'S2', 'b', 'BED', 'DNZ', 'LJT', 'DDB', 'SG', // Q 版形象、小屋墙纸和家具
    'night', 'w', 'see', 'fight', 'an', 'sDN', 'sorry', 'wait', // 专属表情
]);

/** 出厂图片的外部地址 → 当前部署下的站内路径（以 / 开头）；其他值返回 undefined。 */
export function resolveBuiltinSullyAssetUrl(value: string | undefined | null): string | undefined {
    if (!value?.startsWith(REMOTE_BASE)) return undefined;
    const name = value.slice(REMOTE_BASE.length).replace(/\.png$/, '');
    const file = name === 'head' ? 'sully/head.png' : BUNDLED.has(name) ? `sully/character/${name}.webp` : undefined;
    if (!file) return undefined;
    const page = typeof window !== 'undefined' ? window.location.href : 'http://localhost/';
    // 返回路径而不是完整地址：安装包的协议是 capacitor://，各处按 http 或 / 开头认图片。
    return new URL(file, new URL(import.meta.env?.BASE_URL || '/', page)).pathname;
}
