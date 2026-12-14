import React, {useId} from 'react';

// The islets are always in the same place. Region buttons, names and the visit
// count are HTML so text stays readable when the scene changes size.
function Gleam({x,y,r=4,ink='#fff9dc'}:{x:number;y:number;r?:number;ink?:string}) {
    return <path transform={'translate('+x+' '+y+') scale('+r/8+')'} fill={ink}
        d="M0 -10C.7 -3 1 -1 7 0C1 1 .7 3 0 10C-.7 3 -1 1 -7 0C-1 -1 -.7 -3 0 -10Z"/>;
}

function Surf({x,y,w=60}:{x:number;y:number;w?:number}) {
    return <g transform={'translate('+x+' '+y+') scale('+w/60+' 1)'}>
        <ellipse rx="70" ry="9" cy="2" fill="#d5f7ff" opacity=".22"/>
        <ellipse rx="61" ry="6.5" cy="2" fill="#fffef6" opacity=".63"/>
        <ellipse rx="55" ry="5.5" cy="2" fill="#627fb9" opacity=".64"/>
        <path fill="#f9feff" d="M-69 8Q-36 12 -12 10Q-32 13 -69 8M27 10Q52 9 64 6Q59 10 27 10Z"/>
        <path fill="#fff8d6" opacity=".64" d="M-34 6L31 4L32 6L4 7L16 8L-25 10L-15 8Z"/>
    </g>;
}

function North(){
    return <g transform="translate(168 88)">
        {/* Each ridge has one sunlit plane, a single shaded face and a snowcap. */}
        <path fill="#bbcff2" d="M-63 0L-33 -45L-3 0Z"/>
        <path fill="#819ad2" d="M-33 -45L-37 0H-3Z"/>
        <path fill="#f8fbff" d="M-47 -24L-33 -45L-19 -24L-29 -29L-34 -23L-36 -31Z"/>
        <path fill="#bad1f5" d="M8 0L42 -51L65 0Z"/>
        <path fill="#7c95cc" d="M42 -51L37 0H65Z"/>
        <path fill="#f8fbff" d="M26 -27L42 -51L53 -26L44 -34L39 -25L37 -33Z"/>
        <path fill="#d4e4fa" d="M-38 0L9 -75L53 0Z"/>
        <path fill="#93abdd" d="M9 -75L4 0H53Z"/>
        <path fill="#fff" d="M-13 -40L9 -75L30 -39L18 -45L14 -38L8 -53L2 -35L-2 -45Z"/>
        <path fill="#637fb5" d="M-60 1Q-38 -20 -17 -14Q19 -29 40 -16L61 1Z"/>
        <path fill="#eaf2ff" d="M-59 0Q-38 -22 -17 -16Q19 -31 40 -17L52 -7Q32 -15 13 -10L-25 -8Q-36 -12 -59 0Z"/>
        <g transform="translate(-5 -2)">
            <path fill="#f8fbff" d="M-22 3V-17L-15 -25V-30L0 -48L15 -30V-25L22 -17V3Z"/>
            <path fill="#8a9fd0" d="M-17 -27L0 -52L17 -27L0 -40Z"/>
            <path fill="#afbeea" d="M-11 2V-15Q-11 -25 0 -31Q11 -25 11 -15V2Z"/>
            <path fill="#ffedb9" d="M-7 2V-15Q-7 -21 0 -26Q7 -21 7 -15V2Z"/>
            <path fill="#fffbed" d="M-3 2V-13Q-3 -17 0 -20Q3 -17 3 -13V2Z"/>
            <Gleam x={0} y={-52} r={6} ink="#ffdf97"/>
        </g>
        <path fill="#fbfcff" d="M-57 1Q-36 -5 -17 -1Q-3 -3 9 0Q33 -4 57 2Q-11 9 -57 1Z"/>
    </g>;
}

function West(){
    return <g transform="translate(76 185)">
        <path fill="#9d6781" d="M-60 1Q-42 -25 1 -26Q42 -25 60 2Z"/>
        <path fill="#f7ae8b" d="M-47 -12C-62 -20 -59 -41 -45 -44C-40 -62 -17 -66 -6 -51C12 -51 18 -30 5 -18Q-15 -4 -47 -12Z"/>
        <path fill="#e18581" d="M-47 -12Q-52 -15 -54 -21C-36 -15 -15 -28 -15 -58Q-10 -56 -6 -51C12 -51 18 -30 5 -18Q-15 -4 -47 -12Z"/>
        <path fill="#ffca99" d="M15 -10Q6 -23 16 -32Q22 -48 36 -42Q52 -42 51 -26Q62 -18 49 -9Z"/>
        <path fill="#e99782" d="M17 -10Q48 -17 43 -41Q53 -36 51 -26Q62 -18 49 -9Z"/>
        <path fill="#e6a07e" d="M-4 -37H17L30 -22V-3H-4Z"/>
        <path fill="#ffebc5" d="M-18 -4V-22L-4 -39L10 -22V-4Z"/>
        <path fill="#88506a" d="M-23 -21L-4 -43H16L35 -21H10L-4 -37L-18 -21Z"/>
        <path fill="#996482" d="M-57 2Q-39 -16 -11 -7Q4 -3 18 -7Q41 -13 55 2Z"/>
        <path fill="#f3a887" d="M-55 1Q-44 -12 -31 -8L-20 1ZM23 1Q29 -15 43 -9L54 1Z"/>
        <path fill="#ffe3b5" d="M-22 3L-5 -6H2L-9 3Z"/>
    </g>;
}

