import React from 'react';
import { Eye, Sparkle, type FishDrawing } from './FishDrawingParts';
import { pastelFishDrawings } from './PastelFishDrawings';
import { winterFishDrawings } from './WinterFishDrawings';
import type { FishHats } from '../../utils/vrWorld/fishingMarket';

export const fishDrawings: Record<string, FishDrawing> = {
    ...pastelFishDrawings,
    ...winterFishDrawings,
    winterberry: {
        hat: [137, 30],
        art: <>
            <g className="fish-vector-tail">
                <path fill="#f7747b" d="M86 64C74 44 75 19 43 14C23 10 14 19 19 30C23 38 13 40 14 49C14 66 49 66 53 69C36 74 19 82 21 93C23 101 30 96 35 105C48 125 74 100 86 64Z"/>
                <path fill="#ffb0a1" d="M76 59C66 35 50 23 31 22C40 27 34 35 30 40C25 49 58 47 76 59ZM75 74C56 87 36 77 34 92C48 89 47 105 57 98Q68 90 75 74Z"/>
                <path fill="#ffe4ce" d="M68 53C59 41 48 34 36 32C47 43 53 41 68 53ZM66 80Q50 83 47 94Q57 88 66 80Z"/>
                <path fill="#ef6067" d="M85 69C53 66 38 43 14 53C3 58 13 64 11 71C8 83 23 82 36 78C21 89 31 93 27 102C21 115 41 120 56 107Q70 95 85 69Z"/>
                <path fill="#ff9996" d="M65 71Q29 54 19 62C12 72 44 68 65 71ZM68 76C56 83 29 88 36 103Q41 109 54 96Z"/>
                <path fill="#ffcdc0" d="M57 81Q40 89 40 98Q52 90 57 81Z"/>
            </g>
            <path fill="#f57376" d="M80 54C83 42 57 23 75 20C82 19 87 10 95 12C117 13 131 35 123 46ZM104 91C108 102 92 116 103 117C128 122 141 110 137 96Z"/>
            <path fill="#ffaaa6" d="M99 44C96 32 75 23 89 21Q97 19 104 28Q113 43 113 48Z"/>
            <path fill="#ffc4a9" d="M66 66C87 52 93 27 132 27C159 27 174 44 177 60C187 62 187 72 177 74C163 112 109 113 86 90Q76 79 66 75Z"/>
            <path fill="#fff0d6" d="M81 63C92 46 98 27 132 27C160 27 176 47 177 63Q182 66 176 70C168 91 151 96 127 96C103 96 91 84 81 74Z"/>
            <path fill="#ff9a91" d="M64 65Q78 59 90 45C95 52 90 61 98 64C109 70 106 82 100 87Q85 80 64 73Z"/>
            <path fill="#ef6067" d="M93 42C110 25 139 20 158 35C164 41 158 52 149 50C141 48 140 58 129 55C117 53 123 43 114 46C101 51 96 48 93 42Z"/>
            <path fill="#ffa8a1" d="M107 36Q122 27 135 31Q139 33 133 34Q122 33 111 39C106 41 102 40 107 36Z"/>
            <ellipse fill="#ffb6ac" cx="141" cy="34" rx="2.7" ry="2"/>
            <path fill="#f47b7e" d="M123 70C115 67 102 76 100 87C98 94 107 91 110 94C121 104 135 77 123 70Z"/>
            <path fill="#ffb4a3" d="M121 74Q108 78 106 87Q120 83 121 74Z"/>
            <ellipse cx="147" cy="74" rx="7" ry="3.8" fill="#ffb6a8"/>
            <Eye x={153} y={63}/>
            <path fill="#f69085" d="M175 62C180 58 185 60 183 65L180 67Q184 71 179 73Q174 74 174 69Z"/>
        </>,
    },
    'frost-jelly': {
        hat: [109, 21],
        art: <>
            <g className="fish-vector-tail">
                <path fill="#b1afdf" d="M62 61C40 75 63 90 43 104C38 108 44 110 51 106C65 99 55 80 72 70ZM100 68C72 92 110 100 84 117C78 124 101 123 103 108C105 98 95 94 111 70ZM132 62C160 75 131 93 159 105C168 111 148 114 142 105C133 91 143 84 126 71Z"/>
                <path fill="#bce5f1" d="M84 62C94 80 64 91 77 106C88 119 63 118 60 101C57 86 80 79 65 66ZM121 63C117 79 143 85 132 106C125 118 111 115 116 108C131 90 93 86 108 63Z"/>
                <path fill="#e3f5f5" d="M79 76C78 84 65 89 65 99Q63 88 79 76ZM118 84C125 88 129 94 126 100Q125 91 118 84Z"/>
            </g>
            <path fill="#c9c5ee" d="M38 56C36 79 47 87 61 79Q75 95 90 82Q108 97 125 81C145 93 166 72 161 57Z"/>
            <path fill="#8dcbe7" d="M31 61C33 30 64 9 100 9C138 9 168 33 169 62C170 77 154 76 148 73C133 68 140 84 124 81C111 79 116 71 102 78C81 89 79 69 68 75C56 83 52 69 42 73Q29 74 31 61Z"/>
            <path fill="#acdff0" d="M32 55C39 26 67 9 100 9C136 9 163 28 168 57C170 73 152 62 145 67C134 76 127 72 120 69Q113 65 105 71C91 82 80 63 69 68C57 75 54 67 46 66Q30 66 32 55Z"/>
            <path fill="#d0eff2" d="M45 38C60 17 88 11 112 15C133 18 151 29 154 41C155 50 138 39 130 41C117 46 107 42 98 41C79 39 76 44 66 42C52 38 38 48 45 38Z"/>
            <g fill="#fffdf3">
                <path d="M53 33Q60 25 72 22Q78 21 76 25Q64 30 57 36Q50 39 53 33Z"/>
                <circle cx="48" cy="42" r="2.7"/>
                <circle cx="135" cy="29" r="2.3"/>
                <circle cx="64" cy="47" r="2"/>
                <circle cx="144" cy="39" r="3.3"/>
            </g>
            <Sparkle x={100} y={29} size={1.42}/><Sparkle x={117} y={35} size={.55}/>
            <Eye x={79} y={55}/><Eye x={121} y={55}/>
            <g fill="#f8b6c3"><ellipse cx="68" cy="62" rx="6.3" ry="3.3"/><ellipse cx="132" cy="62" rx="6.3" ry="3.3"/></g>
        </>,
    },
    'aurora-sail': {
        hat: [142, 49],
        art: <>
            <g className="fish-vector-tail">
                <path fill="#87b6db" d="M68 71C48 65 46 29 11 23C4 22 7 28 12 33C25 47 12 61 33 73C19 78 12 89 9 104Q7 112 15 107C32 94 42 107 61 80Z"/>
                <path fill="#88d4cf" d="M14 28C34 35 36 54 48 66C22 58 33 48 14 28ZM16 100Q21 87 47 81C39 92 29 90 16 100Z"/>
                <path fill="#c0eedc" d="M24 40Q36 50 39 59Q32 57 24 40ZM24 94L36 87Q34 91 24 94Z"/>
            </g>
            <path fill="#8aabdc" d="M56 71C66 53 47 37 52 16C54 8 61 23 75 16C93 6 109 7 120 20C130 32 126 44 151 58Z"/>
            <path fill="#89d8d1" d="M52 16Q53 10 62 16C79 25 83 2 108 12C128 20 124 39 138 47C121 47 117 31 104 32C87 32 82 53 59 44Q50 30 52 16Z"/>
            <path fill="#bcf0dc" d="M53 17C72 33 82 5 107 12Q116 15 121 23C99 8 84 47 55 31Q52 22 53 17Z"/>
            <path fill="#a6cbee" d="M70 65C75 50 96 61 101 31C112 54 130 47 141 59Z"/>
            <path fill="#7ea8d1" d="M99 81C98 99 70 96 59 114Q57 118 62 117C94 110 113 117 127 87Z"/>
            <path fill="#a5e3dc" d="M103 91C91 110 83 102 69 112Q110 108 116 90Z"/>
            <path fill="#bee3ed" d="M41 69C82 64 93 40 138 47C152 49 162 54 170 64L192 58Q199 57 193 63L173 75C156 102 115 102 84 90C66 82 50 81 41 78Z"/>
            <path fill="#80acd8" d="M41 69C82 64 93 40 138 47C152 49 162 54 170 64L192 58Q199 57 193 63L171 72C143 74 132 86 99 80C74 75 63 80 41 76Z"/>
            <path fill="#fff0ba" d="M67 78C94 74 113 96 157 78C144 94 112 96 93 87Q79 81 67 78Z"/>
            <path fill="#b0eada" d="M57 71C85 67 110 44 137 55C108 53 98 79 57 71Z"/>
            <path fill="#90c4e5" d="M126 73C110 70 94 84 77 98C72 103 81 102 88 101C112 98 127 87 126 73Z"/>
            <path fill="#b5eae3" d="M121 77Q102 82 88 96Q108 93 121 77Z"/>
            <Sparkle x={94} y={27}/><Sparkle x={74} y={38} size={.45}/><Sparkle x={119} y={60} size={.6}/>
            <circle fill="#fff4cd" cx="90" cy="64" r="2.6"/>
            <circle fill="#fff4cd" cx="100" cy="60" r="1.6"/>
            <Eye x={148} y={64}/>
            <ellipse fill="#f7b6b2" cx="142" cy="74" rx="6" ry="3"/>
        </>,
    },
    'pine-puffer': {
        hat: [133, 21],
        art: <>
            <g className="fish-vector-tail">
                <path fill="#ffc66f" d="M65 65C49 63 26 33 18 50C16 54 19 58 15 61C11 65 12 72 16 75C21 79 16 85 22 89C34 98 50 73 65 72Z"/>
                <path fill="#ffe5a6" d="M51 66Q31 49 25 53Q22 59 51 66ZM46 69Q17 62 19 69Q20 74 46 69ZM48 72Q25 77 25 83Q29 88 48 72Z"/>
            </g>
            <path fill="#80ba94" d="M64 48Q37 28 58 29Q58 15 77 29Q74 6 95 20Q107 0 114 16Q136 4 135 25Q158 17 156 43ZM53 54Q25 45 43 67Q24 85 52 85Q41 109 68 101Q66 122 90 110Q109 134 115 112Q140 125 140 100Z"/>
            <path fill="#ffdb8a" d="M40 66C40 38 72 16 108 16C147 16 173 39 173 68C173 98 145 115 110 115C69 115 40 92 40 66Z"/>
            <path fill="#fff0c4" d="M40 66C40 38 72 16 108 16C147 16 173 39 173 68C173 89 146 107 112 107C73 107 40 86 40 66Z"/>
            <path fill="#a9d9a3" d="M40 66C40 38 72 16 108 16C147 16 173 39 173 68Q166 64 159 68C146 77 145 69 131 72C115 74 118 86 102 83C88 80 90 89 76 85Q54 82 40 66Z"/>
            <path fill="#cce8b8" d="M54 43C66 26 85 19 109 19C130 19 148 29 155 41Q135 28 113 32C95 36 83 32 54 43Z"/>
            <g fill="#76b891">
                <path d="M59 48Q59 40 69 46Q78 50 78 60Q63 60 59 48ZM82 34Q81 29 90 32Q101 35 101 47Q85 46 82 34ZM85 56Q86 49 98 56Q106 61 105 71Q88 68 85 56ZM108 38Q106 31 116 36Q125 40 125 50Q111 49 108 38ZM64 66Q64 61 71 64Q79 67 80 76Q66 75 64 66Z"/>
                <circle cx="123" cy="59" r="3"/>
            </g>
            <path fill="#fff5d1" d="M68 34Q76 26 88 25Q94 25 90 28L71 37Q65 39 68 34Z"/>
            <circle cx="96" cy="24" r="2" fill="#fff5d1"/>
            <path fill="#ffc773" d="M117 73C118 68 109 67 99 74C91 80 91 87 98 89Q107 100 117 83Q122 77 117 73Z"/>
            <path fill="#ffe4a6" d="M111 74Q97 77 98 84Q101 88 111 74Z"/>
            <Eye x={145} y={54}/>
            <ellipse cx="142" cy="66" rx="7.5" ry="3.6" fill="#f9aa94"/>
            <path fill="#ffae83" d="M169 62C176 58 182 63 177 67C182 73 173 76 169 71Q165 67 169 62Z"/>
        </>,
    },
    'stardust-seahorse': {
        hat: [123, 24],
        art: <>
            <g className="fish-vector-tail">
                <path fill="#f28e71" d="M84 53C71 44 51 42 54 55C58 62 47 61 52 72C57 77 53 85 62 85Q73 84 86 74Z"/>
                <path fill="#ffc295" d="M82 61Q58 48 61 56Q60 60 82 61ZM77 65Q53 61 58 68Q59 71 77 65ZM79 68Q58 74 63 79Q68 82 79 68Z"/>
            </g>
            <path fill="#f48f6e" d="M88 53C66 49 70 38 81 37C65 27 78 20 90 26C85 11 99 8 106 19C114 1 126 7 125 20Q139 14 136 28Z"/>
            <path fill="#ffb674" d="M75 54C80 29 106 13 129 20C142 23 148 30 148 41L160 43C169 37 173 58 162 58L135 54C129 57 120 58 115 56C139 95 102 120 72 122C46 124 27 113 33 95C36 85 51 81 59 88C67 95 62 106 55 104C51 103 56 95 50 95C42 95 45 111 64 107C84 104 87 89 78 79Q69 70 75 54Z"/>
            <path fill="#ffda8b" d="M79 49C86 27 110 16 130 22C143 26 150 40 145 47C134 55 119 49 110 52C92 62 117 91 83 109C69 117 54 116 46 112C71 115 94 97 84 79Q74 62 79 49Z"/>
            <path fill="#fff0bc" d="M116 48Q127 56 135 50L161 54Q166 55 164 58L135 54Q126 60 115 56C139 95 102 120 72 122Q62 122 58 121C90 119 115 95 106 70Q102 57 116 48Z"/>
            <path fill="#fb9878" d="M162 43C169 38 173 58 163 58Q158 52 162 43Z"/>
            <path fill="#fff5cd" d="M98 30Q110 21 124 25C127 26 125 29 122 29Q111 28 101 33Q94 35 98 30Z"/>
            <circle cx="92" cy="37" r="2.4" fill="#fff5cd"/>
            <path fill="#f99170" d="M90 55C79 49 74 44 66 46C59 48 65 61 82 66Z"/>
            <path fill="#fffbda" d="M89 52Q92 46 95 52L99 59L107 60Q114 61 109 66L102 72L103 80Q104 86 98 83L91 79L83 83Q77 86 78 80L80 71L74 65Q69 60 76 59L85 58Z"/>
            <path fill="#ffe798" d="M78 80L80 71L74 65Q83 70 92 68L109 61L102 72L103 80Q104 86 98 83L91 79L83 83Q77 86 78 80Z"/>
            <Eye x={132} y={38}/>
            <ellipse fill="#fb9b85" cx="124" cy="47" rx="7" ry="3.4"/>
            <Sparkle x={90} y={98} size={.7}/><Sparkle x={74} y={110} size={.43}/>
        </>,
    },
};

