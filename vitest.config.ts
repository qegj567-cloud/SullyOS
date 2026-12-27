import { defineConfig } from 'vitest/config';
import { customAppSandboxPlugin } from './scripts/custom-app-sandbox-plugin';

export default defineConfig({
  plugins: [customAppSandboxPlugin()],
  test: {
    // These inline styles are part of the chat appearance compatibility contract.
    css: { include: [/ChatNoticeCompat\.css/, /chat(?:Short|SideInset)\.css/, /chatInputIcon\.css/, /friendFeed(?:Note|ShareCard)\.css/, /ChatCharacterProfile\.css/, /chat(?:Runtime|Preview)\.generated\.css/, /silver-halo(?:-spacing)?\.css/, /snow-knit\/knit\.css/, /lavender-card-palette\.css/] },
    // Transform the UI library's CSS modules in browser component tests.
    server: { deps: { inline: ['animal-island-ui'] } },
    // 默认的 5 秒只够单独跑：全量并行时 CPU 占满，几千行读写 fake-indexeddb、首次加载大组件的用例会随机超时；
    // 同一台机器上还有别的重活时，单独 2 秒的模块加载也会超过 30 秒。这个数只用来发现卡死，不当性能指标。
    testTimeout: 120_000,
    environment: 'node',
    setupFiles: ['./test-setup.ts'],
    include: [
      'utils/**/*.test.ts',
      'utils/contractActivity.test.tsx',
      'components/events/christmas/window/**/*.test.ts',
      'components/events/christmas/fifth/**/*.test.ts',
      'worker/**/*.test.ts',
      'scripts/**/*.test.ts',
      // 3D 小人模型与动作的检查，命名沿用美术目录的 -qa
      'art/**/*-qa.ts',
    ],
    // 排除 React 组件 / 浏览器集成测 (没装 jsdom)
    exclude: ['node_modules', '**/node_modules/**', '.worktrees', 'dist'],
  },
});
