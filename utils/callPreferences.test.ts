import { describe, expect, it } from 'vitest';
import { DEFAULT_CALL_PREFERENCES, parseCallPreferences } from './callPreferences';

describe('call preferences', () => {
  it('keeps voice/opening defaults on but makes idle follow-ups opt-in', () => {
    expect(parseCallPreferences(null)).toEqual(DEFAULT_CALL_PREFERENCES);
    expect(parseCallPreferences('{broken')).toEqual(DEFAULT_CALL_PREFERENCES);
  });

  it('persists every preference independently and migrates old storage safely', () => {
    expect(parseCallPreferences(JSON.stringify({ characterInitiative: false }))).toEqual({
      characterInitiative: false,
      voiceAutoPlay: true,
      idleNudgeEnabled: false,
      proactiveCallDefault: false,
    });
    expect(parseCallPreferences(JSON.stringify({ voiceAutoPlay: false }))).toEqual({
      characterInitiative: true,
      voiceAutoPlay: false,
      idleNudgeEnabled: false,
      proactiveCallDefault: false,
    });
    expect(parseCallPreferences(JSON.stringify({ idleNudgeEnabled: true }))).toEqual({
      characterInitiative: true,
      voiceAutoPlay: true,
      idleNudgeEnabled: true,
      proactiveCallDefault: false,
    });
    expect(parseCallPreferences(JSON.stringify({ proactiveCallDefault: true }))).toEqual({ ...DEFAULT_CALL_PREFERENCES, proactiveCallDefault: true });
  });
});
