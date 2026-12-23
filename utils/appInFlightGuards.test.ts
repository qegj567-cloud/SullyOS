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

describe('交换日记', () => {
  it('生成回来时只在还停在同一角色同一篇时刷新界面', () => {
    const exchange = between(read('apps/JournalApp.tsx'), 'const handleExchange = async', 'const handleArchiveDiary');
    expect(exchange).toContain('const stillOnSameChar = selectedCharIdRef.current === selectedChar.id;');
    expect(exchange).toContain("if (written && stillOnSameChar && currentEntryIdRef.current === currentEntry.id) setActiveTab('char');");
    // 内容由 onSettled 刷新：只认当前打开的那位角色、那一篇
    const reload = between(read('apps/JournalApp.tsx'), 'const reloadOpenDiary = async', 'const handleCharSelect');
    expect(reload).toContain('const charId = selectedCharIdRef.current;');
    expect(reload).toContain('item.id === currentEntryIdRef.current');
    expect(reload).toContain('setCurrentEntry(prev => prev?.id === latest.id');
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