function East(){
    return <g transform="translate(313 170)">
        <path fill="#65b7a9" d="M9 -8L24 -48L37 -17L43 -31L58 1Z"/>
        <path fill="#39738b" d="M24 -48L38 -16L43 -31L58 1H28Z"/>
        <path fill="#86c8bc" d="M-59 2Q-32 -8 -14 -34Q-4 -44 10 -36L26 -25L45 -23L59 2Z"/>
        <path fill="#4784a0" d="M-34 2Q-10 -11 -3 -38L11 -35L26 -25L45 -23L59 2Z"/>
        <path fill="#fff7de" d="M-11 -32L-6 -65H6L10 -32Z"/>
        <path fill="#b7d4e1" d="M2 -32V-65H6L10 -32Z"/>
        <path fill="#487391" d="M-9 -51H8L9 -44H-10ZM-12 -66H12L8 -61H-8Z"/>
        <path fill="#55829b" d="M-7 -76H7V-66H-7Z"/>
        <path fill="#fff2bb" d="M-5 -76H5V-66H-5Z"/>
        <path fill="#55829b" d="M-10 -76L0 -86L10 -76Z"/>
        <path fill="#ffefc7" opacity=".67" d="M-6 -74L-88 -90L-90 -74L-6 -68Z"/>
        <path fill="#fff3d5" d="M-32 -10V-22L-22 -30L-12 -22V-10Z"/>
        <path fill="#dc8a7b" d="M-36 -21L-22 -32L-8 -21Z"/>
        <path fill="#39708c" d="M-35 1Q-26 -15 -11 -18Q-4 -21 9 -11L23 -17L49 2Z"/>
        <path fill="#78b9ad" d="M-58 2L-31 -12L-22 -2L-13 2ZM13 3Q19 -16 37 -8L52 2Z"/>
    </g>;
}

function South(){
    return <g transform="translate(221 290)">
        <path fill="#88729d" d="M-75 1Q-71 -28 -51 -26Q-43 -51 -19 -38Q3 -24 23 -40Q45 -53 54 -28Q71 -25 74 1Z"/>
        <path fill="#615582" d="M-75 1Q-70 -18 -53 -14Q-29 -10 -19 -38Q-2 -26 16 -37Q39 -12 61 -22Q74 -17 76 2Z"/>
        <path fill="#b96c7b" d="M-57 -16H50V0H-57Z"/>
        <path fill="#ffe2a2" d="M-51 -13H-22V-9H-51ZM23 -13H47V-9H23Z"/>
        <path fill="#56476e" d="M-66 -15L-50 -29H-22L-9 -15ZM11 -15L25 -26H46L60 -15Z"/>
        <path fill="#ffd190" d="M-1 -62V-80L1 -84L2 -62Z"/>
        {[0,1,2].map(i=><g key={i} transform={'translate(0 '+(-13-17*i)+') scale('+(1-i*.17)+')'}>
            <path fill="#b96374" d="M-19 -9H19V12H-19Z"/>
            <path fill="#ffdc99" d="M-12 -4H12V6H-12Z"/>
            <path fill="#58476f" d="M-31 -10Q-9 -9 0 -28Q9 -9 31 -10L21 -5H-21Z"/>
            <path fill="#efad83" d="M-31 -10Q0 -6 31 -10L21 -7H-21Z"/>
        </g>)}
        <path fill="#504568" d="M-79 2Q-57 -16 -36 -7L-9 -4H9L35 -5Q54 -17 79 2Z"/>
        <path fill="#ffce91" d="M-14 3L-8 -7H8L14 3Z"/>
        <path fill="#a66b7c" d="M-9 -5H9L10 -3H-10ZM-12 -1H12L13 1H-13Z"/>
        <g fill="#ffe4a3">
            <ellipse cx="-46" cy="-43" rx="2.5" ry="3.5"/>
            <ellipse cx="-26" cy="-55" rx="2" ry="3"/>
            <ellipse cx="31" cy="-53" rx="2.5" ry="3.5"/>
        </g>
    </g>;
}

