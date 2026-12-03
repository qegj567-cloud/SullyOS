import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import {
  SIZE_LABELS,
  countPrModifications,
  isIgnoredFile,
  pickSizeLabel,
  planSizeLabelChanges,
  sumReviewableModifications,
} from './pr-size-labeler.mjs';

const ROOT = resolve(import.meta.dirname, '..');
const WORKFLOWS_DIR = resolve(ROOT, '.github/workflows');

function globToRegExp(glob: string): RegExp {
  let out = '^';
  for (let i = 0; i < glob.length; i += 1) {
    const ch = glob[i];
    if (ch === '*') {
      if (glob[i + 1] === '*') {
        if (glob[i + 2] === '/') {
          out += '(?:.*/)?';
          i += 2;
        } else {
          out += '.*';
          i += 1;
        }
      } else {
        out += '[^/]*';
      }
    } else if (ch === '?') {
      out += '[^/]';
    } else if ('\\.[]{}()+^$|'.includes(ch)) {
      out += `\\${ch}`;
    } else {
      out += ch;
    }
  }
  out += '$';
  return new RegExp(out);
}

function parseLabelerRules(yamlText: string): Map<string, { operator: string; globs: string[] }> {
  const rules = new Map<string, { operator: string; globs: string[] }>();
  let currentLabel: string | null = null;
  let currentOperator = '';

  for (const rawLine of yamlText.split('\n')) {
    const line = rawLine.replace(/\r$/, '');
    if (!line.trim() || line.trim().startsWith('#')) continue;

    const topMatch = line.match(/^(?:'([^']+)'|([A-Za-z0-9_-]+)):\s*$/);
    if (topMatch) {
      currentLabel = topMatch[1] || topMatch[2];
      currentOperator = '';
      rules.set(currentLabel, { operator: '', globs: [] });
      continue;
    }

    const opMatch = line.match(/^\s{6}-\s+(any-glob-to-any-file|any-glob-to-all-files|all-globs-to-any-file|all-globs-to-all-files):\s*$/);
    if (opMatch && currentLabel) {
      currentOperator = opMatch[1];
      rules.get(currentLabel)!.operator = currentOperator;
      continue;
    }

    const globMatch = line.match(/^\s{10}-\s+'([^']+)'\s*$/);
    if (globMatch && currentLabel) {
      rules.get(currentLabel)!.globs.push(globMatch[1]);
    }
  }

  return rules;
}

