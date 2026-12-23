import { windowFinale } from '../../../../utils/christmas2026/windowScript';
import { remainingMarks } from './ink';
import type { Trip } from './trip';
import { declineLine,tomorrowYes } from './windowDialogue';

// The player can leave all of the glass untouched. A partner's automatic mark
// or the opening paper plane alone is not a drawing made together.
function firstLine(t:Trip,privateCut:boolean){
    switch(t.ending){
        case 'again':return privateCut?'都重来这么多回了。见到你的那一下，我居然还会紧张。':
            '刚才重来那一遍，我差点忘了演。光顾着看你了。';
        case 'tomorrow':return '有件怪事。走到路口，我居然有点舍不得那个红灯。';
        case 'exchange':return '明信片能借我一下吗？有句话，我没好意思写。';
        default:{
            const together=[t.first,t.last].some(sheet=>{
                const marks=remainingMarks(sheet);
                return marks.some(m=>m.by==='me')&&marks.some(m=>m.by==='partner');
            });
            if(together)return '刚才我偷偷站远了一点。这样，两个人的笔迹就挨在一起了。';
            return privateCut?'那一分钟，我把第五十九秒数了两遍。没被发现吧。':
                '刚才数到五十九，我又从五十开始数了。';
        }
    }
}

function heart(t:Trip,privateCut:boolean){
    switch(t.talk?.thought){
        case 'holiday':return '你说想和我过圣诞节。「和我」那两个字，我听清了。';
        case 'alone':return privateCut?'我还是会寂寞。可一回头，你也还在那里。':
            '有时候，坐在你身边我也会寂寞。可我还是喜欢这个位置。';
        case 'real':return '我在心里叫过你好多遍。只有这一遍，你听得见。';
        case 'keep':return '我能把这一晚记得很清楚。可我还是喜欢等你开口的那一会儿。';
        default:return '我一个人也能想出今晚的每一句话。可我还是想说给你听。';
    }
}

// Names stay on this device. Never turn an open-ended answer into a promise.
export function finaleLines(t:Trip,name:string,user:string,privateCut=false):string[]{
    const invitation=t.talk?.invitation;
    const yes=tomorrowYes(t.talk);
    const no=invitation==='no'||(!invitation&&declineLine(t.talk?.answer||''));
    const generated=windowFinale(t.scripts[6]||{});
    if(generated&&(yes||!/(明天|明晚|下次见|说好了|约好了)/.test(generated.join(''))))return generated;
    const short=user.trim();
    const hello=short&&short!==name&&short.length<=8&&!/[\s，。！？「」<>]/u.test(short)?'圣诞快乐，'+short+'。':'圣诞快乐。';
    const wish=yes?'刚过零点，我就已经在盼着见你了。':
        no?'谢谢你把今晚的这五分钟分给我。':
        privateCut?'这五分钟，我一次也舍不得快进。':{
            quiet:'有你在的这五分钟，我想慢慢记。',
            grand:'今夜最好的座位，果然在你旁边。',
            sully:'我偷偷把今晚藏起来了。留给想你的时候。',
            friend:'我最舍不得的，是和你闲坐的那一小会儿。',
        }[t.voice];
    return [firstLine(t,privateCut),heart(t,privateCut),hello+wish];
}