function Clouds() {
    return <g fill="var(--sea-cloud)">
        <path opacity=".32" d="M0 12Q9 10 22 26Q42 21 52 39Q78 27 91 43Q103 34 122 54Q75 60 0 48ZM390 0Q376 0 365 11Q338 7 325 28Q298 24 277 50Q353 41 390 42Z"/>
        <path opacity=".56" d="M0 37Q24 29 35 45Q52 38 62 51Q81 46 97 59Q111 58 120 63Q58 56 0 67ZM390 20Q366 14 351 38Q337 29 321 43Q296 40 285 49Q257 45 249 57Q347 46 390 48Z"/>
        <path opacity=".65" d="M0 72Q4 61 18 62Q35 36 58 66Q74 59 90 75L111 77L0 81ZM390 51Q370 39 355 57Q334 47 317 61L268 64L390 68Z"/>
        <path opacity=".85" d="M390 267Q383 260 377 264Q371 249 360 253Q352 237 332 244Q326 236 323 237Q319 228 309 229Q319 218 338 230Q350 219 360 227Q369 206 390 210Z"/>
        <path opacity=".6" d="M0 223Q16 215 35 235Q60 222 71 247Q83 238 95 258Q116 261 128 279Q92 259 63 270Q39 251 0 268Z"/>
        <path d="M0 245Q24 221 46 249Q67 243 79 267Q116 252 122 291Q130 278 151 299Q119 288 111 302Q70 279 40 306L0 297Z" opacity=".46"/>
        <path d="M390 273Q377 257 368 262Q361 242 345 254Q322 257 322 267Q304 259 288 271Q339 263 348 295L390 292Z" opacity=".45"/>
    </g>;
}

function Fronds(){
    return <g>
        <g fill="var(--sea-leaf)">
            <path d="M0 256Q31 282 21 320Q46 276 77 282Q54 304 30 323Q57 305 81 316Q71 324 52 328Q88 318 107 338L0 354Z"/>
            <path d="M-3 272Q13 299 0 311ZM8 281Q-2 256 15 249Q25 258 8 281M16 288Q14 267 36 261Q41 276 16 288M28 303Q28 277 48 279Q48 292 28 303M73 320Q90 303 106 314Q92 325 73 320"/>
        </g>
        <g fill="var(--sea-foliage)">
            <path d="M0 267Q19 293 12 325Q24 299 50 297Q34 310 23 332Q59 310 67 329Q95 325 111 346H0ZM28 290Q26 263 58 254Q56 272 28 290"/>
        </g>
        <g fill="var(--sea-bloom)">
            <path d="M19 315Q21 291 36 270Q24 294 19 315M41 338Q49 306 73 298Q51 310 41 338Z"/>
            {[[35,263],[71,298],[19,310],[88,331],[50,323],[8,287]].map(([x,y],i)=>
                <g key={i} transform={'translate('+x+' '+y+') rotate('+(i%2?28:-25)+') scale('+(i%2?.68:1)+')'}>
                    <path d="M0 0Q-11 1 -7 -6Q-3 -9 0 -1Q-3 -13 4 -10Q9 -8 1 0Q11 -4 10 3Q8 8 1 1Q5 11 -2 10Q-8 8 0 1Q-9 7 -10 2Q-11 -1 0 0"/>
                    <circle r="2.3" fill="#ffd689"/>
                </g>)}
        </g>
    </g>;
}

