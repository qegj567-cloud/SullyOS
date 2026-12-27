import { defineConfig } from 'vitest/config';
import { customAppSandboxPlugin } from './scripts/custom-app-sandbox-plugin';

export default defineConfig({
  plugins: [customAppSandboxPlugin()],
  test: {
    // These inline styles are part of the chat appearance compatibility contract.
    css: { include: [/ChatNoticeCompat\.css/, /chatInputIcon\.css/, /friendFeed(?:Note|ShareCard)\.css/, /ChatCharacterProfile\.css/, /chat(?:Runtime|Preview)\.generated\.css/, /silver-halo(?:-spacing)?\.css/, /snow-knit\/knit\.css/, /lavender-card-palette\.css/] },
    // Transform the UI library's CSS modules in browser component tests.
    server: { deps: { inline: ['animal-island-ui'] } },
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