/** The origin is the centre of the fleece where it rests on the fish. */
export function SantaFishHat() {
    return <g className="fish-santa-hat">
        <path fill="#ce4351" d="M-25-1C-25-10-21-25-14-31C-6-40 9-37 16-30Q25-21 26-2Z"/>
        <path fill="#f36b68" d="M-20-8Q-12-31 2-27Q14-24 18-6L25-5C21-28 8-40-11-37Q-28-35-34-17L-28-14Q-22-23-14-22Z"/>
        <circle fill="#ffefd6" cx="-32" cy="-13" r="8.2"/>
        <circle fill="#fffdf5" cx="-33" cy="-15" r="6.8"/>
        <path fill="#f4d8cc" d="M-27-5Q-3-12 27-6Q33 6 24 8Q0 4-24 8Q-33 7-27-5"/>
        <path fill="#fffdf5" d="M-27-7Q-4-14 25-8Q33-5 27 4Q0 0-28 5Q-33-2-27-7"/>
        <path fill="#51987c" d="M13-5Q4-6 3-15Q12-15 14-8Q16-16 23-16Q22-7 13-5"/>
        <circle fill="#cf344a" cx="13" cy="-6" r="3.6"/><circle fill="#ff756e" cx="18" cy="-5" r="3"/>
    </g>;
}

