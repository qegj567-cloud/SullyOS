import type { DecorationPreset } from '../../../utils/chatDecoration';
import styles from './knit.css?raw';

// Keep the hand-drawn originals editable. The wardrobe, trial and share file all
// receive the same self-contained CSS, including when served from a subpath.
const drawings = import.meta.glob<string>('./*.svg', { eager: true, query: '?raw', import: 'default' });
const css = styles.replace(/url\("(\.\/[\w-]+\.svg)"\)/g, (_, file: string) =>
    `url("data:image/svg+xml;base64,${btoa(String.fromCharCode(...new TextEncoder().encode(drawings[file].trim())))}")`);

const name = '黑猫织雪';
const voice = {
    voiceBarBg: '#ffffff',
    voiceBarActiveBg: '#ffeaf2',
    voiceBarBtnColor: '#935874',
    voiceBarWaveColor: '#ba7896',
    voiceBarTextColor: '#6d5462',
};

const snowKnit: DecorationPreset = {
    format: 'sullyos-chat-decoration',
    version: 1,
    name,
    parts: {
        layout: {
            chatAvatarMode: 'every_message', chatAvatarShape: 'circle', chatAvatarSize: 'medium',
            chatAvatarVisibility: 'both', chatAvatarPlacement: 'beside', chatAvatarAlign: 'top',
            chatAvatarOffsetY: 9, chatSnapToEdge: false, chatBubbleIndent: 50,
            chatBubbleStyle: 'flat', chatMessageSpacing: 'default', chatModuleAlign: 'center',
            chatShowTimestamp: 'always', chatTimestampPosition: 'below_avatar',
            chatHeaderStyle: 'default', chatChromeStyle: 'flat', chatHeaderAlign: 'left',
            chatHeaderDensity: 'compact', chatHideHeaderBuffs: false, chatStatusStyle: 'dot',
            chatInputStyle: 'rounded', chatSendButtonStyle: 'circle',
        },
        bubbles: {
            id: 'snow-knit', name, type: 'custom',
            ai: { ...voice, textColor: '#70707e', backgroundColor: '#ffffff', borderRadius: 22, opacity: 1, tailMode: 'every' },
            user: { ...voice, textColor: '#706f7d', backgroundColor: '#fff2f7', borderRadius: 22, opacity: 1, tailMode: 'every' },
        },
        background: { image: null, style: 'plain' },
        psyche: { styleId: 'minimal' },
        css,
    },
};

export default snowKnit;
