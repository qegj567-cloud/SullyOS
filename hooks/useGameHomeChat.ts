import { useEffect, useState } from 'react';
import { openDB } from '../utils/db';
import { getLocalMemoryPalaceHighWaterMark } from '../utils/memoryPalace/highWaterMark';
import { readGameChat, type GameChatPreview, type GameHome } from '../utils/launcherWidgetReads/gameChat';

const empty: GameChatPreview & { msgCount: number; firstTs: number } = {
    msgCount: 0, firstTs: 0, lastMessage: '', pokeLines: [], recent: [],
};

export function useGameHomeChat(home: GameHome, charId: string | undefined, lastMsgTimestamp: number) {
    const [state, setState] = useState({ charId, ...empty });

    useEffect(() => {
        if (!charId) return;
        const controller = new AbortController();
        const { signal } = controller;
        const load = async () => {
            const db = await openDB();
            if (signal.aborted) return;
            const waterline = getLocalMemoryPalaceHighWaterMark(charId);
            const totals = await readGameChat(db, charId, home, waterline, signal, preview => {
                setState(old => ({ ...(old.charId === charId ? old : empty), charId, ...preview }));
            });
            if (totals && !signal.aborted) setState(old => ({ ...old, ...totals }));
        };
        void load().catch(() => { /* 本地读取失败时保留本角色已有的预览。 */ });
        return () => controller.abort();
    }, [charId, home, lastMsgTimestamp]);

    return charId && state.charId === charId ? state : empty;
}