type Props = FishHats & {
    name: string;
    drawing: FishDrawing;
    size: number;
    silhouette?: boolean;
    animated?: boolean;
};

export function FishDrawingArt({ name, drawing, size, silhouette, animated, halloweenHat, christmasHat }: Props) {
    const [x, y] = drawing.hat;
    const hat = (halloweenHat || christmasHat) && !silhouette;
    return (
        <span role="img" aria-label={silhouette ? '尚未发现的鱼影' : name + (hat ? halloweenHat ? ' · 万圣节帽子' : ' · 圣诞帽' : '')}
            className={`fish-art fish-art--vector${silhouette ? ' is-unknown' : ''}${animated ? ' is-swimming' : ''}`}
            style={{ width: size, height: size * .65 }}>
            <svg width="100%" height="100%" viewBox="0 0 200 130" aria-hidden="true">
                <g transform={hat ? 'translate(16 23) scale(.84)' : undefined}>
                    {drawing.art}
                    {hat && !halloweenHat && <g transform={`translate(${x} ${y}) rotate(8)`}><SantaFishHat/></g>}
                    {hat && halloweenHat && <g className="fish-vector-hat" transform={`translate(${x} ${y}) rotate(10)`}>
                        <path d="M-21-2Q-7-46 0-42L17-35 9-34 21 0Z" fill="#725984"/>
                        <path d="M-15-14Q0-10 15-15L18-5Q1 0-18-5Z" fill="#f6bf78"/>
                        <ellipse rx="32" ry="7" fill="#5e4c74"/>
                        <rect x="-5" y="-12" width="10" height="8" rx="2" fill="#ffdf84"/>
                    </g>}
                </g>
            </svg>
        </span>
    );
}