export default function TideIslands() {
    const prefix='sea'+useId().replace(/\W/g,'');
    const paint=(name:string)=>'url(#'+prefix+name+')';
    return <svg viewBox="0 0 390 366" aria-hidden="true" focusable="false" className="ta-paint">
        <defs>
            <linearGradient id={prefix+'water'} x2="0" y2="1">
                <stop stopColor="var(--tide-paper)"/>
                <stop offset=".135" stopColor="var(--sea-sky)"/>
                <stop offset=".24" stopColor="var(--sea-horizon)"/>
                <stop offset=".38" stopColor="var(--sea-light)"/>
                <stop offset=".64" stopColor="var(--sea-mid)"/>
                <stop offset=".86" stopColor="var(--sea-deep)"/>
                <stop offset="1" stopColor="var(--tide-paper)"/>
            </linearGradient>
            <radialGradient id={prefix+'glow'}>
                <stop stopColor="#fffad5" stopOpacity=".92"/>
                <stop offset=".34" stopColor="#fff2c9" stopOpacity=".5"/>
                <stop offset="1" stopColor="#ffe8cb" stopOpacity="0"/>
            </radialGradient>
            <radialGradient id={prefix+'sheen'}>
                <stop stopColor="#ffead0" stopOpacity=".53"/>
                <stop offset="1" stopColor="#fff4ff" stopOpacity="0"/>
            </radialGradient>
            <linearGradient id={prefix+'fade'} x2="0" y2="1">
                <stop stopColor="var(--tide-paper)" stopOpacity="0"/>
                <stop offset="1" stopColor="var(--tide-paper)"/>
            </linearGradient>
        </defs>
        <path fill={paint('water')} d="M0 0H390V366H0Z"/>
        <circle fill={paint('glow')} cx="259" cy="56" r="56" opacity=".78"/>
        <circle fill="#fff9de" className="ta-sun" cx="259" cy="51" r="18"/>
        <path fill="#ffebc0" className="ta-crescent" d="M268 31A21 21 0 1 0 279 60A18 18 0 0 1 268 31Z"/>
        <Gleam x={272} y={45} r={4}/>
        <path fill="var(--sea-shadow)" opacity=".23" d="M0 75L23 65L42 73L73 63L116 83L164 64L190 73L230 76L253 83L282 72L298 76L321 70L333 73L368 55L390 67V90H0Z"/>
        <path fill="var(--sea-cloud)" d="M0 79Q95 83 201 82T390 80V84H0Z" opacity=".8"/>
        <ellipse fill={paint('sheen')} cx="215" cy="167" rx="70" ry="112" transform="rotate(23 215 167)"/>
        <ellipse fill={paint('sheen')} cx="222" cy="302" rx="102" ry="26"/>
        <g fill="white">
            {Array.from({length:68},(_,i)=>(
                <ellipse key={i} cx={(i*157+i*i*3)%390} cy={84+(i*31+i*i*2)%243}
                    rx={1.3+(i%8)*1.35} ry={.3+(i%4)*.12} opacity={.15+(i%5)*.08}/>
            ))}
            {Array.from({length:24},(_,i)=>(
                <ellipse key={i} cx={256-(i*79%140)*.44+(i*123%32)-11} cy={86+(i*79%140)}
                    rx={1.1+(i%6)*1.4} ry={.8} fill="#fff6cb" opacity={.38+(i%3)*.1}/>
            ))}
        </g>
        <Clouds/>
        <g fill="var(--sea-shadow)" opacity=".8">
            <path d="M62 89Q69 88 71 93Q76 88 82 89Q74 91 71 96Q69 92 62 89M86 78Q92 77 94 81Q98 77 103 78Q97 79 94 83Q90 79 86 78M49 73Q54 72 56 75Q58 73 63 73Q59 74 56 78Q53 74 49 73"/>
        </g>
        <path fill="none" stroke="#fff6d9" strokeWidth="1.65" strokeLinecap="round" strokeDasharray="1 5"
            d="M69 176C17 75 147 130 170 83C189 42 291 137 314 159S378 286 239 291C99 296 208 197 138 174C102 162 94 201 69 176"/>
        <Surf x={168} y={88} w={62}/><North/>
        <Surf x={76} y={185}/><West/>
        <Surf x={313} y={170}/><East/>
        <Surf x={221} y={290} w={81}/><South/>
        <g opacity=".44">
            <circle cx="313" cy="99" r="20" fill={paint('glow')}/>
            <circle cx="164" cy="75" r="15" fill={paint('glow')}/>
            <circle cx="220" cy="271" r="34" fill={paint('glow')}/>
        </g>
        <g transform="translate(189 190) rotate(7)">
            <ellipse cy="14" rx="22" ry="2.4" fill="#fffee9" opacity=".77"/>
            <path d="M-15 4L17 3L10 12H-8Z" fill="#766895"/>
            <path d="M-15 4L17 3L5 7Z" fill="#ffd795"/>
            <path d="M-1 1V-24Q-3 -14 -14 1Z" fill="#fffaf0"/>
            <path d="M1 1V-18L15 0Z" fill="#ffdfa8"/>
            <path d="M-1 -24L11 -23L-1 -19Z" fill="#f0937c"/>
        </g>
        <Fronds/><g transform="translate(390 30) scale(-.81 .92)"><Fronds/></g>
        {[[22,110,6],[102,34,4],[118,124,5],[24,222,4],[147,208,7],[237,183,4],[244,123,6],[348,71,6],[373,191,4],[313,237,6],[122,267,4],[286,316,6],[84,277,5],[273,223,4]].map(([x,y,r],i)=><g key={i}>
            <circle cx={x} cy={y} r={2.6*r} fill={paint('glow')} opacity=".56"/><Gleam x={x} y={y} r={r}/>
        </g>)}
        <rect y="308" width="390" height="58" fill={paint('fade')}/>
    </svg>;
}
