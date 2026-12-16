import React from 'react';

const chapters = {care:'照顾', travel:'旅途', journal:'手记', settings:'感知'};
type Chapter = keyof typeof chapters;

// Solid shapes share the stage's two palettes. Keep the marks independent of the user's backdrop.
function Vignette({section}: {section:Chapter}) {
    const pearl = '#fff9ec', light = '#ffe1a2', blue = '#8299d7', shadow = '#596ba8';
    switch(section) {
        case 'care':
            return <g transform="translate(98 5)">
                <ellipse cx="34" cy="59" rx="39" ry="5" fill={shadow} opacity=".36"/>
                <path fill={blue} fillRule="evenodd" d="M51 31C83 16 82 54 51 52ZM54 36C74 24 75 46 54 46Z"/>
                <path fill={pearl} d="M9 31Q6 18 11 6Q13 3 25 13Q32 11 39 13Q51 2 53 7Q57 20 54 30Q52 39 33 40Q12 40 9 31Z"/>
                <path fill="#edb0a6" d="M13 11L19 16L12 19ZM50 11L44 16L51 19Z"/>
                <path fill="#645578" d="M19 23Q23 26 26 22Q24 29 19 23M37 22Q40 26 45 23Q40 29 37 22M29 25Q32 24 34 25L32 27Z"/>
                <g fill="#f9c2ad"><ellipse cx="17" cy="27" rx="4" ry="1.8"/><ellipse cx="46" cy="27" rx="4" ry="1.8"/></g>
                <path fill={shadow} d="M3 31H62Q61 60 32 60Q6 60 3 31Z"/>
                <path fill={blue} d="M3 31H57Q54 53 26 54Q6 54 3 31Z"/>
                <path fill={light} d="M1 30H64L62 34H3ZM31 36Q32 44 39 45Q32 46 31 52Q30 46 23 45Q30 44 31 36"/>
                <rect x="12" y="28" width="10" height="10" rx="5" fill={pearl}/>
                <rect x="41" y="28" width="10" height="10" rx="5" fill={pearl}/>
                <path fill={pearl} d="M-4 56Q33 60 71 56Q68 63 33 63Q0 63 -4 56Z"/>
            </g>;
        case 'travel':
            return <g transform="translate(88 2)">
                <path fill={shadow} d="M0 43L88 40L62 59L22 61Z"/>
                <path fill={blue} d="M0 43L44 54L22 61Z"/>
                <path fill="#adbef5" d="M22 61L45 47L88 40L62 59Z"/>
                <path fill={pearl} d="M38 1Q30 23 7 39Q22 35 39 39Z"/>
                <path fill="#becbf3" d="M39 39L23 35L38 1Z"/>
                <path fill={light} d="M42 9L75 35L43 45Z"/>
                <path fill="#e7ac80" d="M42 9L53 33L43 45Z"/>
                <path fill={pearl} d="M42 0Q54 -3 64 4Q52 3 42 7ZM-11 61Q17 65 44 60Q62 57 92 62Q66 60 49 64Q23 68 -11 61Z"/>
                <path fill={shadow} opacity=".6" d="M16 69Q41 64 70 66Q44 70 16 69Z"/>
            </g>;
        case 'journal':
            return <g transform="translate(87 2)">
                <path fill={shadow} d="M0 24Q18 21 40 30Q55 21 80 24L85 62Q62 59 43 67H36Q19 59 -4 62Z"/>
                <path fill={pearl} d="M2 20Q21 15 40 27Q56 16 78 20L81 57Q60 54 40 63Q24 54 -1 57Z"/>
                <path fill="#d3d9f7" d="M3 21Q13 47 40 62L40 27Q57 16 78 20Q56 21 50 38L40 62Q26 54 0 56Z"/>
                <path fill={blue} d="M19 18L26 20L24 36L20 32L16 34Z"/>
                <path fill="#e3a576" d="M53 50Q66 15 81 9Z"/>
                <path fill={light} d="M60 37Q56 5 93 0L86 16L78 20L84 20Q77 33 60 37Z"/>
                <path fill="#edb47e" d="M60 37Q70 14 93 0L79 14L76 21L71 22L66 31Z"/>
                <path fill="#ecad8a" d="M35 61L40 63L40 73L37 70L34 73Z"/>
            </g>;
        case 'settings':
            return <g transform="translate(80 1)">
                <path fill={light} d="M80 1A17 17 0 1 0 96 23A19 19 0 0 1 80 1"/>
                <path fill={blue} d="M39 37L42 38L24 68H20ZM41 40L45 37L66 68H61ZM41 41H45V70H41Z"/>
                <g transform="rotate(-23 40 31)">
                    <path fill={shadow} d="M1 28H29V39H1Z"/>
                    <path fill={blue} d="M15 25L65 21V46L15 42Z"/>
                    <path fill={shadow} d="M15 36L65 39V46L15 42Z"/>
                    <path fill={light} d="M-1 25H5V42H-1ZM60 19H68V48H60ZM21 24H25V43H21Z"/>
                    <ellipse fill={pearl} cx="67" cy="33.5" rx="4" ry="14.5"/>
                </g>
                <circle fill={shadow} cx="43" cy="39" r="7"/><circle fill={light} cx="43" cy="39" r="4"/>
            </g>;
    }
}

