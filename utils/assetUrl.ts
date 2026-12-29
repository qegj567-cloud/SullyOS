/**
 * GitHub 素材仓库（qegj567-cloud/SullyOS-assets）的统一出口 + 多 CDN 镜像兜底。
 *
 * 背景：BGM 等素材托管在上面这个 GitHub 仓库，之前散落着
 * jsDelivr / raw.githubusercontent 的写死链接。单一 host 抽风时——jsDelivr 在大陆常被墙、
 * raw.githubusercontent 根本没 CDN 全球都慢——用户就「看不到图」。
 *
 * 这里把「仓库内相对路径」映射成一串跨【独立网络】的等价镜像；主源拉不到就自动换下一个。
 * 同一个文件在各 CDN 边缘字节完全一致，随便切、切了就好。
 *
 * 界面图片随应用发布（见 docs/static-resource-cache.md「其他随应用发布的图片」），这里只剩 SAR 立绘的后备。
 *
 * 两种消费方式，各用对应工具：
 *   · <img>          → components/os/CdnImg.tsx（onError 自动切镜像）
 *   · new Audio()    → attachAudioMirrorFallback(audio, path)（error 事件切镜像）
 * 不需要运行时兜底的一次性场景（canvas 合成等）直接取 assetMirrors(path)[0]。
 *
 * 注：sharkpan 等第三方图床没有等价镜像，想让它们也享受兜底得先把文件搬进这个 GitHub 仓库。
 */

const ASSETS_REPO = 'qegj567-cloud/SullyOS-assets';
const ASSETS_REF = 'main';

const stripLead = (p: string) => p.replace(/^\/+/, '');

/** 仓库相对路径 → 一串跨独立网络的等价镜像 url（越靠前越优先）。 */
export function assetMirrors(path: string): string[] {
    const p = stripLead(path);
    return [
        `https://cdn.jsdelivr.net/gh/${ASSETS_REPO}@${ASSETS_REF}/${p}`,
        `https://fastly.jsdelivr.net/gh/${ASSETS_REPO}@${ASSETS_REF}/${p}`,
        `https://gcore.jsdelivr.net/gh/${ASSETS_REPO}@${ASSETS_REF}/${p}`,
        `https://cdn.statically.io/gh/${ASSETS_REPO}/${ASSETS_REF}/${p}`,
        `https://raw.githubusercontent.com/${ASSETS_REPO}/${ASSETS_REF}/${p}`,
    ];
}

/**
 * Audio files need byte-range support. jsDelivr rejects this repository once its
 * total package size exceeds 50 MB, while Statically currently returns 403 for
 * these MP3 requests. Prefer GitHub Raw for audio so playback does not have to
 * fail through several known-bad mirrors before reaching the working source.
 */
export function audioMirrors(path: string): string[] {
    const mirrors = assetMirrors(path);
    const raw = mirrors.filter(url => url.startsWith('https://raw.githubusercontent.com/'));
    const rest = mirrors.filter(url => !url.startsWith('https://raw.githubusercontent.com/'));
    return [...raw, ...rest];
}

/**
 * 给 JS 构造的 <audio> 挂 CDN 镜像兜底：设好首源，加载/播放报错就切下一个镜像重试，
 * 全挂才罢休。返回解绑函数（调用它会移除监听，元素复用换曲前先解绑旧的，避免监听堆叠）。
 * path 为仓库相对路径。
 */
export function attachAudioMirrorFallback(audio: HTMLAudioElement, path: string): () => void {
    const mirrors = audioMirrors(path);
    let idx = 0;
    audio.src = mirrors[0];
    const onError = () => {
        if (idx >= mirrors.length - 1) return; // 镜像用尽，认栽
        idx++;
        const wasPlaying = !audio.paused;
        audio.src = mirrors[idx];
        audio.load();
        if (wasPlaying) audio.play().catch(() => { /* 自动播放策略拦截：静待用户交互 */ });
    };
    audio.addEventListener('error', onError);
    return () => audio.removeEventListener('error', onError);
}
