import type { StoryTheaterPreset, StoryTheaterPresetPrompt as Prompt } from '../types';
import {
    BUILTIN_NIGHT_SCREENING_PRESET, duplicateStoryPreset, getStoryPresetPromptGroups,
    isProtectedStoryPrompt, isStoryPresetSectionMarker,
} from './storyTheater';

const textKey = (prompt: Prompt) => {
    const body = prompt.content.trim().replace(/\r\n?/g, '\n');
    return body ? `${prompt.role}\n${body}` : '';
};

/** Only compare against the running package's built-in. Never infer provenance from an editable name. */
export function planStoryPresetMerge(source: StoryTheaterPreset) {
    const base = BUILTIN_NIGHT_SCREENING_PRESET.document;
    const original = source.document;
    const builtin = new Map(base.prompts.map(p => [p.id, p]));
    const conflicts: { current: Prompt; previous: Prompt }[] = [];
    const switches = new Map<string, boolean>();
    const seen = new Set<string>();
    const additions: Prompt[] = [];
    const existingText = new Set(base.prompts.map(textKey).filter(Boolean));
    let duplicates = 0;
    for (const previous of original.prompts) {
        if (isStoryPresetSectionMarker(previous) || isProtectedStoryPrompt(previous)) continue;
        const current = builtin.get(previous.id);
        if (seen.has(previous.id)) { duplicates++; continue; }
        seen.add(previous.id);
        if (!current) {
            const key = textKey(previous);
            if (key && existingText.has(key)) { duplicates++; continue; }
            if (key) existingText.add(key);
            additions.push(previous);
            continue;
        }
        if (isProtectedStoryPrompt(current) || isStoryPresetSectionMarker(current)) continue;
        if (current.enabled !== previous.enabled) switches.set(previous.id, previous.enabled);
        if (current.name !== previous.name || current.role !== previous.role || textKey(current) !== textKey(previous)) {
            conflicts.push({ current, previous });
        } else duplicates++;
    }

    // The maker stores custom groups as pairs of non-sending prompts. Only copy complete pairs.
    const insert = new Set(additions);
    const usedIds = new Set([...builtin.keys(), ...additions.map(p => p.id)]);
    const sections = getStoryPresetPromptGroups(original).filter(group => {
        if (!group.customSectionId) return false;
        const start = original.prompts[group.startIndex];
        const end = original.prompts[group.endIndex];
        if (start.id === end.id || usedIds.has(start.id) || usedIds.has(end.id)) return false;
        usedIds.add(start.id);
        usedIds.add(end.id);
        insert.add(start);
        insert.add(end);
        return true;
    });
    const total = base.prompts.length + insert.size;
    const generationChanged = (Object.keys(base.generation) as Array<keyof typeof base.generation>)
        .some(key => base.generation[key] !== original.generation[key])
        || (base.assistantPrefill || '') !== (original.assistantPrefill || '');

    function merge({ name, keep = new Set<string>(), useSwitches = false, useGeneration = false }: {
        name: string; keep?: Set<string>; useSwitches?: boolean; useGeneration?: boolean;
    }) {
        const copy = duplicateStoryPreset(BUILTIN_NIGHT_SCREENING_PRESET);
        const selected = new Map(conflicts.filter(c => keep.has(c.current.id)).map(c => [c.current.id, c.previous]));
        // Attach additions before the next shared entry, including section ends. Keep the new
        // built-in order even if the old copy moved whole groups around.
        const before = new Map<string, Prompt[]>();
        let anchor = '';
        let inCustomGroup = false;
        for (let i = original.prompts.length - 1; i >= 0; i--) {
            const p = original.prompts[i];
            if (insert.has(p)) {
                // A built-in prompt moved into this group must not split the two delimiters.
                if (p.section) inCustomGroup = p.section.edge === 'end';
                const bucket = before.get(anchor) || [];
                bucket.push(p);
                before.set(anchor, bucket);
            } else if (!inCustomGroup && builtin.has(p.id)) anchor = p.id;
        }
        const prompts: Prompt[] = [];
        const appendBefore = (id: string) => {
            const bucket = before.get(id);
            if (bucket) for (const entry of bucket.reverse()) prompts.push({ ...entry });
        };
        for (const current of base.prompts) {
            appendBefore(current.id);
            const enabled = useSwitches ? switches.get(current.id) ?? current.enabled : current.enabled;
            prompts.push({ ...(selected.get(current.id) || current), enabled });
        }
        appendBefore('');
        const settings = useGeneration ? original : base;
        copy.name = name.trim() || copy.name;
        copy.document = {
            ...copy.document, name: copy.name, prompts,
            generation: { ...settings.generation }, assistantPrefill: settings.assistantPrefill,
        };
        return copy;
    }
    return { conflicts, duplicates, additions, sections, total, switches, generationChanged, merge };
}
