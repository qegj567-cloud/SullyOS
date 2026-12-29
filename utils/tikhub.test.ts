import {afterEach, expect, it} from 'vitest';
import {readTikHubKey, saveTikHubKey} from './tikhub';

afterEach(() => {localStorage.clear();});
it('saves and clears the local key', () => {
    saveTikHubKey('test-only-key'); expect(readTikHubKey()).toBe('test-only-key');
    saveTikHubKey(''); expect(readTikHubKey()).toBe('');
});
