import {useEffect, useRef, useState, type RefObject} from 'react';
import {usePetChatActivity} from '../../utils/desktopPet/chatActivity';

type ReplyPose = {id:string; turn:number; messageId:number; motion:'point'|'lieBubble'; side:1|-1};

// Only use the matching rendered assistant bubble's geometry. An older message
// on screen while the user is scrolling back is never a substitute.
export function replyBox(shell:Element|null|undefined, messageId:number) {
    const node=shell?.querySelector('#chat-msg-'+messageId+' .sully-chat-message-ai .sully-chat-message-content');
    const list=node?.closest('.sully-chat-messages');
    if(!list || !node)return;
    const viewport=list.getBoundingClientRect(),box=node.getBoundingClientRect();
    if(box.width && box.height && box.top>=viewport.top && box.top<viewport.bottom)return box;
}

export function usePetChatPose(id:string|undefined, free:boolean, dock:boolean, area:RefObject<HTMLElement>, index:number){
    const {waiting,reply,messageId}=usePetChatActivity(id);
    const [pose,setPose]=useState<ReplyPose>();
    const [reduced,setReduced]=useState(()=>matchMedia('(prefers-reduced-motion: reduce)').matches);
    useEffect(()=>{
        if(!id)return;
        const media=matchMedia('(prefers-reduced-motion: reduce)');
        const sync=()=>setReduced(media.matches);
        sync();
        media.addEventListener('change',sync);
        return ()=>media.removeEventListener('change',sync);
    },[id]);
    const enabled=!!id && free && !reduced;
    // Consume each signal once. Finishing a drag, performance or menu later
    // must not replay a reply that arrived during the interaction.
    const seen=useRef(0);
    useEffect(()=>{
        if(reply===seen.current)return;
        seen.current=reply;
        if(!reply)return;
        if(!enabled || messageId==null || document.hidden)return;
        function point(){
            if(!id || messageId==null || document.hidden)return;
            const shell=area.current?.closest('.sully-phone-shell');
            const actor=area.current?.querySelector(':scope > .pet-at[data-index="'+index+'"]');
            const target=replyBox(shell,messageId);
            if(!target || !actor)return;
            const origin=actor.getBoundingClientRect();
            const side=target.left+target.width/2<origin.left+origin.width/2?-1:1;
            setPose({id,turn:reply,messageId,motion:'point',side});
            return true;
        }
        // The newly committed tail may still be below the viewport during
        // Chat's smooth scroll. Give it one chance to settle, never scroll it.
        if(!point()){
            const timer=window.setTimeout(point,500);
            return ()=>window.clearTimeout(timer);
        }
    },[enabled,id,reply,messageId,area,index]);
    useEffect(()=>{
        if(!pose)return;
        if(!enabled || waiting || pose.id!==id || pose.turn!==reply){setPose(undefined);return;}
        const timer=window.setTimeout(()=>{
            if(pose.motion==='point' && !document.hidden && replyBox(area.current?.closest('.sully-phone-shell'),pose.messageId)){
                setPose({...pose,motion:'lieBubble'});
            }else setPose(undefined);
        },pose.motion==='point'?1900:2900);
        return ()=>window.clearTimeout(timer);
    },[area,enabled,id,pose,reply,waiting]);
    if(!enabled || document.hidden)return;
    if(waiting)return {id,motion:dock?'dock:think':'waiting',side:1 as const,messageId:undefined};
    if(pose?.id===id && pose.turn===reply)return {...pose,motion:dock && pose.motion==='point'?'dock:point':pose.motion};
}
