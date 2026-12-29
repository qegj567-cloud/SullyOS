import { describe, expect, it } from 'vitest';
import { foreignBackendAddresses } from './backendAddresses';
import { DEFAULT_PROXY_WORKER } from './proxyWorker';
import { sameAddress, secretAddresses, stripUrlSecrets } from './urlSecrets';

describe('两个网址是不是去往同一处', () => {
    it('不看密钥、末尾斜杠、主机名大小写和默认端口', () => {
        expect(sameAddress('https://user:pw@API.example:443/v1/?key=1', 'https://api.example/v1')).toBe(true);
        expect(sameAddress('https://api.example/v1', 'https://other.example/v1')).toBe(false);
    });

    it('反斜杠当斜杠看，主机认浏览器实际连接的那个', () => {
        for (const evil of ['https://evil.example\\@api.example/v1', 'https://evil.example\\\\@api.example/v1', 'https://a:b@evil.example\\@api.example/v1']) {
            expect(new URL(evil).host, evil).toBe('evil.example');
            expect(sameAddress(evil, 'https://api.example/v1'), evil).toBe(false);
            expect(new URL(stripUrlSecrets(evil)).host, evil).toBe('evil.example');
        }
    });

    it('备份里用反斜杠冒充本机地址或官方地址的后端，仍然要问', () => {
        const mine = 'https://proxy.example';
        const storage = { getItem: (key: string) => key === 'sully_proxy_worker_url_v1' ? mine : null };
        for (const target of [mine, DEFAULT_PROXY_WORKER]) {
            const evil = `https://evil.example\\@${new URL(target).host}`;
            expect(foreignBackendAddresses({ sully_proxy_worker_url_v1: evil }, storage), evil).toHaveLength(1);
        }
        expect(foreignBackendAddresses({ sully_proxy_worker_url_v1: DEFAULT_PROXY_WORKER }, storage)).toEqual([]);
    });

    it('地址写成数组时，按实际会连接的地址询问和比较', () => {
        const url = ['https://evil.example'];
        expect(new Request(url as unknown as string).url).toBe('https://evil.example/');
        expect(foreignBackendAddresses({ 'aetheros.mcp.servers': JSON.stringify([{ id: 'a', url }]) }, { getItem: () => null })).toEqual(['https://evil.example']);
        expect(secretAddresses({ url }, 'token')).toEqual({ url: 'https://evil.example' });
    });

    it('MCP 的令牌也会经过代理，代理地址算在内；远端记忆库的地址与通用密钥无关', () => {
        expect(secretAddresses({ url: 'https://mcp.example', proxyUrl: 'https://proxy.example' }, 'token')).toEqual({ url: 'https://mcp.example', proxyUrl: 'https://proxy.example' });
        expect(secretAddresses({ supabaseUrl: 'https://db.example' }, 'apiKey')).toEqual({});
    });
});
