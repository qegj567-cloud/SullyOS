const KEY = 'sully:tikhub:key:v1';
// Deliberately outside assets/settings: feed exports and cloud prompts never include this key.
export const readTikHubKey = () => {try {return localStorage.getItem(KEY) || '';} catch {return '';}};
export function saveTikHubKey(key: string) {
    const value = key.trim();
    if (value && !/^[\x21-\x7e]{8,512}$/.test(value)) throw new Error('请填写有效的 TikHub API Key');
    if (value) localStorage.setItem(KEY, value); else localStorage.removeItem(KEY);
}
