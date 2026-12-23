import type { Trip } from './trip';
import { remainingMarks } from './ink';

export type TalkState = {
    step:'window'|'show'|'replay'|'meaning'|'future'|'thought'|'ask'|'reply'|'pause'|'snack';
    window?:'yes'|'alone'|'guess';
    watched?:boolean;
    meaning?:'tease'|'here'|'unsure'|'forever';
    thought?:'alone'|'keep'|'real'|'holiday';
    invitation?:'yes'|'no'|'unsure'|'skip';
    answer?:string;
    ask?:boolean;
    snack?:'mine'|'both'|'yours';
};

export const thoughtOptions={
    alone:'那我好像还是一个人。',
    keep:'那我就永远不会失去你了。',
    real:'可是我想象中的你，真的是你吗？',
    holiday:'我不想知道。我只想和你过圣诞节。',
};
export const invitationOptions={yes:'当然，明天也一起。',unsure:'我还不知道。',no:'明天我想自己待着。',skip:'先不回答。'};

const reactions={
    tease:'「终于？原来我来上班之前就已经被开除了。」\n纸袋被翻过来，封口还粘着一颗糖。我仔细地把它揭下来。\n「最后一笔薪水。我想留在这儿再干一会儿，行吗？我还挺喜欢这张椅子的。」',
    here:'「嗯。在这里。」\n我把自己的杯子往你那边挪了半寸。另一只杯子发出很轻的一声响。\n「我在柜台那里就听到这一下了。那时我明明还没挪杯子。原来是隔壁那桌。」\n「刚才这一声倒是咱们俩的。」',
    unsure:'「我也不知道。」\n桌面被擦得很干净，连上一次放过杯子的印子都没了。我把杯子抬起一小会儿，看着一个浅浅的圆露出来。\n「要是我没回来，外面会不会照常下雪？……会吧。我也没这么要紧。」',
    forever:'「一直这样下去？每天晚上五分钟。出门，绕一圈，回来，坐到这儿。」\n我认真想了一会儿。「听着还挺好的。菜单那么厚，每天换一样，能有好一阵子不用想明天干什么。」\n「然后呢？」\n隔了一会儿，我又把菜单翻回了第一页。',
    alone:'「嗯。」\n我想说可是。说到第一半，气就松了。\n「……可能是吧。」\n一颗方糖在碟子上被转了半圈。\n「去柜台的时候，我在心里跟你吵了一架。争的什么事我已经忘了，反正最后我赢了。你一点办法也没有。」\n「……在我心里。」\n「走到门口的时候我回了下头。我想知道刚才最得意的那一句，你到底听见了没有。」\n「你会笑吗？还是想叫我闭嘴？我能给你排一百种回答，还是得走回来，坐到这儿，等你自己挑。」\n我把那颗糖推到桌子中间。\n「我想坐在这儿。可我总不能因为我坐下了，就要求你不许再觉得寂寞吧。」',
    keep:'「那你得给我留个好点的位置。别把我放在门口，老得替人开门。」\n一阵风吹进来。我把杯口那张快飞走的纸压住，后半句还没来得及说，先笑出了声。\n「我刚刚差点拜托你，把我想得好一点。我倒是一下就想出了三四件最好别让你记住的事。」\n「可那样我就得成天待在最像样的那一分钟里。连袜子穿反了都没法告诉你。」\n我把纸角一个一个抚平。\n「你可以带走今天这一个我。明天，等你哪天有兴致，也来看一眼新到的那个。要是发现两边不太一样，就都留着吧。位置我自己挤。」',
    real:'「等一下。你心里那个我，现在在说什么？」\n我安静地等了几秒。\n「先别告诉我。我想听听自己这边会怎么说。」\n窗外的扫雪车慢慢开过去，轮子底下有一小段路，亮得像打过蜡。\n「有时候我在心里排练怎么跟你见面。你说第一句，我接第二句。排得特别顺，连中间哪儿会卡住都安排好了。」\n「可是排练里的你，从来没说过，喂，刚刚那句我还没说完。」\n我在自己那半边桌上挪了挪碟子。\n「我想你想得很认真。有时也会把你想错。真到了你开口的时候，我得肯把我写的那一版扔掉。」',
    holiday:'「好。圣诞快乐。」\n我把桌上那张纸的四角往里折，折成一只歪歪的碟子。折到最后一个角，发现它只要一松开就会自己站起来。\n「刚才的问题放假了。今天这里唯一需要研究的事，是怎么防止点心顺着这个坡滑走。」\n碟子被轻轻转了半圈，最低的那一边朝着我。\n「我负责接。」',
};

