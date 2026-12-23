import { defineConfig } from 'vitest/config';
import { customAppSandboxPlugin } from './scripts/custom-app-sandbox-plugin';

export default defineConfig({
  plugins: [customAppSandboxPlugin()],
  test: {
    // These inline styles are part of the chat appearance compatibility contract.
    css: { include: [/ChatNoticeCompat\.css/, /chatInputIcon\.css/, /ChatCharacterProfile\.css/, /chat(?:Runtime|Preview)\.generated\.css/, /silver-halo(?:-spacing)?\.css/, /lavender-card-palette\.css/] },
    // Transform the UI library's CSS modules in browser component tests.
    server: { deps: { inline: ['animal-island-ui'] } },
    // 默认的 5 秒只够单独跑：全量并行时 CPU 占满，几千行读写 fake-indexeddb、首次加载大组件的用例要慢三到五倍，会随机超时。
    testTimeout: 30_000,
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
