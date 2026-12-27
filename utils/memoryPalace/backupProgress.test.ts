import { beforeEach, expect, it } from 'vitest';
import { restoreMemoryPalaceProgress } from './backupProgress';
import { getLatestRecallReceipt } from './recallReceipts';

beforeEach(() => localStorage.clear());

it('restores the bounded receipt history including an empty reroll and both digest counters', () => {
    const history = Array.from({ length: 102 }, (_, ts) => ({ ts, ids: ts === 101 ? [] : ['a'], debug: 'omit' }));
    localStorage.setItem('mp_digestRounds_a', '0');
    localStorage.setItem('mp_lastDigest_a', '123');
    localStorage.setItem('os_mp_recall_receipts_a', JSON.stringify(history));
    const saved = Object.fromEntries(['mp_digestRounds_a', 'mp_lastDigest_a', 'os_mp_recall_receipts_a'].map(key => [key, localStorage.getItem(key)]));
    localStorage.clear();
    localStorage.setItem('mp_digestRounds_stale', '12');
    restoreMemoryPalaceProgress({ ...saved, os_theme: 'unrelated' });
    expect(localStorage.getItem('os_theme')).toBeNull();
    expect(localStorage.getItem('mp_digestRounds_stale')).toBeNull();
    expect(localStorage.getItem('mp_digestRounds_a')).toBe('0');
    expect(localStorage.getItem('mp_lastDigest_a')).toBe('123');
    const receipts = JSON.parse(localStorage.getItem('os_mp_recall_receipts_a')!);
    expect(receipts).toHaveLength(100);
    expect(receipts[0]).toEqual({ ts: 2, ids: ['a'] });
    expect(getLatestRecallReceipt('a')).toBeNull();
});

it('an older full snapshot clears stale progress for the replaced history only', () => {
    localStorage.setItem('mp_lastDigest_a', '456');
    localStorage.setItem('os_mp_recall_receipts_a', '[]');
    localStorage.setItem('mp_lastMsgId_a', '7');
    restoreMemoryPalaceProgress(undefined);
    expect(localStorage.getItem('mp_lastDigest_a')).toBeNull();
    expect(localStorage.getItem('os_mp_recall_receipts_a')).toBeNull();
    expect(localStorage.getItem('mp_lastMsgId_a')).toBe('7');
});
