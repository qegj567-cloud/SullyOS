import React from 'react';

/** A punched paper ticket for the window seat. The same drawing stays with Caian's memory. */
export function ChristmasTicket({ width = 192 }: { width?: number }) {
    return <svg width={width} height={width * .55} viewBox="0 0 240 132" role="img" aria-label="彼方圣诞特快车票，靠窗座，等你坐好就发车"
        style={{ maxWidth: '100%', objectFit: 'contain' }}>
        <g transform="rotate(-6 120 66)" strokeLinejoin="round" strokeLinecap="round">
            <path d="M17 18H223Q229 18 229 24V57A9 9 0 0 0 229 75V108Q229 114 223 114H17Q11 114 11 108V75A9 9 0 0 0 11 57V24Q11 18 17 18Z" fill="#fff2cf" stroke="#74412f" strokeWidth="3"/>
            <path d="M23 28H217V49Q202 66 217 83V104H23V83Q38 66 23 49Z" fill="none" stroke="#c39253" strokeWidth="2"/>
            <path d="M171 19V113" fill="none" stroke="#ac7349" strokeWidth="2" strokeDasharray="3 5"/>
            <g fill="#22594e">
                <path d="M43 79V59H51V48H47V43H64V48H60V59H73V42H70V38H98V42H94V79Z"/>
                <path d="M101 53H146V79H101ZM99 48H148V52H99Z"/>
                <path d="M35 83H153" stroke="#22594e" strokeWidth="3"/>
            </g>
            <path d="M78 46H89V58H78ZM107 57H115V66H107ZM120 57H128V66H120ZM133 57H141V66H133Z" fill="#ffdd89"/>
            <path d="M42 69H146V76H42ZM43 70L33 79H43Z" fill="#ba4039"/>
            {[53, 83, 109, 138].map((x, i) => <circle key={x} cx={x} cy="77" r={i === 1 ? 9 : 6} fill="#f4c670" stroke="#433b35" strokeWidth="3"/>)}
            <path d="M116 35L118 40L124 41L118 43L116 48L114 43L108 41L114 40Z" fill="#c79535"/>
            <path d="M191 38L202 57H195L206 73H177L187 57H181Z" fill="#246250"/>
            <path d="M192 73V80M181 66Q193 69 199 61" stroke="#dba454" strokeWidth="3" fill="none"/>
            <circle cx="192" cy="38" r="4" fill="#c9383e"/>
            <text x="96" y="100" fill="#9e392f" fontSize="13" letterSpacing="3" textAnchor="middle" fontWeight="bold">彼方圣诞特快</text>
            <text x="191" y="97" fill="#9e392f" fontSize="12" textAnchor="middle" fontWeight="bold">靠窗</text>
        </g>
    </svg>;
}
