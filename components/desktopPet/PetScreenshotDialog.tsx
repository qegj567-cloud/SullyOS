import React,{useEffect,useLayoutEffect,useRef,useState} from 'react';
import {createPortal} from 'react-dom';
import type {CharacterProfile} from '../../types';
import {useLocalBackHandler} from '../../hooks/useLocalBackHandler';
import {processImageToBlob} from '../../utils/file';
import {androidPetIsCurrent,readAndroidPetScreenshot} from '../../utils/desktopPet/androidPet';
import {isPetScreenshot} from '../../utils/desktopPet/androidScreenshot';
import {isSelfPet} from '../../utils/desktopPet/self';
import {describeGenerationError} from '../../utils/generationRuns';
import {logShownInPlace} from '../../utils/requestFailure';
import './petScreenshot.css';

type Props={
    char:CharacterProfile; source:'pick'|'recent'; expires:number; busy:boolean; vision:boolean;
    onShare:(image:string,signal:AbortSignal)=>Promise<string|undefined>;
    onDismiss:()=>void; onChat:()=>void;
};

// Re-encode the chosen file before preview. Only the pixels which the user
// actually approves can be sent, never its filename, EXIF or original bytes.
async function compress(file:File){
    if(!/^image\/(jpeg|png|webp)$/.test(file.type) || file.size>32*1024*1024)return;
    const blob=await processImageToBlob(file,{maxWidth:1600,quality:.86,forceJpeg:true});
    return new Promise<string|undefined>(resolve=>{
        const reader=new FileReader();
        reader.onload=()=>resolve(typeof reader.result==='string'?reader.result:undefined);
        reader.onerror=reader.onabort=()=>resolve(undefined);
        reader.readAsDataURL(blob);
    });
}

export default function PetScreenshotDialog({char,source,expires,busy,vision,onShare,onDismiss,onChat}:Props){
    const dialog=useRef<HTMLDialogElement>(null);
    const input=useRef<HTMLInputElement>(null);
    const picker=useRef(false);
    const controller=useRef<AbortController>();
    const [image,setImage]=useState('');
    const [ready,setReady]=useState(false);
    const [loading,setLoading]=useState(source==='recent');
    const [sending,setSending]=useState(false);
    const [reply,setReply]=useState('');
    const [error,setError]=useState('');
    const valid=()=>!isSelfPet(char.id) && Date.now()<expires && androidPetIsCurrent(char.id);
    const close=()=>{controller.current?.abort();onDismiss();};
    useLocalBackHandler(()=>{close();return true;},110);
    useLayoutEffect(()=>{
        const el=dialog.current;
        if(!el)return;
        if(el.showModal)el.showModal();
        else el.open=true;
        const visibility=()=>{
            if(document.hidden && !picker.current)close();
            if(!document.hidden)picker.current=false;
        };
        document.addEventListener('visibilitychange',visibility);
        return ()=>{
            controller.current?.abort();
            document.removeEventListener('visibilitychange',visibility);
            el.close?.();
        };
    },[]);
    function preview(data:string|undefined){
        if(!valid()){close();return;}
        setLoading(false);
        if(!isPetScreenshot(data)){
            setError('无法读取此图片。请选择 32 MB 以内的 PNG、JPEG 或 WebP 截图。');
            return;
        }
        setReady(false);
        setImage(data);
    }
    useEffect(()=>{
        if(source!=='recent')return;
        let active=true;
        // A ticket is single-use, including during React's development effect replay.
        void Promise.resolve().then(async()=>{
            if(!active || document.hidden || !valid())return;
            const data=await readAndroidPetScreenshot(char.id).catch(error=>{logShownInPlace('[桌宠] 读取最近截图失败',error);return undefined;});
            if(active)preview(data);
        });
        return ()=>{active=false;};
    },[]);
    const choose=()=>{
        if(document.hidden || !valid()){close();return;}
        picker.current=true;
        setImage('');setReady(false);setError('');
        input.current?.click();
    };
    const send=async()=>{
        if(document.hidden || !valid()){close();return;}
        if(!ready || !image || busy || controller.current)return;
        const control=new AbortController();
        controller.current=control;
        setSending(true);setError('');
        const text=await onShare(image,control.signal).catch(error=>{
            if(control.signal.aborted)return;
            logShownInPlace('[桌宠] 分享截图失败',error);
            const advice=describeGenerationError(error);
            setError(advice?`${advice.title}。${advice.action}`:'识图已中断，请重试。');
        });
        if(control.signal.aborted)return;
        if(!valid()){close();return;}
        controller.current=undefined;
        setSending(false);
        // 失败时图片留在预览里，原因写在下面，可以直接重新发送
        if(text)setReply(text);
        else setError(previous=>previous||'未收到短评，请重新发送。');
    };

    if(isSelfPet(char.id))return null;
    return createPortal(<dialog className="pet-screenshot" ref={dialog} data-pet-private
        aria-labelledby="pet-screenshot-title" onCancel={e=>{e.preventDefault();close();}}>
        <h2 id="pet-screenshot-title">{reply?char.name+' 说':sending?'正在识图中…':'给'+char.name+'看一张截图'}</h2>
        <input type="file" ref={input} hidden accept="image/png,image/jpeg,image/webp" onChange={e=>{
            picker.current=false;
            const file=e.currentTarget.files?.[0];
            e.currentTarget.value='';
            if(!file || !valid())return;
            setLoading(true);
            void compress(file).catch(error=>{logShownInPlace('[桌宠] 图片处理失败',error);return undefined;}).then(preview);
        }}/>
        {reply?<p className="pet-screenshot-reply">{reply}</p>:sending?<p role="status">已发送。取消等待不会撤回已发出的请求。</p>:<>
            {loading?<p role="status">正在本机准备图片…</p>:image?
                <img src={image} alt="本次分享的截图预览" onLoad={()=>setReady(true)}
                    onError={()=>{setImage('');setError('无法显示此图片，请重新选择。');}}/>:
                <button type="button" className="pet-screenshot-pick" onClick={choose}>＋ 从手机选择截图</button>}
            {error&&<p role="alert">{error}</p>}
            <p>{vision?'识图 API 会收到此图片，对话 API 会收到画面描述和角色私聊上下文。':'对话 API 会收到此图片和角色私聊上下文。'}
                确认后仅发送一次，可能产生费用。请先遮住密码、验证码等隐私。</p>
            <p>短评会保存在私聊和桌宠手记中。糯米机不会保存此图片。</p>
        </>}
        <div className="pet-screenshot-actions">
            <button type="button" onClick={close}>{reply?'关闭':sending?'取消等待':'取消'}</button>
            {reply?<button type="button" className="pet-screenshot-allow" onClick={onChat}>去私聊</button>:image&&<>
                <button type="button" onClick={choose}>更换图片</button>
                <button type="button" className="pet-screenshot-allow" disabled={busy||!ready} onClick={()=>void send()}>{error?'重新发送':'仅发送此图片'}</button>
            </>}
        </div>
    </dialog>,document.body);
}
