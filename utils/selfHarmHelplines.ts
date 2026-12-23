/**
 * 求助提示用的各地区热线。每个号码都逐条打开政府或热线运营机构自己的页面核对过，来源写在各地区上方。
 * 统一核实日期：2026-12-23。建议每半年复核一次，改号码时连同来源一起改；取舍见 docs/in-use-notices.md。
 *
 * - 有出入时以运营机构自己的页面为准。
 * - kind 为 text 的只收能直接发短信的号码；仅支持 WhatsApp 的渠道不收，按短信发出去到不了。
 * - languages 只写来源里写明的、在 hours 时段内能用的语言。
 */
export interface SelfHarmHelpline {
    /** 给用户看的名称，用该地区的常用语言；非中文地区另给 nameZh。 */
    name: string;
    nameZh?: string;
    /** 拨打的号码或短信号码，按当地习惯的写法。 */
    contact: string;
    kind: 'call' | 'text';
    /** 服务时段，24 小时写 '24h'，否则写当地时间的时段。 */
    hours: string;
    /** 服务语言，用 BCP 47 语言代码。 */
    languages: string[];
    /** 运营机构自己的官网或求助页；政府代发布、没有单独官网的不填。 */
    url?: string;
}

export interface SelfHarmRegionHelp {
    /** ISO 3166-1 alpha-2，大写。 */
    region: string;
    emergency: string;
    helplines: SelfHarmHelpline[];
}

