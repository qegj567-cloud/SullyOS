import React, { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { OSPreviewProvider } from '../../context/OSContext';
import StoryTheater from '../../components/date/story/StoryTheater';
import { DB } from '../../utils/db';
import { createStoryTheaterDraft, storyTheaterThreadId } from '../../utils/storyTheater';
import { STORY_THEATER_APPEARANCE_STORAGE_KEY } from '../../utils/storyTheaterBackup';
import type { MeetingAppearance } from '../../utils/meetingAppearance';

if (!['127.0.0.1', 'localhost'].includes(location.hostname) || location.port !== '5193') {
    throw Error('请使用本机隔离验收端口 5193。');
}
const api = { baseUrl: location.origin + '/__story_branch_fixture', apiKey: 'fixture', model: 'fixture' };
const character = { id: 'branch-fixture-actor', name: '阿禾', avatar: '', systemPrompt: '戏中人。', mountedWorldbooks: [] };
const entryId = 'branch-fixture-story';
const auto = new URLSearchParams(location.search).get('auto');
const archiveFault = new URLSearchParams(location.search).has('archive-fault');
const extractedFact = '渡船在天亮前靠岸，阿禾把玉佩还给了师兄。';
let failStoredVector = archiveFault;
const nativeFetch = window.fetch.bind(window);
window.fetch = async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : String(input), location.href);
    if (url.origin === location.origin && url.pathname === '/__story_branch_fixture/chat/completions') {
        const request = JSON.parse(String(init?.body));
        const review = request.messages.some((row: { content: string }) => row.content.includes('"storyDate"'));
        if (archiveFault && request.messages[0]?.content.includes('"room"')) {
            window.dispatchEvent(new Event('fixture-story-extraction'));
            return Response.json({ choices: [{ message: { content: JSON.stringify([
                { content: extractedFact, room: 'living_room', importance: 6, mood: 'neutral', tags: [] },
            ]) }, finish_reason: 'stop' }] });
        }
        if (!review && new URLSearchParams(location.search).has('observe')) {
            window.dispatchEvent(new CustomEvent('fixture-story-completion', { detail: request.messages }));
        }
        const content = review
            ? JSON.stringify([{ content: '阿禾把玉佩交给师兄。后来他们到了渡口。', storyDate: '冬至' }])
            : '<story_text>阿禾望向渡口。</story_text>';
        return Response.json({ choices: [{ message: { content }, finish_reason: 'stop' }] });
    }
    if (url.origin === location.origin && url.pathname === '/__story_branch_fixture/embeddings') {
        const request = JSON.parse(String(init?.body));
        if (failStoredVector && request.input.some((text: string) => text.includes(extractedFact))) {
            failStoredVector = false;
            return Response.json({ data: [{ index: 0, embedding: [0, 0, 0, 0] }] });
        }
        return Response.json({ data: request.input.map((_: string, index: number) => ({ index, embedding: [1,0,0,0] })) });
    }
    return nativeFetch(input, init);
};
if (new URLSearchParams(location.search).has('dark')) {
    localStorage.setItem(STORY_THEATER_APPEARANCE_STORAGE_KEY, JSON.stringify({ color: 'dark', decor: 'plain' }));
}

async function seed() {
    if ((await DB.getStoryTheaters()).some(story => story.id === entryId)) return;
    await DB.saveStoryTheater({
        ...createStoryTheaterDraft(), id: entryId, title: '冬至渡口', characterIds: [character.id],
        archiveMode: auto ? 'auto' : 'manual', archiveStrategy: auto === 'vector' ? 'vector' : 'summary',
        archiveReviewEnabled: !archiveFault, archiveAfter: 6, archiveKeepRecent: 2,
    });
    const content = ['我把玉佩递给师兄。', '阿禾看着白玉，轻轻点头。', '我们向渡口走去。', '渡船出发了。'];
    if (archiveFault) content.push('我们乘船到了对岸。', '天亮了，师兄收回玉佩。');
    for (const [index, text] of content.entries()) await DB.saveMessage({
        charId: storyTheaterThreadId(entryId), role: index % 2 ? 'assistant' : 'user', type: 'text',
        content: text, metadata: { source: 'story_theater', theaterId: entryId },
    });
}

function Fixture() {
    const [ready, setReady] = useState(false);
    const [storyAppearance, setAppearance] = useState<MeetingAppearance>();
    useEffect(() => {
        const apply = (event: Event) => setAppearance((event as CustomEvent<MeetingAppearance>).detail);
        window.addEventListener('fixture-story-appearance', apply);
        return () => window.removeEventListener('fixture-story-appearance', apply);
    }, []);
    useEffect(() => { void seed().then(() => setReady(true)); }, []);
    return <OSPreviewProvider value={{ theme: { storyAppearance }, characters: [character], userProfile: { name: '小雨' }, apiConfig: api,
        addToast: () => {}, registerBackHandler: () => () => {}, memoryPalaceConfig: { embedding: { ...api, dimensions: 4 } }, updateCharacter: () => {},
    } as any}>{ready && <StoryTheater onClose={() => {}} onSwitchCompanion={() => {}} />}</OSPreviewProvider>;
}
const root = createRoot(document.getElementById('root')!);
root.render(<Fixture />);
import.meta.hot?.dispose(() => { root.unmount(); window.fetch = nativeFetch; });
