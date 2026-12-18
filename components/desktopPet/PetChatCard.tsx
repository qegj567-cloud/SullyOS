import React from 'react';
import {useOS} from '../../context/OSContext';
import PostcardView from './PostcardView';
import type {Card} from '../../utils/desktopPet/raising';
import {LANDMARKS} from '../../utils/desktopPet/islands';
import {isSelfPet,withSelfPet} from '../../utils/desktopPet/self';
export default function PetChatCard({data}:{data:{type:string;title:string;text:string;recipe?:Card}}){
    const os=useOS(),card=data.recipe;
    const people=React.useMemo(()=>Array.isArray(card?.c)&&card.c.some(isSelfPet)
        ? withSelfPet(os.characters,os.userProfile) : os.characters,[card,os.characters,os.userProfile]);
    return <article className="rounded-xl p-3 bg-stone-50 text-stone-800"><small>{data.type==='pet_view_card'?'借桌宠看了一眼':'旅行明信片'}</small><h3>{data.title}</h3>
    {data.type==='pet_postcard'&&card&&LANDMARKS[card.s]&&Array.isArray(card.c)&&<PostcardView card={card} characters={people} notify={s=>os.addToast(s,'info')}/>}
    <p>{data.text}</p></article>;
}
