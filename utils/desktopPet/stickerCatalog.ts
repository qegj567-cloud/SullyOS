export const firstReactions=[
    {pose:'reaction-sleepy',name:'困了',frames:60,start:34},
    {pose:'reaction-huh',name:'疑惑',frames:30,start:8},
    {pose:'reaction-panic',name:'坏事了',frames:40,start:16},
    {pose:'reaction-melon',name:'吃瓜',frames:40,start:12},
    {pose:'reaction-weep',name:'哭哭',frames:40,start:12},
    {pose:'reaction-heart',name:'画爱心',frames:40,start:24},
    {pose:'reaction-night',name:'晚安',frames:40,start:24},
    {pose:'reaction-morning',name:'早安',frames:40,start:8},
    {pose:'reaction-meal',name:'吃饭',frames:30,start:11},
    {pose:'reaction-cake',name:'吃甜品',frames:40,start:27},
] as const;
export const moreReactions=[
    {pose:'reaction-peek',name:'探头围观',frames:40,start:18},
    {pose:'reaction-slam',name:'气到拍桌',frames:40,start:14},
    {pose:'reaction-sneak',name:'偷偷开溜',frames:40,start:17},
    {pose:'reaction-cover',name:'捂脸偷看',frames:40,start:23},
    {pose:'reaction-bump',name:'头上起包',frames:40,start:15},
    {pose:'reaction-yes',name:'举牌·对',frames:40,start:17},
    {pose:'reaction-no',name:'举牌·错',frames:40,start:14},
    {pose:'reaction-ghost',name:'灵魂出窍',frames:40,start:24},
    {pose:'reaction-dizzy',name:'晕头转向',frames:40,start:9},
    {pose:'reaction-surrender',name:'我投降',frames:40,start:15},
    {pose:'reaction-please',name:'拜托拜托',frames:40,start:18},
    {pose:'reaction-plush',name:'抱着玩偶',frames:40,start:22},
    {pose:'reaction-kiss',name:'飞吻',frames:40,start:24},
    {pose:'reaction-stars',name:'星星眼',frames:40,start:21},
    {pose:'reaction-confetti',name:'撒花庆祝',frames:40,start:17},
    {pose:'reaction-salute',name:'收到长官',frames:40,start:16},
    {pose:'reaction-clap',name:'给你鼓掌',frames:40,start:23},
    {pose:'reaction-typing',name:'疯狂打字',frames:40,start:16},
    {pose:'reaction-flower',name:'送你小花',frames:40,start:22},
    {pose:'reaction-cheer',name:'为你打call',frames:40,start:25},
    {pose:'reaction-phone',name:'玩手机',frames:40,start:16},
    {pose:'reaction-game',name:'打游戏',frames:40,start:12},
] as const;
export const thirdReactions=[
    {pose:'reaction-tv',name:'看电视',frames:40,start:15},
    {pose:'reaction-karaoke',name:'K歌',frames:40,start:16},
    {pose:'reaction-listen',name:'听歌',frames:40,start:13},
    {pose:'reaction-burger',name:'吃麦麦',frames:40,start:14},
    {pose:'reaction-fifty',name:'V我50',frames:40,start:16},
    {pose:'reaction-go',name:'加油！',frames:40,start:10},
    {pose:'reaction-breakdown',name:'崩溃',frames:40,start:11},
    {pose:'reaction-thanks',name:'谢谢',frames:40,start:18},
    {pose:'reaction-mercy',name:'求饶',frames:40,start:12},
    {pose:'reaction-cheers',name:'喝酒',frames:40,start:15},
    {pose:'reaction-grass',name:'我草',frames:40,start:11},
    {pose:'reaction-hug',name:'抱抱！',frames:40,start:18},
    {pose:'reaction-eavesdrop',name:'偷听',frames:40,start:16},
    {pose:'reaction-anxious',name:'焦虑',frames:40,start:17},
    {pose:'reaction-read',name:'读书',frames:40,start:19},
    {pose:'reaction-hungry',name:'饿了',frames:40,start:16},
    {pose:'reaction-tea',name:'递奶茶',frames:40,start:17},
    {pose:'reaction-photo',name:'拍照留念',frames:40,start:14},
    {pose:'reaction-offwork',name:'下班啦',frames:40,start:19},
    {pose:'reaction-drained',name:'没电了',frames:40,start:23},
    {pose:'reaction-coffee',name:'喝咖啡',frames:40,start:9},
    {pose:'reaction-chatter',name:'喋喋不休',frames:40,start:26},
    {pose:'reaction-ponder',name:'思考',frames:40,start:21},
    {pose:'reaction-loading',name:'加载中',frames:40,start:4},
] as const;
export const reactions=[...firstReactions,...moreReactions,...thirdReactions] as const;
// The motion renderers depend on the original indices. Only regroup references for display.
type Reaction = typeof reactions[number];
const byPose = new Map(reactions.map(scene => [scene.pose, scene] as const));
function category(label:string, ...poses:Reaction['pose'][]) {
    return {label, scenes:poses.map(pose=>byPose.get(pose)!)};
}
export const stickerGroups: {label:string; scenes:readonly Reaction[]}[] = [
    category('心情', 'reaction-huh', 'reaction-panic', 'reaction-weep', 'reaction-slam', 'reaction-bump', 'reaction-ghost', 'reaction-dizzy', 'reaction-stars', 'reaction-grass', 'reaction-anxious', 'reaction-breakdown'),
    category('聊天', 'reaction-chatter', 'reaction-peek', 'reaction-cover', 'reaction-eavesdrop', 'reaction-yes', 'reaction-no', 'reaction-salute', 'reaction-surrender', 'reaction-sneak', 'reaction-melon'),
    category('贴贴', 'reaction-hug', 'reaction-kiss', 'reaction-heart', 'reaction-plush', 'reaction-flower', 'reaction-thanks', 'reaction-please', 'reaction-mercy'),
    category('打气', 'reaction-go', 'reaction-clap', 'reaction-cheer', 'reaction-confetti'),
    category('日常', 'reaction-morning', 'reaction-sleepy', 'reaction-night', 'reaction-offwork', 'reaction-drained', 'reaction-typing', 'reaction-read', 'reaction-ponder', 'reaction-loading'),
    category('吃喝', 'reaction-meal', 'reaction-cake', 'reaction-burger', 'reaction-fifty', 'reaction-cheers', 'reaction-hungry', 'reaction-tea', 'reaction-coffee'),
    category('娱乐', 'reaction-phone', 'reaction-game', 'reaction-tv', 'reaction-karaoke', 'reaction-listen', 'reaction-photo'),
];
export const chatSize=160;
export const gifSize=240;
export const exportSize=400;
