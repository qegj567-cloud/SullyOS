import { expect, it, vi } from 'vitest';
import { fishSpeech, rememberVoiceCues, scribeSpeech } from './speechCues';
import { speechToneHint } from './companion/doubaoProtocol';
import { ChatPrompts } from './chatPrompts';
import { transcribeAudioWithProvider } from './speechToText';

it('keeps unknown bracketed speech, detaches known cues and anchors them to the cleaned text', () => {
    const parsed = fishSpeech('[高兴] 好呀 [sad] 不过[甲]呢？');
    expect(parsed.text).toBe('好呀 不过[甲]呢？');
    expect(parsed.tones).toEqual([
        {start:0,end:2,emotion:'happy',source:'fish'},
        {start:3,end:parsed.text.length,emotion:'sad',source:'fish'},
    ]);
    expect(scribeSpeech('(laughs) 笑声', [{type:'word',text:'(laughs)'}])).toEqual({text:'(laughs) 笑声',tones:[]});
    const result = scribeSpeech('真的 (laughter) 吗 (music)', [
        {type:'audio_event',text:'(laughter)'}, {type:'audio_event',text:'(music)'},
    ]);
    expect(result.text).toBe('真的 吗');
    expect(speechToneHint(result.tones)).toContain('可能有笑声');
    expect(speechToneHint(result.tones)).not.toContain('开心');
});

it.each(['fishaudio','elevenlabs'] as const)('requests and separates %s events on microphone takes', async provider => {
    const request = vi.spyOn(globalThis,'fetch').mockImplementation(async () => Response.json(
        provider === 'fishaudio' ? {text:'<|speaker:0|> [高兴]你好'} :
            {text:'你好 (laughter)',words:[{type:'audio_event',text:'(laughter)'}]}
    ));
    try {
        const cues = vi.fn();
        const text = await transcribeAudioWithProvider(new Blob(['wav']),provider,'zh-CN',
            {fishAudioApiKey:'sample',elevenLabsApiKey:'sample'},cues);
        expect((request.mock.calls[0][1]?.body as FormData).get('tag_audio_events')).toBe('true');
        expect(text).toBe('你好');
        expect(cues.mock.calls[0][0][0].emotion).toBe(provider === 'fishaudio' ? 'happy' : 'laughter');
    } finally { request.mockRestore(); }
});

it('adds a hint only to the pending original recorded turn, never to quoted history, edits or typed voice', () => {
    const msg = {id:18,charId:'a',role:'user',type:'text',content:'真的',timestamp:10000,metadata:{userVoice:'recorded'}};
    rememberVoiceCues(18,'a','真的',[{start:0,end:2,emotion:'sad'}]);
    const request = (items: any[], pending=true) => JSON.stringify(ChatPrompts.buildMessageHistory(items,20,
        {id:'a',name:'测试'} as any, {name:'我'} as any, [], {protectPendingChatTurn:pending,timeAwarenessEnabled:false}));
    expect(request([msg])).toContain('可能偏难过');
    expect(request([msg],false)).not.toContain('语气参考');
    expect(request([{...msg,content:'修改'}])).not.toContain('语气参考');
    expect(request([{...msg,metadata:{userVoice:'typed'}}])).not.toContain('语气参考');
    expect(request([msg,{...msg,id:19,role:'assistant',timestamp:20000,content:'嗯'}])).not.toContain('语气参考');
    expect(msg.content).toBe('真的');
});