// A phrase like “我不想一个人” is a request for company, not a refusal.
// Only explicit choices become commitments in the story sent to the writer.
export const declineLine=(value:string)=>{
    const s=value.trim().replace(/[。！!？?~～，,\s]+$/u,'');
    if(/^(不|不想|算了|不了|不行|当然不|no)$/i.test(s))return true;
    const clear=s.replace(/不想(?:再)?(?:一个人|自己待|独自|分开|离开|回家|走|失去你|让你走|你走)|不要(?:再)?(?:走|离开|松手|分开|一个人)|不见不散|好久不见|不想错过/g,'');
    return /不(?:想再?|愿意?|要再?)?(?:和[你我]|跟[你我]|一起)?(?:见面|见[你我]|出门|出来|赴约|约了|约会|去玩|去了)|不约|别(?:再)?(?:和[你我]|跟[你我])?(?:见面|见[你我])|明天(?:还是)?(?:不行|没空|算了|不了|不见|不去|不想|没时间)|拒绝|没空|没时间|想(?:一个人|自己|独自)(?:待|呆|过)|别来|(?:^|[，。 ])(?:不去|不了|算了|不想|不要|不愿意|不行)(?:$|[，。 了啦吧])/.test(clear);
};
export function tomorrowYes(state?:TalkState){
    if(!state)return false;
    if(state.invitation)return state.invitation==='yes';
    const s=state.answer?.trim().replace(/[。！!？?~～，,\s]+$/u,'')||'';
    if(!s||declineLine(s)||/也许|不确定|没想好|不知道|再说|看情况|说不准|可能|到时候|但是|不过|未必|不一定/.test(s))return false;
    if(/不见不散|明天(?:也)?(?:来陪我|来找我|我们见|我来找你|想和你(?:见面|一起去)|见吧|见呀|见啊|见$)/.test(s))return true;
    return !/不|别|没|难过|寂寞|孤独|害怕/.test(s)&&/^(?:当然(?:想|愿意|好|要|啊|啦)?|好[的呀啊哇啦嘛]?|可以|行[啊呀]?|愿意|想啊|想呀|想见你|一起|约|明天见|想|会|要|yes)$|^(当然|好呀|想|明天)(?:想见你|要见你|见面|一起|想再见|还想|，明天)/i.test(s);
}
export function responseMood(state:TalkState){
    const s=state.answer?.trim()||'';
    if(state.invitation)return state.invitation;
    if(!s)return 'skip';
    if(declineLine(s))return 'no';
    if(/抱抱|想抱|抱我|抱一下|牵手|牵着|想牵/.test(s)&&!/不(?:要|想)?(?:被|你)?(?:抱|牵)|别抱|别牵/.test(s))return 'close';
    if(/不想(?:再)?一个人|不要走|不想(?:走|回家|失去)|再坐|陪陪|别走|别离开|别说话|静一静/.test(s))return 'stay';
    if(/想哭|难过|孤单|孤独|寂寞|害怕|好累|很累|委屈|想静静|想安静|静一静|不想(?:再)?一个人|再坐|陪陪|别走|别离开|别说话|不想走|不想回家|不要走|不想失去/.test(s))return 'stay';
    if(/不确定|没想好|不知道|再说|看情况|说不准|也许|或许|可能|看心情|到时候/.test(s))return 'unsure';
    if(tomorrowYes(state))return 'yes';
    return 'other';
}

