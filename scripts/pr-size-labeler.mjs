#!/usr/bin/env node
/**
 * 统计 PR 中需要人工审阅的有效改动行数（排除锁文件、构建生成物与测试文件），
 * 自动贴上对应的五档规模标签，并摘除过期的旧规模标签。
 *
 * 零外部依赖，直接调 GitHub REST API（Node >= 20 内置 fetch）。
 */

import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

export const SIZE_TIERS = [
  { label: '🟢 ■□□□□', maxLines: 50 },
  { label: '🟢 ■■□□□', maxLines: 500 },
  { label: '🟡 ■■■□□', maxLines: 1000 },
  { label: '🟠 ■■■■□', maxLines: 2500 },
  { label: '🔴 ■■■■■', maxLines: Infinity },
];

export const SIZE_LABELS = SIZE_TIERS.map((tier) => tier.label);
export const XL_CUTOFF = 2501;

const EXACT_IGNORED_FILES = new Set([
  'pnpm-lock.yaml',
  'ios/App/Podfile.lock',
  'public/sw-keep-alive.js',
  'test-setup.ts',
  'vitest.config.ts',
]);

const IGNORED_FILE_PATTERNS = [
  // 构建输出与仓库内提交的打包/生成产物
  /^dist\//,
  /\.bundle\.(?:js|mjs|cjs|css)$/,
  /\.generated\.(?:css|ts|tsx|js|mjs)$/,

  // 单元 / 集成 / QA 测试文件（补测试不应把 PR 顶成大改动）
  /\.(?:test|spec)\.(?:ts|tsx|js|jsx|mjs|cjs)$/,
  /^scripts\/test-[^/]+\.(?:mjs|cjs|js|ts)$/,
  /^art\/.*-qa\.ts$/,
  /(?:^|\/)test_[^/]+\.py$/,
  /(?:^|\/)[^/]+_test\.py$/,
  /^(?:.*\/)?(?:__tests__|tests?)\//i,
];

/**
 * 判断改动文件是否不计入人工审阅规模。
 * @param {string} filename 仓库相对路径（正斜杠）
 */
export function isIgnoredFile(filename) {
  const normalized = String(filename || '').replace(/\\/g, '/').replace(/^\/+/, '');
  if (!normalized) return true;
  if (EXACT_IGNORED_FILES.has(normalized)) return true;
  return IGNORED_FILE_PATTERNS.some((re) => re.test(normalized));
}

/**
 * 按有效增删总行数选择规模标签（闭区间对齐仓库标签说明：≤ 50 / 500 / 1000 / 2500）。
 * @param {number} totalModifications
 */
export function pickSizeLabel(totalModifications) {
  const count = Math.max(0, Number(totalModifications) || 0);
  for (const tier of SIZE_TIERS) {
    if (count <= tier.maxLines) {
      return tier.label;
    }
  }
  return SIZE_TIERS[SIZE_TIERS.length - 1].label;
}

/**
 * 汇总一页或多页 PR 文件条目的有效改动行数。
 * @param {Array<{ filename: string, additions?: number, deletions?: number }>} files
 */
export function sumReviewableModifications(files) {
  let countedLines = 0;
  let countedFiles = 0;
  let ignoredFiles = 0;

  for (const file of files) {
    if (!file || isIgnoredFile(file.filename)) {
      ignoredFiles += 1;
      continue;
    }
    countedFiles += 1;
    countedLines += (Number(file.additions) || 0) + (Number(file.deletions) || 0);
  }

  return { countedLines, countedFiles, ignoredFiles };
}

/**
 * 计算需要新增与摘除的规模标签。
 * @param {string[]} currentLabels PR 当前已有的全部标签名
 * @param {string} targetLabel 本次算出的目标规模标签名
 */
export function planSizeLabelChanges(currentLabels, targetLabel) {
  const existing = new Set(currentLabels);
  const shouldAdd = !existing.has(targetLabel);
  const staleLabels = SIZE_LABELS.filter((label) => label !== targetLabel && existing.has(label));
  return { shouldAdd, staleLabels };
}

async function githubFetch(url, token, init = {}, retries = 2) {
  const headers = {
    Accept: 'application/vnd.github+json',
    Authorization: `Bearer ${token}`,
    'X-GitHub-Api-Version': '2022-11-28',
    ...(init.headers || {}),
  };

  for (let attempt = 0; attempt <= retries; attempt += 1) {
    try {
      const res = await fetch(url, { ...init, headers });
      if ((res.status === 429 || res.status >= 500) && attempt < retries) {
        await new Promise((r) => setTimeout(r, 600 * (attempt + 1)));
        continue;
      }
      return res;
    } catch (err) {
      if (attempt < retries) {
        await new Promise((r) => setTimeout(r, 600 * (attempt + 1)));
        continue;
      }
      throw err;
    }
  }
  throw new Error(`Unreachable retry exit for ${url}`);
}

/**
 * 分页拉取 PR 文件列表并统计有效改动行数。
 * GitHub REST API `/pulls/:number/files` 最多返回 3000 个文件（30 页 × 100）：
 *   - 一旦有效改动已超过 2500 行（进入最大档），提前停止翻页；
 *   - 若超过 30 页仍未达上限（或第 31 页返回 422），回退读取 PR 总增删行数兜底，避免工作流报错中断。
 */