export function TideChapter({section}: {section:Chapter}) {
    return <div className="tide-chapter">
        <h2>{chapters[section]}</h2>
        <svg viewBox="0 0 224 80" aria-hidden="true">
            <path fill="var(--tide-mist)" d="M0 62Q29 46 58 52Q80 19 112 35Q148 4 176 36Q201 32 224 58Q196 51 160 64Q124 78 85 66Q51 54 0 62Z"/>
            <path fill="var(--tide-haze)" d="M23 65Q43 48 63 58Q78 37 110 55Q158 69 173 48Q195 32 205 55Q216 56 224 65Q190 56 155 70Q132 78 74 65Q48 59 23 65Z"/>
            <g fill="var(--tide-tint)">
                <path d="M69 16Q70 26 76 27Q70 28 69 38Q68 28 62 27Q68 26 69 16M198 29Q199 37 204 38Q199 39 198 47Q197 39 192 38Q197 37 198 29"/>
                <circle cx="35" cy="46" r="1.4"/><circle cx="90" cy="8" r="1.5"/><circle cx="185" cy="15" r="1.2"/>
            </g>
            <Vignette section={section}/>
            <path fill="white" d="M79 43Q80 49 84 50Q80 51 79 58Q78 51 74 50Q78 49 79 43M179 43Q180 54 186 55Q180 56 179 65Q178 56 172 55Q178 54 179 43"/>
        </svg>
    </div>;
}

export function TideBlank({section,onGo,canInvite}: {section:Exclude<Chapter,'settings'>;onGo:()=>void;canInvite?:boolean}) {
    const journal = section==='journal';
    return <div className="tide-blank">
        <svg viewBox="0 0 112 78" aria-hidden="true">
            <path fill="var(--tide-soft)" d="M0 58Q8 42 22 46C18 30 39 17 57 26C70 13 94 28 92 46Q107 44 112 58Q58 67 0 58Z"/>
            <g transform="translate(48 39) rotate(-10)">
                <rect x="-20" y="-8" width="51" height="35" rx="4" fill="#8ea5dc"/>
                <path d="M-20 -6L5 16L31 -6Q31 -9 26 -9H-16Q-19 -9 -20 -6" fill="#ccd9ff"/>
                <path fill="#ffe3ac" d="M5 -1L8 5L15 7L9 11L10 18L5 15L-1 18L0 11L-5 7L2 5Z"/>
            </g>
            <path fill="var(--tide-tint)" d="M84 2Q85 13 92 14Q85 15 84 26Q83 15 76 14Q83 13 84 2M19 16L21 22L26 24L21 26L19 33L17 26L12 24L17 22Z"/>
        </svg>
        <h3>{journal?'等第一篇手记':canInvite?'邀请一位伙伴':'还没有伙伴'}</h3>
        <p>{journal?'给伙伴喂份点心，记下今天的第一件小事。':canInvite?(section==='care'?'一起吃点心，或出门做点事。':'伙伴旅行归来，就能收到明信片。'):'去「神经链接」创建角色，就能邀请 TA 出勤。'}</p>
        {(journal||canInvite)&&<button type="button" onClick={onGo}>{journal?'去照顾':'去选出勤伙伴'}</button>}
    </div>;
}