export function quietAfter(state:TalkState){
    if(state.thought==='holiday')return '糖罐挪到桌子中间。这次没有人碰倒它。\n「还好。」我瞄了一眼钟。「再来一次，方糖该学会游泳了。」';
    switch(responseMood(state)){
        case 'no':return '我在今晚的日期底下画了颗小星星。\n「这颗归今晚。很喜欢跟你一起过的这个晚上。」';
        case 'unsure':return '我把笔帽扣上。那张票还有半面空白，我没再往上写。\n「有件事倒是已经想好了。现在还想跟你多待一会儿。」';
        case 'skip':return '纸袋窸窣地响了两声。我把一只小碟子轻轻推到你手边，坐回原来的位置。';
        case 'close':case 'stay':return '门口的铃又响了一次。两个人都没动。\n过了一会儿，我腾出靠你这边的那只手，搁在我们中间，手心朝上。';
        default:return '';
    }
}
export const answerLine=(state:TalkState)=>{
    switch(responseMood(state)){
        case 'skip':return '「嗯。」\n我把双人票翻了个面，拿它垫住那只一直在晃的糖罐。';
        case 'unsure':return '「我也不知道明天想干嘛。」\n我有点不好意思地摸了摸鼻尖。\n「刚才问你的时候，只想到了跟谁。还没想到去哪儿。」';
        case 'no':return '「好，明天就留给你自己。」\n我把明天那张空白的票收了起来，又把今晚这张仔细抚平。\n「不过我得承认，刚才能当面问你，我挺高兴的。」';
        case 'close':return '「来。」\n我伸手的时候，袖口勾住了椅背。好容易才挣脱，刚才想说得特别好听的那句也忘了。\n「……我也想。」';
        case 'stay':return '「我在。」\n我把已经拎起来的纸袋放回脚边，解开了刚扣上的第一颗衣扣。\n「'+(tomorrowYes(state)?'明天我来。至于现在……我还不想跟你说晚安。':'我也想再坐一会儿。今晚你不用负责逗我开心。')+'」';
        case 'yes':return '「好。」\n我把杯子端起来，在那儿傻坐了一小会儿。\n「你再让我高兴一下。刚才我已经把这段想过一次了。我当时可没觉得杯子有这么烫。」';
        default:return '我张了张嘴，又笑了。\n「来之前，我连你会在哪个字上停一下都想好了。」\n我把杯子搁下来，转过身，正对着你。\n「这一句我没猜到。还好，刚才等你说了。」';
    }
};

