import {renderCollaborationBeautySample} from '../../features/collaboration/CollaborationBeautySample';
import {resolveChatInputCss} from '../../utils/chatInputCssCompatibility';
import {avatarFrameLayer,readAvatarFrameSlots} from '../../utils/avatarFrameTarget';
import JournalThemeArtwork from '../journal/JournalThemeArtwork';
import {meetingAppearance, MEETING_READING_CSS, meetingCustomCss, storyComposerAppearance, STORY_TEXT_SIZE_CSS} from '../../utils/meetingAppearance';
import {StoryComposer} from '../date/story/StoryComposer';
import composerCss from '../date/story/storyComposer.css?raw';
import {resolveJournalAppearanceCss,JOURNAL_APPEARANCE_SAFETY_CSS} from '../../utils/journalAppearance';
import {ScheduleCardView} from '../schedule/ScheduleCard';
import React from 'react';
import type {DecorationPreviewState} from '../../utils/decorationPreviewInteraction';
import {renderToStaticMarkup} from 'react-dom/server';
import MessageItem,{ThinkingChainBlock} from './MessageItem';
import type {DecorationThumbnailPart} from '../../utils/decorationPreviewScenes';
import ChatCharacterProfile from './ChatCharacterProfile';
import profileCss from './ChatCharacterProfile.css?raw';
import ChatHeaderShell from './ChatHeaderShell';
import ChatInputArea from './ChatInputArea';
import {PRESET_THEMES} from './ChatConstants';
import ScheduleChangeNotice from './ScheduleChangeNotice';
import {validateDecoration} from '../../utils/chatDecoration';
import {buildChatFineTuneCss} from '../../utils/chatFineTuneCss';
import {computeTimeSegmentStarts} from '../../utils/chatMessageGrouping';
import {CHAT_PREVIEW_SCENES} from '../../utils/chatPreviewFixtures';
import {BEAUTY_PREVIEW_AVATAR} from '../../utils/beautyPreviewAssets';
import type {CharacterBuff,CharacterProfile} from '../../types';
import baseCss from './chatPreview.generated.css?inline';
import noticeCompatCss from './ChatNoticeCompat.css?inline';
import inputIconCss from './chatInputIcon.css?inline';
import cardCss from './ChatCardSurface.css?inline';
import friendNoteCss from './friendFeedNote.css?inline';
import friendShareCss from './friendFeedShareCard.css?inline';
import contractCardCss from './ContractCardMessage.css?inline';
import qixiCss from './QixiEventCard.css?inline';
import christmasCss from './ChristmasEventCard.css?inline';
import sarCss from '../sar/sar-speech.css?inline';
import {formatAmsgToolTrace} from '../../utils/amsgToolTrace';

const noop=()=>{};
// Fictional fixture states only; never read or update a real character's emotions.
const previewBuffs:CharacterBuff[]=[
 {id:'preview-calm',name:'preview_calm',label:'安心',description:'一起待在店里，心慢慢静了下来。',emoji:'🍃',color:'#059669',intensity:2},
 {id:'preview-anticipation',name:'preview_anticipation',label:'期待见面',description:'想在下次见面时，把刚读完的书带给你。',emoji:'✨',color:'#d97706',intensity:2},
];
const defaultBubble=PRESET_THEMES.default;

