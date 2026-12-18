import React,{useId} from 'react';

// Small enamel charms used on the tabs and the entrance to the workshop.
export function VoiceCharm({kind=0,size=26}:{kind?:number;size?:number}){
    return <svg aria-hidden="true" width={size} height={size} viewBox="0 0 36 36" fill="none" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
      {kind===0?<g transform="rotate(-9 18 18)" stroke="#a44b62">
        <path fill="#ff9db4" d="M6 24C-1 13 6 5 17 5c12 0 16 6 16 13S26 30 16 29l-8 4 1-6z"/>
        <path fill="#fff9ee" stroke="none" d="M18 23C3 16 15 8 18 14c4-6 15 2 0 9"/>
        <path stroke="white" d="M7 15q1-4 6-6"/>
      </g>:kind===1?<g transform="rotate(9 18 18)" stroke="#725d94">
        <rect x="6" y="4" width="24" height="28" rx="4" fill="#fff7de"/><rect x="6" y="3" width="24" height="25" rx="4" fill="#bea9ed"/>
        <path d="M11 4v23M4 10h5M4 16h5M4 22h5"/><path fill="#ffe193" d="m20 8 2 4 5 1-3 4v5l-4-2-4 2 1-5-3-4 4-1Z"/>
      </g>:<g transform="rotate(-8 18 18)" stroke="#477f89">
        <rect x="3" y="8" width="30" height="21" rx="3" fill="#acede2"/><path d="m4 27 11-10h6l11 10" fill="#dbfff6"/>
        <path fill="#fffef5" d="M4 10q0-2 3-2h22q3 0 3 2L18 21Z"/>
        <circle cx="18" cy="20" r="3.4" fill="#ffb655"/>
      </g>}
    </svg>;
}

export function Theatre(){
    const u='theatre'+useId().replace(/\W/g,'');
    return <svg className="pv-scenery" viewBox="0 0 380 200" preserveAspectRatio="none" aria-hidden="true">
        <defs>
            <linearGradient id={u} x2="0" y2="1">
                <stop stopColor="#9083ce"/><stop offset=".52" stopColor="#c0b6ef"/><stop offset=".93" stopColor="#ffd5dc"/>
            </linearGradient>
            <path id={u+'s'} d="m0-9 3 5.7 6.5 1L5 2l.8 6L0 5l-5.8 3 .8-6-4.5-4.3 6.5-1Z" fill="#ffde80" stroke="#fff3bb" strokeWidth="2" strokeLinejoin="round"/>
        </defs>
        <rect width="380" height="200" fill={'url(#'+u+')'}/>
        <g fill="#fffcf4">
            <path d="M-5 134q10-29 37-19c13-35 61-29 69 2q26-4 36 19 28-15 43 5 11-13 26-10c8-23 43-27 61-11q12-36 50-22 21-39 68-20v125H-5Z" opacity=".37"/>
            <path d="M-5 146q25-24 50-9 14-24 37-7c21-13 34-12 49 8q37-8 47 24 22-18 49 1c27-17 47-13 57 2 9-16 22-22 43-17q12-32 55-29v84H-5Z" opacity=".72"/>
            <path d="M0 185q18-13 48-7c29-18 65-13 85 0q25-15 60 2 28-8 48 2c13-23 42-30 65-11q13-16 34-11 13-21 43-18v65H0Z"/>
            {Array.from({length:34},(_,i)=><circle key={i} cx={(i*73)%379} cy={5+(i*i*19)%162} r={i%3===0?1.55:1} opacity=".77"/>)}
            {[[38,86],[114,53],[187,28],[231,149],[365,105],[154,134],[299,18]].map(([x,y])=><path key={x} transform={'translate('+x+' '+y+')'} d="M0-8Q1-1 6 0Q1 1 0 8Q-1 1-6 0Q-1-1 0-8"/>)}
        </g>
        <path d="M0 0h68Q15 55 18 146L0 155Z M380 0h-50q48 67 40 123l10 7Z" fill="#8471b9" opacity=".45"/>
        <path d="M0 0h380v12q-19 20-40 3-23 24-47 1-24 23-50 1-23 21-51-1-24 23-50 0-25 23-51 1-23 23-48-1Q17 36 0 18Z" fill="#fffaf2" opacity=".88"/>
        {[[25,58],[134,32],[318,40],[361,69]].map(([x,y],i)=><g key={x}><path d={'M'+x+' 0V'+y} stroke="#fff5d4" strokeWidth="1.4"/>
            <circle cx={x} cy={y-14} r="2.5" fill="#fff"/>
            <use href={'#'+u+'s'} transform={'translate('+x+' '+y+') scale('+(i===1?.66:1)+')'}/>
        </g>)}
        <path d="M283 24a14 14 0 1 0 15 18q-18 6-15-18" fill="#fff1ac" stroke="#fff7d7" strokeWidth="1.5"/>
        <g transform="translate(83 153)">
            <ellipse cy="16" rx="61" ry="10" fill="#b696c7" opacity=".22"/>
            <path d="M-56 0v10c0 13 112 13 112 0V0Z" fill="var(--pet-stripe-a)" stroke="white" strokeWidth="2"/>
            {[-48,-32,-16,0,16,32,48].map(x=><path key={x} d={'M'+x+' 1v'+(16-x*x/390)} stroke="#fff" opacity=".55" strokeWidth="7"/>)}
            <ellipse rx="56" ry="10" fill="var(--pet-accent-soft)" stroke="#fff" strokeWidth="3"/>
            <ellipse rx="29" ry="5" fill="#73415e" opacity=".15"/>
        </g>
    </svg>;
}