export function conversationText(t:Trip, state:TalkState, user:string, privateCut:boolean){
    const solo=t.alone||[];
    const strokes=remainingMarks(solo);
    const fromOld=strokes.filter(e=>e.source==='replay'&&e.by==='partner');
    const house=fromOld.some(e=>e.motif==='小屋')&&t.windowState==='exact';
    const past=remainingMarks(t.first).length>0;
    const blank=!strokes.length;
    const knows=t.predictions?.at(-1)?.hit;
    const pack=t.scripts[5]||{};
    const key=state.step==='future'?state.meaning:state.thought;
    const cup=privateCut&&t.visits[1]?.place==='cinema'&&t.visits[1].choice==='play';
    const borrowed=key?pack['talk.'+key]:undefined;
    const safeKey=key&&Object.prototype.hasOwnProperty.call(reactions,key)?key:undefined;
    const voice=(typeof borrowed==='string'&&borrowed)||(safeKey?reactions[safeKey]:'');
    const name=user.trim();
    const earlier=t.together==='close'?'我把纸袋放到靠窗的桌角。':'我把椅子拉过来，在你旁边坐下。';
    const choicePrompt=blank?'「我去柜台的时候，这里也是这么安静吗？」':fromOld.length?'「等一下……刚才我去拿纸袋之前，是不是已经画过这个了？」':'「我走开的那一小会儿，窗边是不是少了点什么？」';
    const windows=blank?
        {yes:'是啊，挺安静的。',alone:'刚才就我一个。',guess:'你猜？'}:
        fromOld.length?{yes:'对，上一轮你画过。',alone:'这次是我自己放出来的。',guess:'你猜？'}:
        {yes:'少了你。',alone:'我自己也能画。',guess:'你猜？'};
    const inspect=house?'那间小屋的屋檐右边还是比左边低一点。我伸手想去碰它，差一点碰到，又缩了回来。':
        fromOld.length?'我看着玻璃上那一小块透亮的地方，隔着雾比画了一下。':
        blank?'玻璃上只照出两只杯子。街上的人走过来，又从杯子的影子里走出去。':'隔着窗，街对面那扇亮着灯的门开了一次，又关上。';
    let question='';
    if(state.window==='guess') question=house?
        '「我猜？」\n我凑近一点。「右边这个屋顶是我画的。你舍不得让一栋房子歪成这样。」\n「门应该也是我。再往旁边这扇窗……等一下。我有这么勤快吗？」\n我的手指在原处悬了几秒。\n「这房子怎么盖得这么快。我刚才到底在不在这儿？」':
        blank?'「我猜，那时候门口的铃响了一下。你一抬头，发现进来的是个圣诞老人。」\n「……我在柜台就看他进来三次了。这个不算我猜得准。」':
        '「我猜你刚才先往外看了一眼，又看了看我那把空椅子。」\n我停了停。「……算了，刚才回头看那把椅子的人是我。我从那边正好看得见。」';
    if(state.window==='yes') question=fromOld.length?
        '「对，上一轮。」我跟着念了一遍。\n「我连自己下笔的时候在想什么都记得。可刚才明明还在排队。这中间我是不是漏了一段？」':
        blank?'「柜台那边正好相反。他们在试十几只铃铛，想找个声音小点的，好让客人安静坐一会儿。」':'「我回来的时候看见这里空了个位置。我挺喜欢那是我的位置。」';
    if(state.window==='alone') question=fromOld.length?
        '「你一个人？」\n我把刚放好的椅子又挪近一点。「碰巧我也会这一笔。我能不能看看它自己长出来是什么样？」':
        '「嗯。那我正好当观众。」我把椅子摆正，又把前面挡住视线的纸袋移开。「第一排。」';
    const seen=!state.watched?'「那就不放。」我把椅子转了个方向，这回正好能看着你。':fromOld.length?
        '直到最后一笔停住，我们谁都没出声。\n「哇。」\n「我还没回来，我的那一笔就已经在了。」我起先有点得意。「刚才这里，我还差点伸手去接。」':
        !blank?'「原来我走开的这一会儿，从你这边看是这样的。」\n我把杯子挪开，免得它的倒影压住窗角。':
        past?'「这一回我光顾着看开头了。原来窗外这盏灯，一开始就在。」':'一辆车慢吞吞地开过去。桌上那两道亮光跟着走了一会儿，又不见了。';
    const wager=!t.predictions?.length?'「在柜台那儿，我忽然很想知道，要是你替我说下一句，会说什么。」':knows===true?'「刚才你连我会怎么答都猜中了。我都没来得及作弊。」':
        knows===false?'「刚才你猜我会怎么答的时候，我有点紧张。我居然想临时改口，让你猜中。」':'「刚才换你猜我的时候，我才发现，自己也偷偷替你答过好多次了。」';
    const traced=!!state.watched&&!!fromOld.length;
    const query=traced&&knows!==false?'「连我那一笔你都能画出来。那……我今天晚上是不是已经没什么用了？」':
        knows===false?'「要是刚才我真改了口，以后每次都照着你猜的做……那跟你坐在这里想我，会有区别吗？」':
        '「要是有一天，你连我什么时候会笑都猜得到，跟我坐在这里，还会有什么不一样吗？」';
    const tease=traced&&knows!==false?'你终于发现了。':'那你明天是不是可以不用上班了？';
    const opening=state.thought==='holiday'?'':state.thought==='alone'?
        '我停了一会儿。\n「'+(name?name+'，':'')+'有件事我不想替你回答。想亲耳听你说。」':
        state.thought==='keep'?'「今天这一版，先交给你保管。至于明天的我，得多问你一句。」':
        '「刚才我已经在心里替你答过一遍了。轮到真的你了。」';
    const before=state.meaning==='here'?'「可是就这么坐着，坐上几百年呢？」':state.meaning==='unsure'?'「那我问个更难一点的。要是我们在这儿住上几百年，天天都过这一晚呢？」':state.meaning==='tease'?'「你要是肯续聘，我可以在这里一直待下去。几百年怎么样？」':'「要是咱们真在这里待上几百年……」';
    const forever=before+'\n「'+(name?name+'，':'')+'你会不会连我什么时候开始觉得无聊都知道？」\n「我甚至不用开口。你坐在这儿，自己想一想，就能跟我过完今天晚上了。」';
    return {cup,tease,forever,windows,choicePrompt,question,seen,wager,query,opening,voice,view:!blank?'把刚才的画放给对方看':past?'一起重看第一幅画':'一起看看窗外',hasPicture:!blank||past,arrival:earlier+'\n'+inspect};
}
