/**
 * 「共 69 万字，相当于 5 本《活着》」里的那本书。
 * 每本的字数逐本核对过出处（写在那一行旁边），查不到可靠字数的书不放。按字数从少到多排。
 *
 * 成书一律用出版社版权页上的字数。版权页字数是版面字数（每行字数 × 行数 × 页数），比正文实际字数多一些
 * （《活着》约多四成），算出来的本数偏少，但出处统一、可查。单篇没有版权页，用维基文库全文数出的
 * 非空白字符数（含标点），和聊天字数的数法一致。
 */

export interface YearReviewBook { title: string; chars: number }

export const YEAR_REVIEW_BOOKS: YearReviewBook[] = [
    { title: '背影', chars: 1_329 },       // 维基文库全文计数：https://zh.wikisource.org/wiki/背影
    { title: '孔乙己', chars: 2_611 },     // 维基文库全文计数（1938 年版《鲁迅全集》底本）：https://zh.wikisource.org/wiki/孔乙己
    { title: '故乡', chars: 4_976 },       // 同上：https://zh.wikisource.org/wiki/故鄉
    { title: '祝福', chars: 9_182 },       // 同上：https://zh.wikisource.org/wiki/祝福
    { title: '阿Q正传', chars: 21_398 },   // 同上：https://zh.wikisource.org/wiki/阿Q正傳
    { title: '呐喊', chars: 98_000 },      // 人民文学出版社 2025，ISBN 978-7-02-019406-3，版权页 98 千字：https://idisk.qq.com/read/1056359527/2
    { title: '活着', chars: 132_000 },     // 北京十月文艺出版社 2017，ISBN 978-7-5302-1559-3，版权页 132 千字（百度百科词条同）
    { title: '围城', chars: 256_000 },     // 人民文学出版社 2022 第 2 版，ISBN 978-7-02-017221-4，版权页 256 千字：https://ispace.qq.com/read/1045134650/2
    { title: '白鹿原', chars: 489_000 },   // 人民文学出版社 2023 茅奖典藏版，ISBN 978-7-02-017697-7，版权页 489 千字：https://isave.qq.com/read/1047470853/2
    { title: '红楼梦', chars: 1_047_000 }, // 人民文学出版社 2018 全二册，ISBN 978-7-02-013746-6，版权页 1047 千字：https://ikan.book.qq.com/read/1040401054/5
];

export interface YearReviewBookComparison { title: string; times: number }

/**
 * 挑让「字数 ÷ 书的字数」落在 1 到 10 之间的书，有几本就随机取一本，倍数四舍五入。
 * 连最短的一本都不到返回 null；没有一本落在 1 到 10 倍（比最长那本的十倍还多）时，用不超过字数的最长那本，倍数照实写。
 */
export function pickBookComparison(chars: number, random: () => number = Math.random): YearReviewBookComparison | null {
    if (!YEAR_REVIEW_BOOKS.length || chars < YEAR_REVIEW_BOOKS[0].chars) return null;
    const fits = YEAR_REVIEW_BOOKS.filter(book => chars / book.chars >= 1 && chars / book.chars <= 10);
    const book = fits.length
        ? fits[Math.min(fits.length - 1, Math.floor(random() * fits.length))]
        : YEAR_REVIEW_BOOKS.filter(b => b.chars <= chars).at(-1)!;
    return { title: book.title, times: Math.round(chars / book.chars) };
}

/** 「相当于一本《X》」「相当于 5 本《X》」 */
export function bookComparisonText(comparison: YearReviewBookComparison): string {
    return comparison.times === 1 ? `相当于一本《${comparison.title}》` : `相当于 ${comparison.times} 本《${comparison.title}》`;
}
