import { deleteBlobRef, putImageBlob } from '../blobRef';
import { withSharedAssetLock } from '../sharedAssetLock';
import { assertUserSpaceAvailable, SESSION_SPACE_ID } from '../userSpaces';
import { mutateFishingMarket, readFishingMarketView, type FishingMarketState } from './fishingMarket';
import { christmasPhase } from './kanataChristmas';
import { readSARClubState } from './sarClub';

function checkPhotoSession(state: Readonly<FishingMarketState>) {
    assertUserSpaceAvailable(SESSION_SPACE_ID);
    if (christmasPhase() !== 'christmas' || readSARClubState().npcPreference !== 'show') throw new Error('圣诞合照已关闭。');
    const event = state.kanataChristmas;
    if (!event?.completed.includes('caian') || !event.completed.includes('aiven')) {
        throw new Error('先收下凯恩和艾文的两份圣诞礼物吧。');
    }
    return event;
}

/** The first committed photo wins even when two windows had the studio open. */
export async function saveChristmasPhoto(image: Blob): Promise<string> {
    const initial = readFishingMarketView();
    const existing = checkPhotoSession(initial).photo;
    if (existing) return existing;
    if (!image.size || !/^image\/(?:png|jpeg|webp)$/.test(image.type)) throw new Error('合照生成失败，请重新拍摄。');

    let pending: string | undefined;
    try {
        return await withSharedAssetLock('shared', async () => {
            // A separate handle lets us discard a failed attempt even if the bytes deduplicate.
            const ref = await putImageBlob(image);
            pending = ref;
            const saved = await mutateFishingMarket(state => {
                if (state.seed !== initial.seed) throw new Error('彼方存档已切换，请重新打开合照。');
                const event = checkPhotoSession(state);
                return event.photo ? state : { ...state, kanataChristmas: { ...event, photo: ref } };
            });
            const committed = saved.kanataChristmas!.photo!;
            if (committed === ref) pending = undefined;
            return committed;
        });
    } finally {
        // Deletion reacquires an exclusive pool lease and checks references in every space.
        if (pending) await deleteBlobRef(pending).catch(() => { /* Normal orphan collection can retry. */ });
    }
}
