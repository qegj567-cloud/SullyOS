export interface CallPreferences {
  characterInitiative: boolean;
  voiceAutoPlay: boolean;
  /** 通话进行中长时间无人说话时，是否允许角色主动接话。显式按需开启。 */
  idleNudgeEnabled: boolean;
  /** 角色资料页没单独设置的角色，能不能主动来电（docs/character-invites.md）。 */
  proactiveCallDefault: boolean;
}

export const CALL_PREFERENCES_KEY = 'sully-call-preferences-v1';

export const DEFAULT_CALL_PREFERENCES: CallPreferences = {
  characterInitiative: true,
  voiceAutoPlay: true,
  idleNudgeEnabled: false,
  proactiveCallDefault: false,
};

export const parseCallPreferences = (raw: string | null | undefined): CallPreferences => {
  if (!raw) return { ...DEFAULT_CALL_PREFERENCES };
  try {
    const parsed = JSON.parse(raw) as Partial<CallPreferences> | null;
    return {
      characterInitiative: parsed?.characterInitiative !== false,
      voiceAutoPlay: parsed?.voiceAutoPlay !== false,
      idleNudgeEnabled: parsed?.idleNudgeEnabled === true,
      proactiveCallDefault: parsed?.proactiveCallDefault === true,
    };
  } catch {
    return { ...DEFAULT_CALL_PREFERENCES };
  }
};

export const loadCallPreferences = (): CallPreferences => {
  try {
    return parseCallPreferences(localStorage.getItem(CALL_PREFERENCES_KEY));
  } catch {
    return { ...DEFAULT_CALL_PREFERENCES };
  }
};

/** 「默认允许主动来电」变了。云端快照里烤着教角色打电话的那段，要跟着重传（amsgStateSync）。 */
export const PROACTIVE_CALL_DEFAULT_CHANGED_EVENT = 'sully-proactive-call-default-changed';

export const saveCallPreferences = (preferences: CallPreferences): void => {
  try {
    const defaultChanged = loadCallPreferences().proactiveCallDefault !== preferences.proactiveCallDefault;
    localStorage.setItem(CALL_PREFERENCES_KEY, JSON.stringify(preferences));
    if (defaultChanged) window.dispatchEvent(new Event(PROACTIVE_CALL_DEFAULT_CHANGED_EVENT));
  } catch {
    // Safari private mode and embedded WebViews may reject localStorage writes.
  }
};
