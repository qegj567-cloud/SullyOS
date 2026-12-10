// 群聊「密钥留空也能用」的接线守卫（源码级，同 chatOutputLimit.wiring.test.ts 的做法）。
// 设置页写着「本地免密模型可留空」，轮流模式一直是不看密钥的；导演模式和话题盒整理也只看地址和模型填没填。
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const source = readFileSync(fileURLToPath(new URL('../../apps/GroupChat.tsx', import.meta.url)), 'utf8');

describe('群聊不因为密钥留空拦下请求', () => {
  it('没有按密钥是否为空的拦截，改用地址和模型是否填好的判断', () => {
    expect(source).not.toMatch(/!\s*apiConfig\.apiKey\b/);
    expect(source.match(/!isRunnableLlmApi\(apiConfig\)/g)?.length).toBe(2);
  });

  it('密钥留空时请求头里放占位值，和轮流模式一致', () => {
    expect(source).not.toMatch(/Bearer \$\{apiConfig\.apiKey\}/);
    expect(source.match(/Bearer \$\{apiConfig\.apiKey \|\| 'sk-none'\}/g)?.length).toBe(2);
  });
});
