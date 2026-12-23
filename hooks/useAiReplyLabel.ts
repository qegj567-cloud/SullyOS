import { useEffect, useState } from 'react';
import { IS_IOS_PACKAGE } from '../utils/iosPackage';
import { effectiveRegion, knownStoreRegion, readStoreRegion, readStoreRegions } from '../utils/storeRegion';

const ZH = '回复由 AI 生成';
// 和中文一样要能单行放进 iPhone SE 的输入框（约 113px），所以是短语，不写成「…답변입니다」
const KO = 'AI가 생성한 답변';
const labelFor = (region: string) => region === 'KOR' || region === 'KR' ? KO : ZH;

// 上一次的结果，只在内存里：换一个聊天重新挂载时直接用，不先闪一下中文
let known = ZH;

/** iOS 安装包输入框里的 AI 标识。韩国要求用当地用户看得懂的方式告知内容由 AI 生成，见 docs/in-use-notices.md。 */
export function useAiReplyLabel(): string {
    // 启动时已经读过一次商店地区，读到了就直接用，第一次进聊天也不闪中文
    const [label, setLabel] = useState(() => { const store = knownStoreRegion(); return store ? labelFor(store) : known; });
    useEffect(() => {
        if (!IS_IOS_PACKAGE) return;
        let alive = true;
        const apply = (region: string) => { known = labelFor(region); if (alive) setLabel(known); };
        void (async () => {
            const regions = await readStoreRegions();
            apply(effectiveRegion(regions));
            // 启动后第一次读取可能超过 1 秒，先按系统地区显示，不限时再读一次，读到了再改
            if (regions.storeFresh) return;
            const store = await readStoreRegion();
            if (store) apply(store);
        })().catch(error => console.warn('[ai-label] 读取商店地区失败，AI 标识按系统地区显示', error));
        return () => { alive = false; };
    }, []);
    return label;
}
