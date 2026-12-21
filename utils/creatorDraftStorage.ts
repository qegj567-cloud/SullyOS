import { parseLegacyCreatorDraftKey } from './localDocumentKeys';
import { DEFAULT_SPACE_ID } from './userSpaces';

/** 同源捏人器的单草稿接口。空间由宿主会话固定，不能由 iframe 切换。 */
export function createCreatorDraftStorage(
    space: string, expected: string, view: Storage, flush: () => Promise<void>,
) {
    const draft = parseLegacyCreatorDraftKey(expected);
    const logical = draft?.key ?? expected;
    const check = (key: string) => {
        if (key !== expected || !logical.startsWith('like520_cc_draft_')
            || (draft?.spaceId ?? DEFAULT_SPACE_ID) !== space) {
            throw new Error('捏人器草稿与当前用户或角色不匹配');
        }
    };
    return {
        getItem(key: string) {
            check(key);
            return view.getItem(logical);
        },
        async setItem(key: string, value: string) {
            check(key);
            view.setItem(logical, value);
            await flush();
        },
        async removeItem(key: string) {
            check(key);
            view.removeItem(logical);
            await flush();
        },
    };
}
