import React,{useRef,useState} from 'react';
import type {ApiPreset,DialogueApiConfig} from '../../types';
import {pickDialogueApi} from '../../utils/characterApi';
import {fetchLlm} from '../../utils/anthropicApi';
import {extractModelIds} from '../../utils/modelList';
import DialogueApiFields from '../settings/DialogueApiFields';
import {Globe,PlugsConnected,BookmarkSimple} from '@phosphor-icons/react';
import {TideChoice} from './TideChoice';

type Value={presetId?:string;config:DialogueApiConfig};
const blank={baseUrl:'',apiKey:'',model:''};
export default function PetApiSlotEditor({value,presets,onCommit}:{value:Value|null;presets:ApiPreset[];onCommit:(next:Value|null)=>Promise<void>}){
    const [mode,setMode]=useState(value?.presetId || (value?'custom':'')),[draft,setDraft]=useState<DialogueApiConfig>(value?.config || blank);
    const [status,setStatus]=useState(''),[models,setModels]=useState<string[]>([]),[loading,setLoading]=useState(false);
    const writes=useRef(Promise.resolve()),latest=useRef(0),saved=useRef(JSON.stringify(value));
    function commit(nextMode:string,fields:DialogueApiConfig){
        const config=pickDialogueApi(fields);
        if(nextMode && (config.baseUrl || config.apiKey || config.model)){
            let valid=false;
            try{valid=['http:','https:'].includes(new URL(config.baseUrl).protocol);}catch{}
            if(!valid || !config.model){setStatus('请补全有效地址和模型');return;}
        }
        const next=nextMode && config.baseUrl?{config,...nextMode==='custom'?{}:{presetId:nextMode}}:null;
        const key=JSON.stringify(next),revision=++latest.current;
        writes.current=writes.current.then(async()=>{
            if(revision!==latest.current)return;
            if(saved.current!==key){await onCommit(next);saved.current=key;}
            if(revision===latest.current)setStatus('已保存');
        }).catch(()=>{if(revision===latest.current)setStatus('保存失败，请重试');});
    }
    function select(next:string){
        setMode(next);setStatus('');setModels([]);
        const config=presets.find(p=>p.id===next)?.config || draft;
        setDraft(config);if(next!=='custom')commit(next,config);
    }
    async function fetchModels(){
        const api=pickDialogueApi(draft);
        if(!/^https?:\/\//i.test(api.baseUrl)){setStatus('请先填写接口地址');return;}
        setLoading(true);
        try{
            const response=await fetchLlm(api.baseUrl.replace(/\/+$/,'')+'/models',{headers:{Authorization:'Bearer '+api.apiKey}});
            if(!response.ok)throw Error();
            setModels(extractModelIds(await response.json()));setStatus('');return true;
        }catch{setStatus('模型列表读取失败，可以手动输入');return false;}finally{setLoading(false);}
    }
    return <fieldset data-pet-private><legend>桌宠对话 API</legend>
        <TideChoice label="配置来源" value={mode} pick={select} options={[
            {value:'',name:'跟随角色或全局',icon:<Globe weight="duotone"/>},
            {value:'custom',name:'自定义接口',icon:<PlugsConnected weight="duotone"/>},
            ...(mode && mode!=='custom' && !presets.some(p=>p.id===mode)
                ? [{value:mode,name:'已移除的预设 · 使用快照',icon:<BookmarkSimple weight="duotone"/>}]:[]),
            ...presets.map(p=>({value:p.id,name:p.name,icon:<BookmarkSimple weight="duotone"/>})),
        ]}/>
        {mode==='custom' && <div>
            <DialogueApiFields value={draft}
                onChange={patch=>{
                    const next={...draft,...patch};
                    setDraft(next);setStatus('');
                    if('baseUrl' in patch || 'apiKey' in patch || 'apiType' in patch)setModels([]);
                    if(!('baseUrl' in patch || 'model' in patch || 'temperature' in patch || 'maxTokens' in patch))commit('custom',next);
                }}
                onFieldBlur={()=>commit('custom',draft)}
                fetchModels={fetchModels} isLoadingModels={loading} models={models}
                onSelectModel={model=>{const next={...draft,model};setDraft(next);commit('custom',next);}}/>
            <button onClick={()=>commit(mode,draft)}>保存配置</button>
        </div>}
        <small role="status">{status}</small>
    </fieldset>;
}
