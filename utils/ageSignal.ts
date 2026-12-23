import { requestIosAgeRange, type IosAgeRangeResult } from './iosAppIdentity';
import { IS_IOS_PACKAGE } from './iosPackage';
import { readStoreRegion, readStoreRegions, startupStoreRegions } from './storeRegion';

/**
 * 部分地区在应用挂载前向系统请求年龄范围（苹果 Declared Age Range API）。
 * 各种结果为什么这样处理、怎么加地区，见 docs/age-signal.md。
 * 结果只用于当次判断：不落盘、不进备份、不进日志和使用统计。
 */
export interface AgeSignalRule {
    /** 只认苹果核实过的成年人；用户或监护人自己申报的按无法确认处理。 */
    requireVerified: boolean;
}

const AUSTRALIA: AgeSignalRule = { requireVerified: true };

/**
 * 需要年龄信号的地区，加地区只改这里。每个地区写两个代码：商店地区（alpha-3），
 * 以及读不到商店地区时用的系统地区（alpha-2）。不在表里的地区不调用苹果的接口。
 */
const AGE_SIGNAL_REGIONS: Readonly<Record<string, AgeSignalRule>> = {
    AUS: AUSTRALIA,
    AU: AUSTRALIA,
};

/**
 * 接口不可用（系统版本低、构建所用 SDK 不支持、断网、出错）时拦不拦。
 * 不拦：表里的地区，苹果在下载 18+ 应用时已经确认过成年，接口的故障不该把这些人挡在外面。
 */
const BLOCK_WHEN_UNAVAILABLE = false;

/** 苹果核实过的声明方式。iOS 26.5 起只有 confirmed，其余是 26.2 到 26.4 的写法。 */
const VERIFIED_DECLARATIONS: ReadonlySet<string> = new Set([
    'confirmed',
    'governmentIDChecked', 'paymentChecked', 'checkedByOtherMethod',
    'guardianGovernmentIDChecked', 'guardianPaymentChecked', 'guardianCheckedByOtherMethod',
]);

/**
 * 接口正常工作、但没有得到年龄的几种错误，和拒绝分享同样处理。
 * notAvailable 名字像「不可用」，苹果文档写的是系统询问后用户决定不分享；
 * 后两种从 iOS 27 起单独给出：没完成年龄段设置、没登录 Apple 账户或账户不能分享。
 */
const UNCONFIRMED_ERRORS: ReadonlySet<string> = new Set(['notAvailable', 'declinedOnboarding', 'invalidAccount']);

export type AgeVerdict = 'allowed' | 'minor' | 'unconfirmed';

function unavailable(...reason: unknown[]): AgeVerdict {
    console.warn('[age-signal] 年龄信号接口不可用', ...reason);
    return BLOCK_WHEN_UNAVAILABLE ? 'unconfirmed' : 'allowed';
}

export function judgeAgeSignal(result: IosAgeRangeResult, rule: AgeSignalRule): AgeVerdict {
    if (result.status === 'error') {
        return UNCONFIRMED_ERRORS.has(result.error) ? 'unconfirmed' : unavailable(result.error, result.detail ?? '');
    }
    if (result.status !== 'sharing') return 'unconfirmed';
    const { lowerBound, upperBound, declaration } = result;
    if (typeof lowerBound === 'number' && lowerBound >= 18) {
        return !rule.requireVerified || VERIFIED_DECLARATIONS.has(declaration) ? 'allowed' : 'unconfirmed';
    }
    // 未成年的说明页没有「重新确认」，所以要有明确的上限才判。下限不作依据：苹果文档写明下限 16 只表示
    // 至少 16 岁，可能已满 18；没有下限虽然表示低于门槛，但和字段缺失分不开。
    return typeof upperBound === 'number' && upperBound <= 18 ? 'minor' : 'unconfirmed';
}

/** 这台设备要不要请求年龄信号；不需要时是 null。读取商店地区出错时抛出。 */
export async function ageSignalRule(readRegions = startupStoreRegions): Promise<AgeSignalRule | null> {
    if (!IS_IOS_PACKAGE) return null;
    const { store, system } = await readRegions();
    if (store) return AGE_SIGNAL_REGIONS[store] ?? null;
    const bySystem = AGE_SIGNAL_REGIONS[system];
    if (!bySystem) return null;
    // 只有系统地区在表里：可能是人在当地、用别区商店账号，商店地区只是读得慢。不限时等它读完再定，
    // 系统明确给不出商店地区（空串）时才按系统地区走。
    const late = await readStoreRegion();
    return late ? AGE_SIGNAL_REGIONS[late] ?? null : bySystem;
}

/**
 * 从判断地区到得出结论的整个过程，不抛错，出错按接口不可用处理。
 * onAsking 在要向系统请求时调用一次。系统可能弹出询问窗口，等用户答完才返回，所以请求不限时。
 */
export async function confirmAge(retry: boolean, onAsking: () => void): Promise<AgeVerdict> {
    try {
        const rule = await ageSignalRule(retry ? readStoreRegions : startupStoreRegions);
        if (!rule) return 'allowed';
        onAsking();
        return judgeAgeSignal(await requestIosAgeRange(), rule);
    } catch (error) {
        return unavailable(error);
    }
}

let clear!: () => void;
/**
 * 年龄确认已通过，应用开始挂载。收件、彼方排程这些后台任务等它兑现再启动（appEntry.tsx）：
 * 它们派发的事件和调模型前的同意检查都由应用挂载后的 OSContext 接手。其他平台没有这道确认，一开始就算通过。
 */
export const ageCleared = new Promise<void>(resolve => { clear = resolve; });
export const markAgeCleared = (): void => clear();
if (!IS_IOS_PACKAGE) clear();