describe('scripts/pr-size-labeler.mjs', () => {
  it('排除锁文件、仓库内提交的构建产物与各类测试文件，保留业务代码与文稿', () => {
    const ignored = [
      'pnpm-lock.yaml',
      'ios/App/Podfile.lock',
      'dist/assets/index-abc.js',
      'public/sw-keep-alive.js',
      'public/amsg-worker.bundle.js',
      'worker/amsg/worker.bundle.js',
      'worker/bifang/worker.bundle.js',
      'art/acid-orbit/preview.bundle.css',
      'components/chat/chatPreview.generated.css',
      'components/chat/chatRuntime.generated.css',
      'utils/memoryPalace/embedding.test.ts',
      'components/chat/ChatHeader.spec.tsx',
      'scripts/prepare-retained-build-assets.test.mjs',
      'scripts/test-room3d-layout.mjs',
      'scripts/test-legacy.cjs',
      'art/chibi/arm-retopo-qa.ts',
      'infra/amsg-relay/test_relay.py',
      'ios/App/Tests/WebPushCryptoCheck.swift',
      'utils/__tests__/journalStickers.test.ts',
      'test/fixtures/sample.json',
      'test-setup.ts',
      'vitest.config.ts',
    ];
    for (const file of ignored) {
      expect(isIgnoredFile(file), `应忽略 ${file}`).toBe(true);
    }

    const counted = [
      'apps/Chat.tsx',
      'worker/amsg/src/index.ts',
      'worker/index.js',
      'ios/App/App/AppDelegate.swift',
      'native/android/amsg-push/main/java/com/aetheros/simulator/AmsgPushProtocol.java',
      'scripts/pr-size-labeler.mjs',
      'scripts/build-workers.mjs',
      'docs/github-actions.md',
      'legal/privacy-policy.md',
    ];
    for (const file of counted) {
      expect(isIgnoredFile(file), `应计入 ${file}`).toBe(false);
    }
  });

  it('按闭区间阈值精确映射到五档规模标签', () => {
    expect(pickSizeLabel(0)).toBe(SIZE_LABELS[0]);
    expect(pickSizeLabel(50)).toBe(SIZE_LABELS[0]);
    expect(pickSizeLabel(51)).toBe(SIZE_LABELS[1]);
    expect(pickSizeLabel(500)).toBe(SIZE_LABELS[1]);
    expect(pickSizeLabel(501)).toBe(SIZE_LABELS[2]);
    expect(pickSizeLabel(1000)).toBe(SIZE_LABELS[2]);
    expect(pickSizeLabel(1001)).toBe(SIZE_LABELS[3]);
    expect(pickSizeLabel(2500)).toBe(SIZE_LABELS[3]);
    expect(pickSizeLabel(2501)).toBe(SIZE_LABELS[4]);
  });

  it('汇总文件改动时跳过生成物与测试，并正确计算旧规模标签清理集合', () => {
    const summary = sumReviewableModifications([
      { filename: 'worker/amsg/worker.bundle.js', additions: 4200, deletions: 4100 },
      { filename: 'utils/amsgClient.test.ts', additions: 300, deletions: 20 },
      { filename: 'utils/amsgClient.ts', additions: 32, deletions: 18 },
    ]);
    expect(summary).toEqual({ countedLines: 50, countedFiles: 1, ignoredFiles: 2 });
    expect(pickSizeLabel(summary.countedLines)).toBe(SIZE_LABELS[0]);

    expect(planSizeLabelChanges(['scope: amsg', SIZE_LABELS[2], SIZE_LABELS[4]], SIZE_LABELS[0])).toEqual({
      shouldAdd: true,
      staleLabels: [SIZE_LABELS[2], SIZE_LABELS[4]],
    });
    expect(planSizeLabelChanges(['scope: amsg', SIZE_LABELS[0]], SIZE_LABELS[0])).toEqual({
      shouldAdd: false,
      staleLabels: [],
    });
  });

  it('超过最大档阈值时提前停止翻页，触及 3000 文件分页上限时回退 PR 总行数', async () => {
    let calls = 0;
    const earlyStats = await countPrModifications({
      apiBaseUrl: 'https://api.github.com',
      repo: 'owner/repo',
      prNumber: 1,
      token: 'tok',
      fetchImpl: async () => {
        calls += 1;
        const page = Array.from({ length: 100 }, (_, idx) => ({
          filename: `apps/File${idx}.tsx`,
          additions: 30,
          deletions: 0,
        }));
        return new Response(JSON.stringify(page), { status: 200 });
      },
    });
    expect(calls).toBe(1);
    expect(earlyStats.earlyExit).toBe(true);
    expect(earlyStats.totalLines).toBe(3000);

    const fallbackStats = await countPrModifications({
      apiBaseUrl: 'https://api.github.com',
      repo: 'owner/repo',
      prNumber: 2,
      token: 'tok',
      fetchImpl: async (url: string) => {
        if (url.includes('/files?per_page=100&page=1')) {
          const onlyTests = Array.from({ length: 100 }, (_, idx) => ({
            filename: `utils/mod${idx}.test.ts`,
            additions: 10,
            deletions: 0,
          }));
          return new Response(JSON.stringify(onlyTests), { status: 200 });
        }
        if (url.includes('/files?per_page=100&page=2')) {
          return new Response(JSON.stringify({ message: 'Pagination not supported' }), { status: 422 });
        }
        return new Response(JSON.stringify({ additions: 680, deletions: 120 }), { status: 200 });
      },
    });
    expect(fallbackStats.usedPrFallback).toBe(true);
    expect(fallbackStats.totalLines).toBe(800);
  });
});