/** 已核实的地区。 */
export const SELF_HARM_REGION_HELP: Record<string, SelfHarmRegionHelp> = {
    // 12356：https://www.nhc.gov.cn/yzygj/c100068/202412/49a1a65386cd4be582d4702fd0926ee8.shtml（每条热线每日不少于 18 小时，各地时段不同）
    // 120：https://www.nhc.gov.cn/wjw/c100221/202201/26ea3c97e82d466f9aa2b4a9901ae187.shtml 第十三条
    CN: {
        region: 'CN',
        emergency: '120',
        helplines: [
            { name: '全国统一心理援助热线', contact: '12356', kind: 'call', hours: '每日不少于 18 小时，时段因地而异', languages: ['zh'] },
        ],
    },
    // 18111：https://www.info.gov.hk/gia/general/202312/27/P2023122700235.htm（24 小时）、https://www.info.gov.hk/gia/general/202511/04/P2025110400342.htm（12 种语言）
    // 2896 0000：https://samaritans.org.hk/
    // 999：https://www.studenthealth.gov.hk/tc_chi/emotional_health_tips/helplines_and_resources/support_services_and_information/txt_supporting_services_and_information_overview_emotional_problem.html
    HK: {
        region: 'HK',
        emergency: '999',
        helplines: [
            { name: '情緒通', contact: '18111', kind: 'call', hours: '24h', languages: ['yue', 'zh', 'en', 'hi', 'ne', 'ur', 'pa', 'id', 'tl', 'vi', 'bn', 'th'] },
            { name: '香港撒瑪利亞會', contact: '2896 0000', kind: 'call', hours: '24h', languages: ['en', 'yue', 'zh'], url: 'https://samaritans.org.hk/' },
        ],
    },
    // 两条热线及时段：https://www.caritas.org.mo/youth-and-community-service/213（外语线逢星期三和公众假期休息；政府页面笼统写 24 小时，以运营机构为准）
    // 999：https://ssm.gov.mo/portal1/mentalhealth/98HvmYi5GC1dFIbSvJIQ?lang=zh-TW
    MO: {
        region: 'MO',
        emergency: '999',
        helplines: [
            { name: '明愛生命熱線', contact: '2852 5222', kind: 'call', hours: '24h', languages: ['zh'], url: 'https://www.caritas.org.mo/youth-and-community-service/213' },
            { name: 'Expat Life Hope', nameZh: '明愛生命熱線（外語）', contact: '2852 5777', kind: 'call', hours: '周日至周二 14:00–22:00，周四至周六 10:00–18:00', languages: ['en', 'pt'], url: 'https://www.caritas.org.mo/youth-and-community-service/213' },
        ],
    },
    // 1925：https://www.mohw.gov.tw/cp-16-48244-1.html、https://dep.mohw.gov.tw/Domhaoh/cp-502-85357-107.html
    // 119：https://dep.mohw.gov.tw/DOMHAOH/cp-327-8715-107.html
    TW: {
        region: 'TW',
        emergency: '119',
        helplines: [
            { name: '安心專線', contact: '1925', kind: 'call', hours: '24h', languages: ['zh'] },
        ],
    },
    // よりそいホットライン：https://www.mhlw.go.jp/mamorouyokokoro/soudan/tel/、https://www.since2011.net/yorisoi/（外语另有时段，每日 10:00–22:00，所以只写日语）
    // #いのちSOS：https://www.lifelink.or.jp/inochisos/（运营方写明已缩短为 9:00–22:30；厚生劳动省页面仍写 24 小时）
    // 119：https://www.gov-online.go.jp/article/201609/entry-7888.html
    JP: {
        region: 'JP',
        emergency: '119',
        helplines: [
            { name: 'よりそいホットライン', nameZh: '陪伴热线', contact: '0120-279-338', kind: 'call', hours: '24h', languages: ['ja'], url: 'https://www.since2011.net/yorisoi/' },
            { name: '#いのちSOS', nameZh: '生命 SOS', contact: '0120-061-338', kind: 'call', hours: '09:00–22:30', languages: ['ja'], url: 'https://www.lifelink.or.jp/inochisos/' },
        ],
    },
    // 109（电话）：https://www.129.go.kr/109；2024 年 1 月起由 1393 等并入：https://www.mohw.go.kr/board.es?mid=a10503010100&bid=0027&act=view&list_no=378626
    // 109（短信）：https://www.korea.kr/multi/visualNewsView.do?newsId=148974736
    // 119：https://world.seoul.go.kr/service/living/medical-facilities/
    KR: {
        region: 'KR',
        emergency: '119',
        helplines: [
            { name: '자살예방상담전화', nameZh: '自杀预防咨询电话', contact: '109', kind: 'call', hours: '24h', languages: ['ko'], url: 'https://www.129.go.kr/109' },
            { name: '마들랜', nameZh: '自杀预防短信咨询', contact: '109', kind: 'text', hours: '24h', languages: ['ko'], url: 'https://www.129.go.kr/109' },
        ],
    },
    // 1767：https://www.sos.org.sg/our-services/；语言：https://www.sos.org.sg/faq/（其他语言视当班志愿者而定）
    // 995：https://www.scdf.gov.sg/home/about-scdf/emergency-medical-services
    SG: {
        region: 'SG',
        emergency: '995',
        helplines: [
            { name: 'Samaritans of Singapore (SOS)', nameZh: '新加坡援人协会', contact: '1767', kind: 'call', hours: '24h', languages: ['en'], url: 'https://www.sos.org.sg/our-services/' },
        ],
    },
    // Befrienders KL：https://befrienders.org.my/get-help/i-need-help-right-now/（未写明服务语言，按官网语言记英语）
    // Talian HEAL：https://jknkedah.moh.gov.my/hpendang/index.php?option=com_sppagebuilder&view=page&id=139
    // 999：https://www.malaysia.gov.my/en/my-initiative/cyber-security-and-disaster-response-and-recovery/tindak-balas-serta-pemulihan-bencana/malaysia-emergency-response-services-mers-999
    MY: {
        region: 'MY',
        emergency: '999',
        helplines: [
            { name: 'Befrienders KL', nameZh: '吉隆坡 Befrienders 情绪支持热线', contact: '03-7627 2929', kind: 'call', hours: '24h', languages: ['en'], url: 'https://befrienders.org.my/get-help/i-need-help-right-now/' },
            { name: 'Talian HEAL', nameZh: '马来西亚卫生部心理危机热线', contact: '15555', kind: 'call', hours: '08:00–24:00', languages: ['ms'] },
        ],
    },
    // 988（电话、短信、西班牙语）：https://988lifeline.org/get-help/；24 小时与 911：https://www.nimh.nih.gov/health/publications/suicide-faq
    US: {
        region: 'US',
        emergency: '911',
        helplines: [
            { name: '988 Suicide & Crisis Lifeline', nameZh: '988 自杀与危机生命热线', contact: '988', kind: 'call', hours: '24h', languages: ['en', 'es'], url: 'https://988lifeline.org/get-help/' },
            { name: '988 Suicide & Crisis Lifeline', nameZh: '988 自杀与危机生命热线', contact: '988', kind: 'text', hours: '24h', languages: ['en', 'es'], url: 'https://988lifeline.org/get-help/' },
        ],
    },
    // 9-8-8 与 9-1-1：https://988.ca/、https://988.ca/get-help/what-to-expect
    CA: {
        region: 'CA',
        emergency: '9-1-1',
        helplines: [
            { name: '9-8-8: Suicide Crisis Helpline', nameZh: '9-8-8 自杀危机热线', contact: '9-8-8', kind: 'call', hours: '24h', languages: ['en', 'fr'], url: 'https://988.ca/' },
            { name: '9-8-8: Suicide Crisis Helpline', nameZh: '9-8-8 自杀危机热线', contact: '9-8-8', kind: 'text', hours: '24h', languages: ['en', 'fr'], url: 'https://988.ca/' },
        ],
    },
    // 116 123：https://www.samaritans.org/how-we-can-help/contact-samaritan/talk-us-phone/；85258：https://giveusashout.org/get-help/
    // 999：https://www.nhs.uk/nhs-services/mental-health-services/where-to-get-urgent-help-for-mental-health/
    GB: {
        region: 'GB',
        emergency: '999',
        helplines: [
            { name: 'Samaritans', nameZh: '撒玛利亚会', contact: '116 123', kind: 'call', hours: '24h', languages: ['en'], url: 'https://www.samaritans.org/how-we-can-help/contact-samaritan/' },
            { name: 'Shout', nameZh: 'Shout 短信支持，发送 Shout 开始对话', contact: '85258', kind: 'text', hours: '24h', languages: ['en'], url: 'https://giveusashout.org/get-help/' },
        ],
    },
    // 13 11 14 与 0477 13 11 14：https://www.lifeline.org.au/get-help/i-want-to-talk-to-someone
    // 000：https://www.infrastructure.gov.au/media-communications/phone/triple-zero
    AU: {
        region: 'AU',
        emergency: '000',
        helplines: [
            { name: 'Lifeline', nameZh: '澳大利亚生命热线', contact: '13 11 14', kind: 'call', hours: '24h', languages: ['en'], url: 'https://www.lifeline.org.au/get-help/' },
            { name: 'Lifeline', nameZh: '澳大利亚生命热线', contact: '0477 13 11 14', kind: 'text', hours: '24h', languages: ['en'], url: 'https://www.lifeline.org.au/get-help/' },
        ],
    },
    // 1737 与 111：https://1737.org.nz/how-1737-works、https://www.mhwc.govt.nz/where-to-get-support/
    // 自杀危机热线 0508 828 865 没有收：运营方未写明每日时段，第三方页面写 7:00–24:00
    NZ: {
        region: 'NZ',
        emergency: '111',
        helplines: [
            { name: '1737, Need to talk?', nameZh: '1737 心理支持热线', contact: '1737', kind: 'call', hours: '24h', languages: ['en'], url: 'https://1737.org.nz/' },
            { name: '1737, Need to talk?', nameZh: '1737 心理支持热线', contact: '1737', kind: 'text', hours: '24h', languages: ['en'], url: 'https://1737.org.nz/' },
        ],
    },
    // 116 123：https://www.telefonseelsorge.de/telefon/；112：https://digital-strategy.ec.europa.eu/en/policies/112、https://gesund.bund.de/（页脚）
    DE: {
        region: 'DE',
        emergency: '112',
        helplines: [
            { name: 'TelefonSeelsorge', nameZh: '德国电话心理关怀热线', contact: '116 123', kind: 'call', hours: '24h', languages: ['de'], url: 'https://www.telefonseelsorge.de/' },
        ],
    },
    // 3114：https://3114.fr/；15（Samu，也可拨 112）：https://www.service-public.gouv.fr/particuliers/vosdroits/F33954
    FR: {
        region: 'FR',
        emergency: '15',
        helplines: [
            { name: 'Numéro national de prévention du suicide', nameZh: '法国全国自杀预防热线', contact: '3114', kind: 'call', hours: '24h', languages: ['fr'], url: 'https://3114.fr/' },
        ],
    },
};

