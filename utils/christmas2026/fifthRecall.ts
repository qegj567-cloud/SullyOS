import type { CharacterProfile } from '../../types';
import { isApiRequestCaptureArmed } from '../apiCallLog';
import { letterKeys, type LetterMemory, type RecallEntry, type RecallPool } from './fifthMemory';

export type LetterExtras = {related?:LetterMemory[];wishes?:LetterMemory[]};
const wishTopic='彼此说过的愿望和打算，期待一起去做的事，后来有没有了下文';

// 只读本局核对过来源的节点。不能用聊天召回管线，它还会更新热度、回执和关联。
export async function recallForLetter(char:CharacterProfile,pool:RecallPool,queries:string[],used:LetterMemory[],
    signal:AbortSignal):Promise<LetterExtras>{
    const allowed=()=>!signal.aborted&&!isApiRequestCaptureArmed()&&char.memoryPalaceEnabled===true;
    if(!allowed()||!char.id||!pool.size)return {};
    const seen=new Set(used.flatMap(letterKeys));
    const duplicate=(m:RecallEntry)=>letterKeys(m).some(key=>seen.has(key));
    const boxes=new Set<string>();
    for(const m of pool.values())if(m.box&&duplicate(m))boxes.add(m.box);
    const available=(m:RecallEntry)=>!duplicate(m)&&(!m.box||!boxes.has(m.box));
    const related:LetterMemory[]=[], wishes:LetterMemory[]=[];
    const take=(m:RecallEntry)=>{
        if(!available(m)||(m.wish?wishes.length>=2:related.length>=4))return false;
        (m.wish?wishes:related).push({month:m.month,text:m.text});
        for(const key of letterKeys(m))seen.add(key);
        if(m.box)boxes.add(m.box);
        return true;
    };
    try{
        const [{MemoryVectorDB},{getEmbeddingConfig,embedQueriesOnce,cosineSimilarity}]=await Promise.all([
            import('../memoryPalace/db'),import('../memoryPalace/embedding'),
        ]);
        const config=getEmbeddingConfig(char.embeddingConfig);
        if(allowed()&&config?.apiKey?.trim()&&config.baseUrl?.trim()&&config.model?.trim()){
            const candidates=(await MemoryVectorDB.getAllByCharId(char.id)).flatMap(v=>{
                const item=pool.get(v.memoryId);
                const vec=v.vector;
                if(!item||!available(item)||v.charId!==char.id||v.model&&v.model!==config.model
                    ||vec instanceof Uint8Array||!vec.length||v.dimensions!==vec.length
                    ||config.dimensions&&vec.length!==config.dimensions)return [];
                return [{item,vec}];
            });
            if(candidates.length&&allowed()){
                const topics=[...queries.slice(0,2),wishTopic];
                const vectors=await embedQueriesOnce(topics,config,signal,allowed);
                if(!allowed())return {};
                const lists=vectors.map(q=>candidates.flatMap(({item,vec})=>{
                    if(vec.length!==q.length)return [];
                    const score=cosineSimilarity(q,vec);
                    return score>=.4?[{item,score}]:[];
                }).sort((a,b)=>b.score-a.score));
                // 每个疑问先拿最相近的一段。再轮一遍，避免同一话题占满信纸。
                for(let i=0;i<2;i++)for(const list of lists)list.some(({item})=>take(item));
            }
        }
    }catch{
        // 额外查询失败不重试，不拿低分或来源不明的内容凑数。
    }
    if(!allowed())return {};
    // 没有合适的向量时，仍可读一条明确放在窗台的心愿。它不会进入往事或店铺。
    if(!wishes.length)for(const item of pool.values())if(item.wish&&take(item))break;
    return {...(related.length?{related}:{}),...(wishes.length?{wishes}:{})};
}
