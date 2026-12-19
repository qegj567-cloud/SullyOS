module.exports = {
  content: ['./features/collaboration/CollaborationBeautySample.tsx', './apps/Launcher.tsx', './components/launcher/**/*.tsx', './components/os/AppIcon.tsx', './components/os/NowPlayingSquareWidget.tsx', './components/schedule/ScheduleHomeWidget.tsx', './apps/JournalApp.tsx', './components/journal/JournalThemeArtwork.tsx', './components/schedule/ScheduleCard.tsx', './components/chat/**/*.{ts,tsx}', './components/sar/SARSpeechSwitch.tsx', './apps/GroupChat.tsx'],
  theme: {extend:{
    fontFamily:{sans:['var(--app-font, system-ui)','sans-serif']},
    colors:{primary:'hsl(var(--primary-hue), var(--primary-sat), var(--primary-lightness))','primary-focus':'hsl(var(--primary-hue), var(--primary-sat), calc(var(--primary-lightness) - 10%))','primary-light':'hsl(var(--primary-hue), var(--primary-sat), 92%)','primary-fill':'var(--primary-fill)','primary-fill-focus':'var(--primary-fill-focus)','on-primary':'var(--on-primary)','primary-text':'var(--primary-text)',surface:'rgba(255,255,255,.75)','surface-glass':'rgba(255,255,255,.35)'},
    opacity:Object.fromEntries(Array.from({length:101},(_,i)=>[i,String(i/100)])),
  }},
};
