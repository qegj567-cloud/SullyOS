import { useCallback, useEffect, useRef, useState } from 'react';
import { classifySelfHarm } from '../utils/selfHarmNotice';
import { countSelfHarmCard } from '../utils/selfHarmNoticeCount';
import { decideSelfHarmNotice, isSelfHarmQuiet, loadSelfHarmBackoff, nextSelfHarmBackoff, saveSelfHarmBackoff, type SelfHarmRun } from '../utils/selfHarmNoticePolicy';
import { isUsNoticeRegion, type SelfHarmRegions } from '../utils/selfHarmRegion';
import { readStoreRegions } from '../utils/storeRegion';

export interface SelfHarmNoticeView { kind: 'card' | 'hint'; regions: SelfHarmRegions; shownAt: number }

// 私聊和群聊共用：在哪边出现过、关掉过，两边都算。
const run: SelfHarmRun = { cardSeen: false, cardClosed: false, hintSeen: false };

/** 聊天页的求助提示：命中判断、显示、展开和关闭。规则在 utils/selfHarmNoticePolicy.ts。 */
export function useSelfHarmNotice() {
    const [view, setView] = useState<SelfHarmNoticeView | null>(null);
    // 读地区要等原生返回，期间可能又命中一次或离开页面，判断一律看最新值
    const latest = useRef<SelfHarmNoticeView | null>(null);
    const mounted = useRef(false);
    useEffect(() => {
        mounted.current = true;
        return () => { mounted.current = false; };
    }, []);

    const update = useCallback((next: SelfHarmNoticeView | null) => { latest.current = next; setView(next); }, []);
    const show = useCallback((kind: 'card' | 'hint', regions: SelfHarmRegions) => {
        update({ kind, regions, shownAt: Date.now() });
        if (kind === 'hint') { run.hintSeen = true; return; }
        run.cardSeen = true;
        void countSelfHarmCard(regions);
    }, [update]);

    /** 看用户在输入框里亲手打的这句话要不要给提示。不等它，消息照常发送。 */
    const check = useCallback(async (text: string) => {
        const level = classifySelfHarm(text);
        if (!level) return;
        const regions = await readStoreRegions();
        if (!mounted.current) return;
        const kind = decideSelfHarmNotice(level, {
            showing: latest.current?.kind ?? null,
            run,
            us: isUsNoticeRegion(regions),
            quiet: isSelfHarmQuiet(loadSelfHarmBackoff(), Date.now()),
        });
        if (kind) show(kind, regions);
    }, [show]);

    const expand = useCallback(() => { if (latest.current) show('card', latest.current.regions); }, [show]);

    const close = useCallback(() => {
        const current = latest.current;
        if (current?.kind === 'card') {
            run.cardClosed = true;
            if (isUsNoticeRegion(current.regions)) saveSelfHarmBackoff(nextSelfHarmBackoff(loadSelfHarmBackoff(), current.shownAt, Date.now()));
        }
        update(null);
    }, [update]);

    return { view, check, expand, close };
}