export async function countPrModifications({ apiBaseUrl, repo, prNumber, token, fetchImpl = githubFetch }) {
  const perPage = 100;
  const maxPages = 30;
  let totalLines = 0;
  let countedFiles = 0;
  let ignoredFiles = 0;

  for (let page = 1; page <= maxPages; page += 1) {
    const url = `${apiBaseUrl}/repos/${repo}/pulls/${prNumber}/files?per_page=${perPage}&page=${page}`;
    const res = await fetchImpl(url, token);

    if (res.status === 422 && page > 1) {
      break;
    }
    if (!res.ok) {
      const text = await res.text();
      throw new Error(`拉取 PR #${prNumber} 文件列表失败（HTTP ${res.status}）：${text}`);
    }

    const files = await res.json();
    if (!Array.isArray(files) || files.length === 0) {
      return { totalLines, countedFiles, ignoredFiles, earlyExit: false, usedPrFallback: false };
    }

    const pageStats = sumReviewableModifications(files);
    totalLines += pageStats.countedLines;
    countedFiles += pageStats.countedFiles;
    ignoredFiles += pageStats.ignoredFiles;

    if (totalLines >= XL_CUTOFF) {
      return { totalLines, countedFiles, ignoredFiles, earlyExit: true, usedPrFallback: false };
    }

    if (files.length < perPage) {
      return { totalLines, countedFiles, ignoredFiles, earlyExit: false, usedPrFallback: false };
    }
  }

  // 满 3000 个文件仍未提前达到 XL_CUTOFF：若一页有效代码都没算上，用 PR 汇总行数兜底
  const prUrl = `${apiBaseUrl}/repos/${repo}/pulls/${prNumber}`;
  const prRes = await fetchImpl(prUrl, token);
  if (prRes.ok) {
    const pr = await prRes.json();
    const fallbackTotal = (Number(pr.additions) || 0) + (Number(pr.deletions) || 0);
    return {
      totalLines: Math.max(totalLines, fallbackTotal),
      countedFiles,
      ignoredFiles,
      earlyExit: false,
      usedPrFallback: true,
    };
  }

  return { totalLines, countedFiles, ignoredFiles, earlyExit: false, usedPrFallback: false };
}

function resolvePrNumberFromEnv() {
  if (process.env.PR_NUMBER) {
    const num = Number(process.env.PR_NUMBER);
    if (Number.isInteger(num) && num > 0) return num;
  }
  const eventPath = process.env.GITHUB_EVENT_PATH;
  if (eventPath) {
    const payload = JSON.parse(readFileSync(eventPath, 'utf8'));
    const num = Number(payload?.pull_request?.number || payload?.issue?.number);
    if (Number.isInteger(num) && num > 0) return num;
  }
  throw new Error('未找到有效的 PR 编号（PR_NUMBER 或 GITHUB_EVENT_PATH）。');
}

async function main() {
  const token = (process.env.GITHUB_TOKEN || process.env.GH_TOKEN || '').trim();
  const repo = (process.env.GITHUB_REPOSITORY || '').trim();
  const apiBaseUrl = (process.env.GITHUB_API_URL || 'https://api.github.com').replace(/\/+$/, '');

  if (!token) throw new Error('缺少 GITHUB_TOKEN / GH_TOKEN。');
  if (!repo) throw new Error('缺少 GITHUB_REPOSITORY。');

  const prNumber = resolvePrNumberFromEnv();
  const stats = await countPrModifications({ apiBaseUrl, repo, prNumber, token });
  const targetLabel = pickSizeLabel(stats.totalLines);

  const suffix = stats.earlyExit
    ? '（已超过最大档阈值，停止继续翻页）'
    : stats.usedPrFallback
      ? '（超过 3000 文件上限，已回退 PR 汇总行数）'
      : '';
  console.log(
    `PR #${prNumber}：计入审阅 ${stats.countedFiles} 个文件 / ${stats.totalLines} 行，忽略 ${stats.ignoredFiles} 个生成物或测试文件${suffix} → ${targetLabel}`,
  );

  const labelsUrl = `${apiBaseUrl}/repos/${repo}/issues/${prNumber}/labels?per_page=100`;
  const labelsRes = await githubFetch(labelsUrl, token);
  if (!labelsRes.ok) {
    const text = await labelsRes.text();
    throw new Error(`读取 PR #${prNumber} 现有标签失败（HTTP ${labelsRes.status}）：${text}`);
  }
  const currentLabelObjs = await labelsRes.json();
  const currentLabels = Array.isArray(currentLabelObjs)
    ? currentLabelObjs.map((item) => item?.name).filter(Boolean)
    : [];

  const { shouldAdd, staleLabels } = planSizeLabelChanges(currentLabels, targetLabel);

  if (shouldAdd) {
    const addRes = await githubFetch(`${apiBaseUrl}/repos/${repo}/issues/${prNumber}/labels`, token, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ labels: [targetLabel] }),
    });
    if (!addRes.ok) {
      const text = await addRes.text();
      throw new Error(`添加规模标签「${targetLabel}」失败（HTTP ${addRes.status}）：${text}`);
    }
    console.log(`已贴上规模标签：${targetLabel}`);
  } else {
    console.log(`规模标签未变化，保留：${targetLabel}`);
  }

  for (const stale of staleLabels) {
    const encoded = encodeURIComponent(stale);
    const delRes = await githubFetch(`${apiBaseUrl}/repos/${repo}/issues/${prNumber}/labels/${encoded}`, token, {
      method: 'DELETE',
    });
    if (delRes.ok || delRes.status === 404) {
      console.log(`已移除旧规模标签：${stale}`);
    } else {
      const text = await delRes.text();
      throw new Error(`移除旧规模标签「${stale}」失败（HTTP ${delRes.status}）：${text}`);
    }
  }
}

const isDirectRun = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isDirectRun) {
  main().catch((err) => {
    console.error(err instanceof Error ? err.message : err);
    process.exit(1);
  });
}