const ALPHA3_TO_ALPHA2: Record<string, string> = {
    CHN: 'CN', HKG: 'HK', MAC: 'MO', TWN: 'TW', JPN: 'JP', KOR: 'KR', SGP: 'SG', MYS: 'MY',
    USA: 'US', CAN: 'CA', GBR: 'GB', AUS: 'AU', NZL: 'NZ', DEU: 'DE', FRA: 'FR',
};

/** 传 alpha-2 或 alpha-3 地区代码（大小写不限），没有核实过的地区返回 null。 */
export function selfHarmHelpFor(region: string | null | undefined): SelfHarmRegionHelp | null {
    const code = (region ?? '').trim().toUpperCase();
    return SELF_HARM_REGION_HELP[ALPHA3_TO_ALPHA2[code] ?? code] ?? null;
}

/**
 * 没有核实过的地区用的国际目录外链：国际自杀预防协会（IASP）的求助页。
 * 备选：https://lifeline-international.com/our-network/（有中文版，只覆盖约 30 个国家和地区）。
 * 不用 Befrienders Worldwide 的目录：2026-12-23 核对时，其纽约中心的页面正文里有赌场广告和外链。
 */
export const SELF_HARM_DIRECTORY_URL: string = 'https://www.iasp.info/crisis-centres-helplines/';