describe('.github/labeler.yml 与工作流守卫', () => {
  const trackedFiles = execFileSync('git', ['ls-files'], { cwd: ROOT, encoding: 'utf8' })
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);

  const labelerYaml = readFileSync(resolve(ROOT, '.github/labeler.yml'), 'utf8');
  const rules = parseLabelerRules(labelerYaml);

  it('每条自动标签规则使用有效算子，且每条 glob 至少命中一个仓库跟踪文件', () => {
    expect(rules.size).toBeGreaterThanOrEqual(20);
    expect(rules.get('documentation')?.operator).toBe('any-glob-to-all-files');

    for (const [label, { operator, globs }] of rules) {
      expect(operator, `${label} 缺少匹配算子`).toBeTruthy();
      expect(globs.length, `${label} 未配置任何 glob`).toBeGreaterThan(0);

      for (const glob of globs) {
        const re = globToRegExp(glob);
        const matched = trackedFiles.some((file) => re.test(file));
        expect(matched, `标签「${label}」的 glob「${glob}」未命中任何跟踪文件`).toBe(true);
      }
    }
  });

  it('主动消息 Worker 版本号只命中 scope: amsg，不误命中 scope: sw', () => {
    const swGlobs = rules.get('scope: sw')!.globs.map(globToRegExp);
    const amsgGlobs = rules.get('scope: amsg')!.globs.map(globToRegExp);

    expect(amsgGlobs.some((re) => re.test('utils/amsgWorkerVersion.ts'))).toBe(true);
    expect(swGlobs.some((re) => re.test('utils/amsgWorkerVersion.ts'))).toBe(false);
    expect(swGlobs.some((re) => re.test('utils/swVersion.ts'))).toBe(true);
  });

  it('工作流不使用公开仓默认拦截的 pull_request_target，且关键配置与版本保持一致', () => {
    const workflowFiles = readdirSync(WORKFLOWS_DIR).filter((name) => name.endsWith('.yml'));
    expect(workflowFiles.length).toBeGreaterThanOrEqual(11);

    for (const name of workflowFiles) {
      const content = readFileSync(resolve(WORKFLOWS_DIR, name), 'utf8');
      // 去掉注释行再检查，避免注释提到旧触发器时误报
      const activeYaml = content
        .split('\n')
        .filter((line) => !line.trim().startsWith('#'))
        .join('\n');

      expect(activeYaml, `${name} 不应使用被默认拦截的 pull_request_target`).not.toMatch(/\bpull_request_target\s*:/);
      expect(activeYaml, `${name} 不应退回 Node 20 运行时`).not.toMatch(/node-version:\s*['"]?20['"]?\b/);
      expect(activeYaml, `${name} 不应残留旧大版本官方 Action`).not.toMatch(
        /uses:\s*(?:actions\/(?:checkout|setup-node|upload-artifact)@v[1-6]|actions\/cache(?:\/(?:restore|save))?@v[1-5]|actions\/(?:upload-pages-artifact|deploy-pages)@v[1-4]|actions\/labeler@v[1-6]|actions\/setup-python@v[1-6]|pnpm\/action-setup@v[1-5])\b/,
      );
    }

    const prLabeler = readFileSync(resolve(WORKFLOWS_DIR, 'pr-labeler.yml'), 'utf8');
    expect(prLabeler).toContain('github.event.pull_request.head.repo.full_name == github.repository');

    const closeCleanup = readFileSync(resolve(WORKFLOWS_DIR, 'on-close-cleanup.yml'), 'utf8');
    expect(closeCleanup).toContain("github.event_name == 'issues' || github.event.pull_request.head.repo.full_name == github.repository");

    const cfSite = readFileSync(resolve(WORKFLOWS_DIR, 'deploy-cloudflare-worker.yml'), 'utf8');
    const canarySite = readFileSync(resolve(WORKFLOWS_DIR, 'deploy-canary.yml'), 'utf8');
    expect(cfSite).toContain('.replace(/^\\s*\\/\\/.*$/gm,\'\')');
    expect(cfSite).toContain('NODE_OPTIONS: --max-old-space-size=4096');
    expect(canarySite).toContain('NODE_OPTIONS: --max-old-space-size=4096');

    const syncWorkers = readFileSync(resolve(WORKFLOWS_DIR, 'sync-workers-repo.yml'), 'utf8');
    expect(syncWorkers).toContain("'docs/self-deploy-workers.md'");

    const proxyDeploy = readFileSync(resolve(WORKFLOWS_DIR, 'deploy-proxy-worker.yml'), 'utf8');
    expect(proxyDeploy).toContain("'scripts/deploy-proxy-worker.mjs'");
  });
});
