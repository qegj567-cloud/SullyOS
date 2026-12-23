import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

describe('Journal character-page rewrite feedback', () => {
  it('silently saves the draft and reports the real rewrite operation globally', () => {
    const source = readFileSync(path.resolve(__dirname, '../apps/JournalApp.tsx'), 'utf8');
    const exchangeStart = source.indexOf('const handleExchange = async (retry = false) =>');
    const archiveStart = source.indexOf('const handleArchiveDiary = async', exchangeStart);
    const exchangeSource = source.slice(exchangeStart, archiveStart);

    expect(source).toContain("const saveEntry = async (options: { silent?: boolean } = {})");
    expect(source).toContain("if (!options.silent) addToast('日记已保存', 'success')");
    expect(exchangeSource).toContain('await saveEntry({ silent: true })');
    expect(exchangeSource).not.toContain('saveEntry();');
    expect(exchangeSource).toContain('正在请 ${selectedChar.name} 重新撰写日记');
    expect(exchangeSource).toContain('角色日记已重新生成 · 已同步至聊天');
    // 失败原因写在原处并带重试，不再另弹提示
    expect(exchangeSource).not.toMatch(/addToast\([^)]*'error'\)[^]*addToast\([^)]*'error'\)/);
    expect(source).toContain('generation={replyRun} onRetry={() => void handleExchange(true)}');
    expect(source).toContain('data-testid="journal-rewrite-character-page"');
    expect(source).toContain('aria-label="重新写角色日记"');
  });
});
