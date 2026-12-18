import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

// 几个 App 的「请求进行中」守卫：连点不重复发、结果回来时界面已经换了就不串台、不把清掉的进度写回。

const read = (file: string) => readFileSync(path.resolve(__dirname, '..', file), 'utf8');
const between = (source: string, start: string, end: string) => {
  const from = source.indexOf(start);
  expect(from).toBeGreaterThanOrEqual(0);
  const to = source.indexOf(end, from + start.length);
  return source.slice(from, to < 0 ? undefined : to);
};

describe('跑团', () => {
  const source = read('apps/GameApp.tsx');

  it('同一时间只推演一轮，发送键推演中置灰', () => {
    const handler = between(source, 'const handleAction = async', 'const runTurn = async');
    expect(handler).toContain('if (turnInFlightRef.current) return;');
    expect(handler).toMatch(/finally \{\s*turnInFlightRef\.current = false;/);
    expect(source).toMatch(/onClick=\{\(\) => handleAction\(userInput\)\} disabled=\{isTyping\}/);
  });

  it('推演期间重置、回退或删除过的存档不写回，离开后也不把界面切回去', () => {
    const turn = between(source, 'const runTurn = async', 'const runAutoSummaryIfNeeded');
    const guard = turn.indexOf('if (getGameRevision(game.id) !== revision) return;');
    expect(guard).toBeGreaterThan(0);
    expect(guard).toBeLessThan(turn.indexOf('await DB.saveGame(finalGame)'));
    expect(turn).toContain('if (activeGameIdRef.current === game.id) setActiveGame(finalGame);');
    for (const handler of ['const handleRestart', 'const handleRollbackLog', 'const requestDeleteGame']) {
      expect(between(source, handler, '\n    };')).toContain('bumpGameRevision(');
    }
    const summary = between(source, 'const runAutoSummaryIfNeeded', 'const handleReroll');
    expect(summary).toContain('if (getGameRevision(game.id) !== revision) return;');
  });

  it('重新推演用回退后的存档，回到大厅重读存档列表', () => {
    expect(between(source, 'const handleReroll', 'const handleRollbackLog')).toContain('handleAction("", true, rolledBackGame)');
    expect(source).toContain("if (view === 'lobby') loadGames();");
  });

  it('回合收尾和自动总结写完库都重读存档列表，在大厅点开的卡片不是旧进度', () => {
    const turn = between(source, 'const runTurn = async', 'const runAutoSummaryIfNeeded');
    expect(turn).toMatch(/await DB\.saveGame\(finalGame\);\s*\/\/[^\n]*\n\s*void loadGames\(\);/);
    const summary = between(source, 'const runAutoSummaryIfNeeded', 'const handleReroll');
    expect(summary).toMatch(/await DB\.saveGame\(updated\);\s*void loadGames\(\);/);
  });
});

describe('交换日记', () => {
  it('生成回来时只在还停在同一角色同一篇时刷新界面', () => {
    const exchange = between(read('apps/JournalApp.tsx'), 'const handleExchange = async', 'const handleArchiveDiary');
    expect(exchange).toContain('const stillOnSameChar = selectedCharIdRef.current === selectedChar.id;');
    expect(exchange).toMatch(/if \(stillOnSameChar && currentEntryIdRef\.current === currentEntry\.id\) \{\s*setCurrentEntry\(synced\);/);
    expect(exchange).toContain('if (stillOnSameChar) await loadDiaries(selectedChar.id);');
  });
});

describe('自习室答疑', () => {
  it('答疑进行中不重复发送', () => {
    const source = read('apps/StudyApp.tsx');
    const ask = between(source, 'const handleAskQuestion = async', 'const handleFinishChapter');
    expect(ask.indexOf('if (askingRef.current) return;')).toBeLessThan(ask.indexOf('fetch('));
    expect(ask).toMatch(/finally \{\s*askingRef\.current = false;/);
    expect(source).toContain('onClick={handleAskQuestion} disabled={isAnswering}');
  });
});

describe('通话', () => {
  it('从点发送到进入 connecting 之间上锁，连点不会存出两条用户消息', () => {
    const source = read('apps/CallApp.tsx');
    const handler = between(source, 'const handleTurn = async', 'const runTurn = async');
    expect(handler).toContain('if (turnStartingRef.current) return;');
    expect(handler).toMatch(/finally \{\s*turnStartingRef\.current = false;/);
    const turn = between(source, 'const runTurn = async', 'const sendingBusy');
    expect(turn.indexOf("setCallState('connecting');\n    turnStartingRef.current = false;")).toBeGreaterThan(turn.indexOf('await DB.saveMessage('));
  });
});

describe('见面语音', () => {
  it('卸载或换角色时回收缓存里的 blob: 地址，合成晚到的也回收', () => {
    const source = read('components/date/DateSession.tsx');
    const cleanup = between(source, 'useEffect(() => () => {\n        dateVoiceGenerationRef.current += 1;', '}, [char.id]);');
    expect(cleanup).toContain('Object.values(voiceCacheRef.current).forEach(speech => revokeOwnedVoiceUrl(speech.url));');
    expect(source).toContain("const revokeOwnedVoiceUrl = (url: string) => { if (url.startsWith('blob:')) URL.revokeObjectURL(url); };");
    expect(between(source, 'const speakDateText = async', '// GAL mode')).toMatch(/if \(voiceCache !== voiceCacheRef\.current\) \{\s*revokeOwnedVoiceUrl\(url\);/);
  });
});