/** Static rendering intentionally never mounts effects or binds actual message actions. */
export function renderChatDecorationSample(value:unknown,sceneId:string,thumbnailPart?:DecorationThumbnailPart,state:DecorationPreviewState={}) {
 const p=validateDecoration(value).parts,l=p.layout||{};
 if(thumbnailPart==='profile'||sceneId.startsWith('profile-')){
  const tab=sceneId==='profile-settings'?'设定':sceneId==='profile-schedule'?'日程':'当前';
  const character={id:'profile-preview',name:'林遥',avatar:BEAUTY_PREVIEW_AVATAR,description:'旧书店的朋友',scheduleFeatureEnabled:true,emotionConfig:{enabled:true},activeBuffs:previewBuffs} as CharacterProfile;
  const schedule={id:'preview',charId:character.id,date:'2026-09-26',generatedAt:0,slots:[{startTime:'09:00',activity:'整理书架',innerThought:'把靠窗的位置留给你。'},{startTime:'14:00',activity:'河边散步'}]};
  const markup=renderToStaticMarkup(<ChatCharacterProfile preview character={character} schedule={schedule} initialTab={tab} onClose={noop} onSchedule={noop} onPlayTheater={noop} onMemory={noop}/>);
  return {markup,css:baseCss+'\n'+profileCss+'\n.beauty-preview-body{display:grid;place-items:center;width:360px;height:'+ (thumbnailPart?'360':'600')+'px;background:#e8e5eb}.beauty-preview-body .chat-profile-dialog{position:relative;inset:auto;max-height:95%}\n'+(p.profile?.customCss||'')};
 }
 if(p.collaboration)return renderCollaborationBeautySample(p.collaboration,!!thumbnailPart);
 if(p.date||p.story){
  const style=meetingAppearance(p.date||p.story);
  const composer=p.story?storyComposerAppearance(p.story):null;
  const markup=renderToStaticMarkup(p.story ? <main className="meeting-reading flex flex-col" data-reading-preset={style.id} style={{height:thumbnailPart?360:600}}>
    <header className="meeting-story-header border-b"><div className="meeting-story-summary flex flex-col px-5 py-3">
      <strong className="meeting-story-label">你 · 角色：林遥</strong>
      <span className="meeting-story-meta">虚构剧场 · 共 1 层 · 1 层未归档</span>
    </div></header>
    <div className="meeting-reading-page flex-1 min-h-0 overflow-hidden px-5 py-4"><div className="meeting-prose"><p>窗边的灯亮了，书页上留下了一小片暖色。</p><p>“今天读到哪里了？”</p></div></div>
    <footer className={composer?.game ? 'meeting-story-footer meeting-story-v2 px-3 py-3' + (style.id==='night'?' story-theme-dark':'') : 'meeting-story-footer border-t px-4 py-3'}>
      <div className="mx-auto max-w-2xl">
        {!composer?.game && <div className="meeting-story-note mb-2 rounded-2xl border px-3 py-2"><strong className="meeting-story-label block">这轮关系备注 · 可选</strong><span className="meeting-story-meta">先选择角色，再分别填写你对 TA 的变化</span></div>}
        <StoryComposer game={!!composer?.game} speaker="你" value="" canStart onChange={noop} onSubmit={noop} onPreset={noop} note={{open:false,count:0,toggle:noop}} />
      </div>
    </footer>
  </main> : <main className="meeting-reading" data-reading-preset={style.id}>
    <div className="meeting-reading-page" style={{height:thumbnailPart?360:600,padding:'28px 24px',overflow:'hidden'}}>
      <header style={{fontSize:11,opacity:.55,letterSpacing:3,marginBottom:32}}>见面 · {style.name}</header>
      <div className="meeting-prose"><p>窗边的灯亮了，书页上留下了一小片暖色。</p><p>“今天读到哪里了？”</p><p>他把书签夹好，往旁边挪了挪杯子。窗外的雨渐渐停了，只有屋檐还偶尔落下一滴水。</p><p>“刚好到这里。你呢？”</p></div>
    </div>
  </main>);
  return {markup,css:baseCss+STORY_TEXT_SIZE_CSS+'\n'+(composer?.game?composerCss:'')+MEETING_READING_CSS+'\n'+(composer?.customCss??meetingCustomCss(p.date))};
 }
 if(thumbnailPart==='journal'||sceneId==='journal-app'){
  const preset=p.journal?.preset||'original';
  const markup=renderToStaticMarkup(<main className={`sully-journal-root sully-journal-select h-full w-full bg-amber-50 flex flex-col font-light${preset==='original'?'':` sully-journal-designed sully-journal-theme-${preset}`}`}><JournalThemeArtwork preset={preset} scene="select"/><header className="sully-journal-header border-b border-amber-100 bg-amber-50/80 relative z-20"><div className="h-12 px-6 flex items-center justify-between"><span className="sully-journal-back">‹</span><b className="sully-journal-header-title text-amber-900">选择日记本</b><span>⋯</span></div></header><div className="sully-journal-notebook-grid p-6 grid grid-cols-2 gap-5 overflow-y-auto">{['示例角色','另一本日记'].map(name=><div key={name} className="sully-journal-notebook aspect-[3/4] bg-white rounded-r-2xl rounded-l-md border-l-4 border-l-amber-800 shadow-lg p-4 flex flex-col items-center justify-center gap-3 relative overflow-hidden"><div className="sully-journal-notebook-avatar w-16 h-16 rounded-full border border-amber-100 bg-amber-50"><img src={BEAUTY_PREVIEW_AVATAR} className="w-full h-full rounded-full object-cover" alt="示例头像"/></div><b className="sully-journal-notebook-name text-amber-900 text-sm">{name}</b><span className="sully-journal-notebook-label text-[9px] text-amber-600">JOURNAL</span></div>)}</div></main>);
  return {markup,css:`${baseCss}\n.beauty-preview-body{width:360px;height:${thumbnailPart?360:600}px;font:14px/1.5 system-ui;--app-font:system-ui;--chrome-top:0px}.sully-journal-root{position:relative;overflow:hidden}\n${resolveJournalAppearanceCss(p.journal)}\n${JOURNAL_APPEARANCE_SAFETY_CSS}`};
 }
 if(thumbnailPart==='schedule' ||sceneId==='schedule-card'){
  const schedule={id:'preview',charId:'preview',date:'2026-09-27',generatedAt:0,slots:[{startTime:'08:00',activity:'慢慢吃一顿早餐',description:'留一点时间给自己。',emoji:'☕'},{startTime:'10:00',activity:'去街角的书店',description:'挑一本喜欢的书，再写下今天的小计划。',emoji:'📖'},{startTime:'18:00',activity:'一起散步',description:'沿着熟悉的小路走走。',emoji:'🌿'}]};
  const markup=renderToStaticMarkup(<div style={{padding:16}}><ScheduleCardView schedule={schedule as any} character={{id:'preview',name:'示例角色',avatar:BEAUTY_PREVIEW_AVATAR} as any} theme={{hue:260,scheduleCardAppearance:p.schedule} as any} previewNow={new Date(2026,8,27,10,30)} compact={!!thumbnailPart}/></div>);
  return {markup,css:`${baseCss}\n.beauty-preview-body{width:360px;height:${thumbnailPart?360:600}px;overflow:auto;scrollbar-width:none;background:#f4f2f5;font:14px/1.5 system-ui;--app-font:system-ui;--safe-top:0px}\n${p.schedule?.customCss||''}`};
 }
 const scene=CHAT_PREVIEW_SCENES.find(item=>item.id===sceneId)||CHAT_PREVIEW_SCENES[0];
  const messages=scene.messages.flatMap(message=>{const status=state.transfers?.[message.id];if(!status||message.type!=='transfer'||message.metadata?.receipt)return [message];return [{...message,metadata:{...message.metadata,status}},{...message,id:-message.id,role:'user' as const,metadata:{amount:message.metadata?.amount,receipt:status}}];});
  const timeSegmentStarts=computeTimeSegmentStarts(messages,l.chatTimestampPosition==='below_avatar');
  const previewTimestampNow=new Date(1790386860000);
  const cssSlots=readAvatarFrameSlots(p.css||'');
  const hasUserFrame=Boolean(cssSlots.shared||cssSlots.user||p.bubbles?.user.avatarDecoration);
  const hasAiFrame=Boolean(cssSlots.shared||cssSlots.ai||p.bubbles?.ai.avatarDecoration);
  const sameSharedOnly=Boolean(cssSlots.shared&&!cssSlots.coupled&&!p.bubbles?.user.avatarDecoration&&!p.bubbles?.ai.avatarDecoration)
   ||Boolean(!cssSlots.shared&&!cssSlots.user&&!cssSlots.ai&&p.bubbles?.user.avatarDecoration&&p.bubbles.user.avatarDecoration===p.bubbles?.ai.avatarDecoration);
  const splitAvatar=hasUserFrame&&hasAiFrame&&!sameSharedOnly;
  const singleAvatarSide=hasUserFrame&&!hasAiFrame?'user':'ai';
 const markup=renderToStaticMarkup(thumbnailPart?<main className={`sully-chat-root sample-chat sample-part sample-part-${thumbnailPart}`}>
  {thumbnailPart==='avatar'&&(splitAvatar?<div className="sample-avatar sample-avatar-pair" style={{display:'flex',alignItems:'center',justifyContent:'center',gap:28}}>{(['ai','user'] as const).map(side=><div key={side} className={`sully-chat-message sully-chat-message-${side}`}><span className="sully-chat-avatar-wrap" style={{position:'relative',display:'block',width:84,height:84}}><img className="sully-chat-message-avatar-img" src={BEAUTY_PREVIEW_AVATAR} alt="示例头像" style={{width:'100%',height:'100%',borderRadius:'50%'}}/>{p.bubbles?.[side].avatarDecoration&&<img className="sully-chat-avatar-frame" src={p.bubbles[side].avatarDecoration} alt="" style={{position:'absolute',inset:0,width:'100%',height:'100%',objectFit:'contain'}}/>}</span></div>)}</div>:<div className={`sample-avatar sully-chat-message sully-chat-message-${singleAvatarSide}`}><span className="sully-chat-avatar-wrap" style={{position:'relative',display:'block',width:100,height:100,margin:'auto'}}><img className="sully-chat-message-avatar-img" src={BEAUTY_PREVIEW_AVATAR} alt="示例头像" style={{width:'100%',height:'100%',borderRadius:'50%'}}/>{p.bubbles?.[singleAvatarSide].avatarDecoration&&<img className="sully-chat-avatar-frame" src={p.bubbles[singleAvatarSide].avatarDecoration} alt="" style={{position:'absolute',inset:0,width:'100%',height:'100%',objectFit:'contain'}}/>}</span></div>)}
  {thumbnailPart==='psyche'&&<div className="sample-psyche"><ThinkingChainBlock chain="听到开门的声音，忽然想把刚才看到的那朵云也分享给你。" styleId={p.psyche?.styleId} customColors={p.psyche?.customColors}/></div>}
  {thumbnailPart==='bubbles'&&<div className="sully-chat-messages sample-bubbles">{CHAT_PREVIEW_SCENES.find(item=>item.id==='conversation')!.messages.map((message,index)=><MessageItem key={message.id} msg={message} activeTheme={p.bubbles||defaultBubble} isFirstInGroup={index%2===0} isLastInGroup={index%2===1} charAvatar={BEAUTY_PREVIEW_AVATAR} userAvatar={BEAUTY_PREVIEW_AVATAR} charName="示例角色" onLongPress={noop} onReply={noop} selectionMode={false} isSelected={false} onToggleSelect={noop} showTimestamp="never" suppressEntranceAnimation/>)}</div>}
 </main>:<main className="sully-chat-root sample-chat">
  <ChatHeaderShell selectionMode={false} selectedCount={0} onCancelSelection={noop} activeCharacter={{id:'whitebox-preview',name:'示例角色',avatar:BEAUTY_PREVIEW_AVATAR,activeBuffs:previewBuffs}} isTyping={false} isSummarizing={false} lastTokenUsage={1200} statusText="在线" onClose={noop} onTriggerAI={noop} onShowCharsPanel={noop} hideBuffs={l.chatHideHeaderBuffs??false} headerStyle={l.chatHeaderStyle} avatarShape={l.chatAvatarShape} headerAlign={l.chatHeaderAlign} headerDensity={l.chatHeaderDensity} statusStyle={l.chatStatusStyle} chromeStyle={l.chatChromeStyle}/>
  <div className="sully-chat-messages sample-messages">
   {(scene.id==='schedule'||scene.id==='all') && <ScheduleChangeNotice onDone={noop} detail={{eventId:'preview',charId:'whitebox-preview',date:'2026-09-26',schedule:{} as any,changes:[{startTime:'18:00',before:'整理房间',after:'一起散步'},{startTime:'20:00',before:'看书',after:'一起看电影'}]}}/>}
   {messages.map((message,index)=><div key={message.id} data-preview-message={message.id} style={{display:"contents"}}><MessageItem msg={message} isFirstInGroup={index===0||messages[index-1].role!==message.role} isLastInGroup={index===messages.length-1||messages[index+1].role!==message.role} activeTheme={p.bubbles||defaultBubble} charAvatar={BEAUTY_PREVIEW_AVATAR} userAvatar={BEAUTY_PREVIEW_AVATAR} charName="示例角色" onLongPress={noop} onReply={noop} selectionMode={false} isSelected={false} onToggleSelect={noop} avatarShape={l.chatAvatarShape} avatarSize={l.chatAvatarSize} avatarMode={l.chatAvatarMode} bubbleVariant={l.chatBubbleStyle} messageSpacing={l.chatMessageSpacing} showTimestamp={l.chatShowTimestamp} timestampPosition={l.chatTimestampPosition} avatarPlacement={l.chatAvatarPlacement} startsTimeSegment={timeSegmentStarts[index]} timestampNow={previewTimestampNow} toolTrace={l.chatHideToolTrace?undefined:formatAmsgToolTrace(message.metadata?.amsgToolTrace)||undefined} moduleAlign={l.chatModuleAlign} suppressEntranceAnimation thinkingChainOptions={p.psyche} previewExpanded={state.psyche?.[message.id]??scene.expanded} previewTransferOpen={state.transferOpen===String(message.id)} onResolveTransfer={noop} voiceData={scene.voicePlaying?{url:'data:audio/wav;base64,',originalText:'晚安，明天见。',spokenText:'晚安，明天见。'}:undefined} voiceLoading={scene.voiceLoading} isVoicePlaying={scene.voicePlaying} translationEnabled translationExpanded/></div>) }
  </div>
  <ChatInputArea onToggleVoice={noop} input="" setInput={noop} isTyping={false} selectionMode={false} showPanel={state.panel?"actions":"none"} previewActionsPage={state.actionsPage} setShowPanel={noop} onSend={noop} onDeleteSelected={noop} selectedCount={0} emojis={[]} onPanelAction={noop} onImageSelect={noop} isSummarizing={false} onReroll={noop} canReroll={false} inputStyle={l.chatInputStyle} sendButtonStyle={l.chatSendButtonStyle} chromeStyle={l.chatChromeStyle}/>
 </main>);
 const background=p.background?.image?`url(${JSON.stringify(p.background.image)}) center/cover`:'#f4f2f5';
 return {markup,css:`${baseCss}\n${cardCss}\n${contractCardCss}\n${qixiCss}\n${christmasCss}\n${sarCss}\n${noticeCompatCss}
 ${messages.some(m=>m.type==='friend_feed_card') ? friendNoteCss : ''}
 ${messages.some(m=>m.type==='friend_feed_share_card') ? friendShareCss : ''}
 ${inputIconCss}
 .beauty-preview-body{width:360px;height:600px;font:14px/1.6 system-ui;--app-font:system-ui;--safe-top:0px;--chrome-top:0px;--safe-bottom:0px;--primary-hue:265;--primary-sat:30%;--primary-lightness:60%;--primary-fill:#8467ad;--primary-fill-focus:#6f5298;--on-primary:#ffffff;--primary-text:#7757a2;}
 .sample-chat{height:600px;display:flex;flex-direction:column;background:${background};overflow:hidden;position:relative;color:#38323e}
 .sample-messages{flex:1;min-height:0;overflow-y:auto;overflow-x:hidden;padding:16px 0 28px}
 .sample-chat .sully-schedule-change{transform:translateX(-50%)}
 ${scene.id==='all'?'.sample-chat .sully-schedule-change{position:relative;left:auto;top:auto;transform:none;margin:0 auto 16px}':''}
 ${buildChatFineTuneCss(l)}
 .sample-chat{--sully-emoji-size:${{small:96,medium:128,large:160}[l.chatEmojiSize||'small']}px}
 ${p.psyche?.customCss||''}
 ${resolveChatInputCss(p.css||'')}
 ${resolveChatInputCss(p.bubbles?.customCss||'')}
 ${avatarFrameLayer(p.css||'')}
 .sample-chat .sample-messages,.sample-chat .no-scrollbar{scrollbar-width:none!important;-ms-overflow-style:none}
 .sample-chat .sample-messages::-webkit-scrollbar,.sample-chat .no-scrollbar::-webkit-scrollbar{display:none!important;width:0;height:0}
 ${thumbnailPart?`.beauty-preview-body,.sample-chat.sample-part{height:${thumbnailPart==='psyche'?180:360}px}.sample-chat.sample-part{justify-content:center}.sample-psyche{width:calc(100% - 40px);margin:auto}.sample-bubbles{width:100%;padding:20px 0}.sample-part-psyche,.sample-part-bubbles{background:#f5f4f7}.sample-part .sully-chat-message-content{margin-left:0!important;margin-right:0!important;max-width:86%}.sample-part .sully-chat-message-avatar-slot{display:none}`:''}
 `};
}
