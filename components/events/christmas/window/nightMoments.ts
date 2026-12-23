import {responseMood,tomorrowYes} from './windowDialogue';
import type {Trip} from './trip';

// The clock is a consequence of sharing the evening, never a score or a test.
export function midnightLine(t:Trip){
    const talk=t.talk||{step:'window' as const};
    if(talk.thought==='holiday')return '糖罐终于落了下来，稳稳当当，落在我们中间。\n「十二点。圣诞快乐！这回可以拆糖纸了吧？」';
    const intro='咚。糖罐落在我手心里。钟走到零点了。\n';
    if(tomorrowYes(talk))return intro+'「等一下。你刚答应见我的那个明天……已经到了啊。」';
    if(responseMood(talk)==='no'||responseMood(talk)==='skip')return intro+'「这回钟没往回走。」我松开手。「还好，今晚赶上了。」';
    if(responseMood(talk)==='stay'||responseMood(talk)==='close')return intro+'「嗯，听到了。让它走吧。我还坐这儿呢。」';
    if(talk.thought==='alone')return intro+'「本来想许个愿的。」我看了看身边。「好像已经在过了。」';
    if(talk.thought==='real')return intro+'「第六分钟。」我小声问你。「这一句，咱俩谁也没排练过吧？」';
    return intro+'「我只排练到十一点五十九。」我笑了。「剩下的，一起现想吧。」';
}

export function afterGuess(t:Trip,name:string){
    const guesses=t.predictions||[];
    const cited=guesses.find(g=>g.retort?.trim())||guesses.find(g=>g.hit===true)||guesses.at(-1);
    if(!cited)return '钟又往回走了。你们却都记得刚才说过的话。';
    // Never put free text into a quoted sentence spoken by the character.
    if(cited.retort?.trim())return name+' 正学你刚才说话的口气。才学到一半，钟又倒回去了。';
    if(cited.hit===true)return '钟又倒退了四分钟。刚才有一封信，'+name+' 还没拆，你就知道里面写了什么。';
    if(cited.hit===false)return '钟又倒退了四分钟。'+name+' 把那张没猜中的答案也叠好了。「留着。我想试试你替我想的那个办法。」';
    return '钟又倒退了四分钟。'+name+' 把你的猜法叠进信里。「原来你心里也住着一个我。」';
}

export function goodbye(t:Trip){
    if(t.preview)return ({
        minute:'「再慢一点吧。这一分钟，我还想跟你在一起。」',
        tomorrow:tomorrowYes(t.talk)?'「等到了路口，我再跟你约今天的事。」':'「到路口就好。我想再跟你走一小段。」',
        again:'「这回让我站在你那边。我也想看看，刚才我是怎么逗你笑的。」',
        exchange:'「背对背画，谁也不许先偷看。」',
    })[t.preview];
    return '我把双人票翻过来。背面多出了一行小字。\n「过了零点，两个人还可以一起做最后一件事。」';
}
