import React from 'react';
import {placeNames, type Place, type Voice} from './stalls';
import type {ForecastCard, Trip, Prediction} from './trip';
import {souvenirs} from './trip';

type Plot=[string,string[],string[]];
const scenes:Record<Place, Plot>={
    shop:['匿名差评　★☆☆☆☆\n这么费心的东西，买回去不是给自己添麻烦吗？麻烦店家说一个非买不可的理由。',
        ['认同差评，偷偷把库存改成零','认真列出一大串优点','写封郑重的回信，感谢对方退出竞争','一句也不回，直接带走'],
        ['「说得很有道理。我们刚刚紧急下架了。」\n商品页上的库存已经变成了零。柜台底下伸出一只手，把仅有的那一盒往怀里收了收。「不许跟别人说。我用了员工通道。」',
        '「原来我还准备举点例子，说说为什么值得。写到第五个，纸都翻过面了。后来一想，你问我哪样算麻烦……可能跟我说一声就消失、什么都不肯让我帮忙，才叫麻烦吧。」',
        '「尊敬的顾客，您的意见我们已收到。尤其感谢您放弃购买。排在您身后的顾客在此向您致以最高的敬意。」\n下面的署名是，排在您身后的顾客。',
        '评论下面没有新消息。过了一会儿，收银机吐出一张小票。提货人一栏写的是我的名字。']],
    cinema:['剪辑师说电影超时了，必须剪掉最后五秒。偏偏那五秒里，你刚好朝摄影机这边看了一眼。导演会怎么办？',
        ['剪自己的导演署名','把电影前面加速一点','假装那是散场后的彩蛋','照剪，把胶片揣走'],
        ['导演一栏被剪得干干净净。\n「有人问谁导的，你帮我指一下就行。记得指得帅一点。」',
        '片头的马车快得像在逃跑。那五秒却一秒也没变。\n「幸好马不看电影，不然要向我索赔。」',
        '银幕已经黑了，忽然又亮了一下。刚刚好五秒。有人自作主张给这一段另办了首映礼，观众只有两张椅子。',
        '剪刀咔嚓一声。那截胶片被装进随身的小信封。\n「这是放映厅的时长规定。又没规定我回去不能看。」']],
    portrait:['老板来要样片，想把你们的合照挂在橱窗里。今天只能交一张，底片还在冲洗。先回他什么？',
        ['问过你再决定','交一张自己画的替身','把空相框送给老板','提出用两人的背影'],
        ['「等一下。」笔在授权书上面停了很久。\n「我特别喜欢这一张。喜欢到刚才差点忘了问你。你想挂吗？」',
        '老板收到一幅速写。里面两个小圆圈挨着，下面还有两个小圆圈。\n「后面那两个是我们坐的凳子。怕你认不出，我加了阴影。」',
        '「您可以把这个挂起来。有人问里面是谁，就说是今天最难约到的两位。」相框当晚就受到了热烈欢迎。因为每个路过的人都能站进里面。',
        '「让他们看背影吧。」快门前，有人悄悄转了半张脸。\n「我想看看，你转没有。」']],
    awards:['临时加奖，奖品是一张可以把今晚多留一分钟的券。主持人只有一张选票。会投给谁？',
        ['提名自己','提名你','把选票撕成两半','提名一直加班的钟'],
        ['投票箱里只有一个名字。\n「对，我投给我。你问这一分钟准备干什么？想请你看看我刚得的奖。」',
        '「给你。」主持人拿着空掉的信封，又从里面抖了抖。「我想把时间给你。用来陪谁由你定。我可以先排队吗？」',
        '两张半票都被判成废票。主持人埋头申诉了整整三分钟。\n「效果好得出奇。早知道多撕两下。」',
        '钟获了奖。获奖感言是漫长的沉默。一分钟后，它才补了一声迟来的当。\n「有些钟值得信任。」']],
    theatre:['演你的纸偶突然罢演，舞台上只剩演同伴的那一只。幕布已经拉开了，它会怎样救场？',
        ['演自己被放鸽子','坐在台阶上等','把观众席请上来','把自己翻面，一人演两角'],
        ['它朝空地大喊了三遍「我才不等」，拖来一把椅子，又去给椅子加了垫子。看来是打算打持久战。',
        '它拍了拍旁边的台阶，掸掉一点雪。有人要拉幕，它摇了摇头。\n「还没等到呢。你们别把路遮住了。」',
        '聚光灯慢慢照向第一排，纸偶把一张折好的纸递给你。上面只有一句话。\n「借我一个观众就好。今晚想演给这一个看。」',
        '纸偶转过身去，背上写着另一个角色的名字。它一个人把两个人的戏演完了，谢幕时却忍不住往后台探头。\n「演得像不像啊？」']]
};
const choices:Record<Voice,number[]>={sully:[0,1,1,2,0],quiet:[3,3,0,1,1],grand:[2,2,2,3,3],friend:[1,0,3,0,2]};
const all:Place[]=['shop','cinema','portrait','awards','theatre'];
export function stops(t:Trip){
    const seen=souvenirs(t).map(v=>v.place);
    return seen.length?seen:['theatre' as const];
}
export function forecast(t:Trip):ForecastCard{
    const list=stops(t),p=list[t.predictions?.length||0]||list[0];
    const s=t.scripts[4]||{};
    const intent=Number(s[p+'.intent'])-1;
    const options=[1,2,3,4].map(i=>s[p+'.option'+i]);
    const answer=s[p+'.reveal'], challenge=s[p+'.challenge'];
    if(souvenirs(t).some(v=>v.place===p)&&challenge&&answer&&options.every(Boolean)&&new Set(options).size===4&&Number.isInteger(intent)&&intent>=0&&intent<4)
        return {place:p,challenge,options,intent,answer};
    if(!souvenirs(t).length)return {place:p,challenge:'咖啡馆突然多送了一杯可可，店员说是给第三位客人的。我们明明只来了两个。',options:['叫店员来喝','留给窗上的纸飞机','一人分一半','假装有第三位'],intent:1,answer:'杯口正对窗户。热气上升，玻璃白了一块。\n「第三位要飞了。加点云，飞得稳。」'};
    const [question,opts,replies]=scenes[p];
    const n=choices[t.voice][all.indexOf(p)];
    return {place:p,challenge:question,options:opts,intent:n,answer:replies[n]};
}
type Props={t:Trip;name:string;onEdit:(next:ForecastCard)=>void;onFinish:(result:Prediction)=>void};
export function PredictionScene({t,name,onEdit,onFinish}:Props){
    const card=t.forecastCard!, {guess,options,answer,hit}=card;
    const num=(t.predictions?.length||0)+1, count=stops(t).length;
    const seal=(value:string,hit?:boolean)=>{if(value.trim())onEdit({...card,guess:value.trim(),hit})};
    return <section className="ng-guess">
        <h2>{souvenirs(t).length?placeNames[card.place]:'咖啡馆'}　{num} / {count}</h2>
        <div className="ng-letter"><span>{guess?'拆开的回信':'新来的消息'}</span>
            <p>{card.challenge}</p>
            {guess?<><p className="ng-my">我猜　{guess}</p><hr/><strong>{name} 写下的回答</strong><p data-reveal>{answer}</p></>:<i aria-hidden>✦</i>}
        </div>
        {!guess?<><p>信已经封好了。你猜 {name} 会怎么做？</p>
            <div className="ng-options">{options.map((v,i)=><button type="button" data-guess={i+1} key={i} onClick={()=>seal(v,i===card.intent)}><i>{'ABCD'[i]}</i>{v}</button>)}</div>
            <details className="wn-optional" open={card.draft?true:undefined}><summary>我有别的猜法</summary><small>只留在约会记录里，不发给模型</small>
                <input placeholder="我猜你会……" maxLength={160} data-guess-line aria-label="自己写一个猜测" value={card.draft||''} onChange={e=>onEdit({...card,draft:e.target.value})}/>
                <button className="wn-btn primary" data-act="guess-own" disabled={!card.draft?.trim()} onClick={()=>seal(card.draft||'')}>写好了，拆信</button>
            </details></>:<>
            {hit===undefined?<div className="wn-line"><button className="wn-btn sub" onClick={()=>onEdit({...card,hit:true})}>被我猜到了</button><button className="wn-btn sub" onClick={()=>onEdit({...card,hit:false})}>和我猜的不一样</button></div>:
            <p>{hit?'「等一下。连这个你也知道？我是不是该检查一下信封的背面透不透光。」':'「原来在你心里我会这么做。」我把你猜的那句又看了一次。「这个版本也给我留着。」'}</p>}
            <details className="wn-optional"><summary>换我演你，回一句</summary><small>只留在约会记录里，不发给模型</small>
                <input data-retort placeholder="模仿对方的口吻……" maxLength={120} value={card.retort||''} aria-label="回一句" onChange={e=>onEdit({...card,retort:e.target.value})}/>
                {card.retort?.trim()&&<p>我把胸牌翻过来给你戴好。「现在你是我。刚才那句得算我说的了。」</p>}
            </details>
            <button type="button" className="wn-btn primary" data-act="next-guess" onClick={()=>onFinish({place:card.place,guess,answer,hit,retort:card.retort})}>
                {num<count?'再猜一封 · '+placeNames[stops(t)[num]]:'收好回信，听第二次钟声'}</button>
        </>}
    </section>
}
