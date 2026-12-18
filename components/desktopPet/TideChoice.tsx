import React,{useState} from 'react';
import {CaretDown,Check,LockSimple,Users,X} from '@phosphor-icons/react';
import {useLocalBackHandler} from '../../hooks/useLocalBackHandler';
import {TideSheet} from './PetTide';
import './tideChoice.css';

type Choice={value:string;name:string;icon:React.ReactNode;detail?:string;tag?:string;disabled?:boolean};

export function TideChoice({label,value,options,pick,hint}:{
    label:string;value:string;options:Choice[];pick:(value:string)=>void;hint?:string;
}){
    const [open,setOpen]=useState(false);
    const trigger=React.useRef<HTMLButtonElement>(null);
    const list=React.useRef<HTMLDivElement>(null);
    React.useEffect(()=>{
        if(open)list.current?.querySelector('[aria-current="true"]')?.scrollIntoView({block:'nearest'});
    },[open]);
    const selection=options.find(option=>option.value===value);
    const close=()=>{
        setOpen(false);
        requestAnimationFrame(()=>trigger.current?.focus({preventScroll:true}));
    };
    useLocalBackHandler(()=>{close();return true;},95,open);
    const name=selection?.name||'请重新选择';
    return <>
        <button type="button" className="sail-slot" ref={trigger} aria-label={label+'，'+name}
            aria-haspopup="dialog" aria-expanded={open} onClick={()=>setOpen(true)}>
            {selection?.icon??<Users weight="duotone"/>}
            <span><small>{label}</small><b>{name}</b></span>
            <CaretDown size={12} weight="bold" aria-hidden="true"/>
        </button>
        {open&&<TideSheet className="sail-picker" label={label} close={close}>
            <header>
                <h2>{label}</h2>
                <button type="button" aria-label={'关闭'+label+'选择'} onClick={close}><X size={18} weight="bold"/></button>
            </header>
            {hint&&<p>{hint}</p>}
            <div className="sail-options" ref={list}>
                {options.map(option=><button type="button" key={option.value} disabled={option.disabled}
                    aria-current={option.value===value} onClick={()=>{
                        close();
                        if(option.value!==value)pick(option.value);
                    }}>
                    <span className="sail-icon" aria-hidden="true">{option.icon}</span>
                    <span>{option.name}{option.detail&&<small>{option.detail}</small>}</span>
                    {option.tag&&<span className="sail-tag">{option.tag}</span>}
                    {option.disabled?<LockSimple weight="duotone" aria-hidden="true"/>:
                        option.value===value?<Check weight="bold" aria-hidden="true"/>:null}
                </button>)}
            </div>
        </TideSheet>}
    </>;
}
