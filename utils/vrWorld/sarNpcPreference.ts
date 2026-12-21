/** Shared opt-out gate. Keep progress and assets intact when NPC content is disabled. */
export const SAR_NPC_PREFERENCE_EVENT = 'sar-npc-preference-changed';
/** Keep the user's physical toys intact when hiding NPC-only entries. */
export const isSARNpcCollectible = (id: string) =>
    id === 'aiven-chimera' || id === 'dinosaur-egg' || id === 'halloween-dinosaur' || id === 'christmas-dinosaur';
export function sarNpcContentEnabled(storage?: Pick<Storage, 'getItem'>): boolean {
    try { return JSON.parse((storage || localStorage).getItem('vr_sar_club_state_v1') || 'null')?.npcPreference !== 'hide'; }
    catch { return true; }
}
