import React from 'react';

/** A single inert background behind the grid. Its colours come from the active home. */
export const WidgetHorizon=React.memo(function WidgetHorizon(){
    return <div className="widget-horizon" aria-hidden="true">
        <svg className="widget-sky" viewBox="0 0 390 202" preserveAspectRatio="xMidYMin slice" fill="white">
            <path d="M-20 94Q161 102 310 15" stroke="white" strokeOpacity=".52" fill="none"/>
            <path d="M-25 125Q173 113 271 19" stroke="white" strokeOpacity=".36" fill="none" strokeDasharray="3 6"/>
            <circle cx="131" cy="78" r="3"/><circle cx="245" cy="48" r="5"/>
            <path d="M203 47q0 11 9 11-9 0-9 11 0-11-9-11 9 0 9-11M339 116q0 7 6 7-6 0-6 7 0-7-6-7 6 0 6-7"/>
            <path opacity=".35" d="M390 65c-28-4-35 19-35 19-24-11-41 5-44 15h79Z"/>
        </svg>
        <svg className="widget-hills" viewBox="0 0 390 200" preserveAspectRatio="xMidYMax slice">
            <circle cx="299" cy="105" r="61" fill="#fff6cf" opacity=".22"/>
            <circle cx="299" cy="105" r="42" fill="#fff6cf" opacity=".89"/>
            <path fill="var(--hill-far)" d="M0 89q60-33 136 11t144 0T403 82V200H0Z"/>
            <path fill="var(--hill-mid)" d="M0 116q76-19 160-3t123 9 107-20v98H0Z"/>
            <g fill="var(--hill-near)">
                <path d="M0 105C95 96 129 173 247 147Q352 117 390 125V200H0Z"/>
                <path d="M64 123V81h30v45M60 81l19-18 19 18Z"/>
                <path d="M95 122v-17h21v24m-24-24 13-13 15 13Z"/>
                <path d="M78 67V46h2v21zm2-21 16 5-16 5M34 112l8-24 8 24M124 131l9-30 10 33M15 110l7-16 7 16M338 135l9-28 11 26M356 133l14-41 12 42"/>
            </g>
            <g fill="#fff3c5">
                <path d="M75 96v-6a4 4 0 0 1 8 0v6zm24 17v-5h5v5zm9 0v-5h4v5z"/>
                <circle cx="43" cy="132" r="2"/><circle cx="145" cy="165" r="1.5"/><circle cx="324" cy="144" r="2.2"/>
                <path d="M32 52q0 9 7 9-7 0-7 9 0-9-7-9 7 0 7-9m199 35q0 8 6 8-6 0-6 8 0-8-6-8 6 0 6-8"/>
            </g>
            <path d="M0 153q104-14 173 24t217-30v53H0Z" fill="var(--board-ink)" opacity=".1"/>
            <path d="M159 68q8-5 16 3 4-9 13-8m-48-9q5-3 10 2 3-5 8-5" fill="none" stroke="var(--board-ink)" opacity=".4" strokeWidth="1.6" strokeLinecap="round"/>
        </svg>
    </div>;
});
