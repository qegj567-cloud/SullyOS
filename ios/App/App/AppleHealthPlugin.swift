import Foundation
import Capacitor
import HealthKit

/// 读取 Apple 健康：步数、活动消耗、体能训练、睡眠，只读不写。页面那头在 utils/appleHealth.ts。
/// 这里只查询并原样交回，归日、合并睡眠区间都在页面侧做；读到的内容不落盘、不打日志。
/// 设计见 docs/ios-screen-time-health.md。
@objc(AppleHealthPlugin)
public class AppleHealthPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "AppleHealthPlugin"
    public let jsName = "AppleHealth"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "requestAccess", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "readDay", returnType: CAPPluginReturnPromise)
    ]

    private let store = HKHealthStore()

    private let stepType = HKObjectType.quantityType(forIdentifier: .stepCount)!
    private let energyType = HKObjectType.quantityType(forIdentifier: .activeEnergyBurned)!
    private let sleepType = HKObjectType.categoryType(forIdentifier: .sleepAnalysis)!

    /// 弹系统的授权页。系统只告知请求有没有处理完，不告知用户允许了哪几项，所以成功不代表能读到数据；
    /// 四项都已经选过时系统不再弹出，直接返回。
    @objc func requestAccess(_ call: CAPPluginCall) {
        guard HKHealthStore.isHealthDataAvailable() else {
            call.reject("此设备不支持 Apple 健康", "unavailable")
            return
        }
        let types: Set<HKObjectType> = [stepType, energyType, sleepType, HKObjectType.workoutType()]
        store.requestAuthorization(toShare: nil, read: types) { success, error in
            if success {
                call.resolve()
            } else {
                call.reject("无法请求读取 Apple 健康", nil, error)
            }
        }
    }

    /// 收 { dayStart, dayEnd, sleepStart, sleepEnd }，都是毫秒时间戳。睡眠单独给范围，因为一段夜间睡眠跨两天。
    /// 任何一项查询出错就整次失败，免得把「没读到」当成「没有数据」。锁屏时错误码是 locked。
    @objc func readDay(_ call: CAPPluginCall) {
        guard HKHealthStore.isHealthDataAvailable() else {
            call.reject("此设备不支持 Apple 健康", "unavailable")
            return
        }
        guard let dayStart = date(call, "dayStart"), let dayEnd = date(call, "dayEnd"),
              let sleepStart = date(call, "sleepStart"), let sleepEnd = date(call, "sleepEnd") else {
            call.reject("日期范围有误")
            return
        }

        let group = DispatchGroup()
        let lock = NSLock()
        var result: [String: Any] = [:]
        var failure: Error?
        func finish(_ key: String, _ value: Any?, _ error: Error?) {
            lock.lock()
            if let error = error { failure = failure ?? error }
            if let value = value { result[key] = value }
            lock.unlock()
            group.leave()
        }

        let day = HKQuery.predicateForSamples(withStart: dayStart, end: dayEnd, options: .strictStartDate)

        // 统计查询默认会合并手机和手表的重叠数据，自己把样本加起来会重复计数。
        func sum(_ type: HKQuantityType, _ unit: HKUnit, _ key: String) {
            group.enter()
            store.execute(HKStatisticsQuery(quantityType: type, quantitySamplePredicate: day, options: .cumulativeSum) { _, statistics, error in
                finish(key, statistics?.sumQuantity()?.doubleValue(for: unit), Self.realError(error))
            })
        }
        sum(stepType, .count(), "steps")
        sum(energyType, .kilocalorie(), "activeKcal")

        let byStart = [NSSortDescriptor(key: HKSampleSortIdentifierStartDate, ascending: true)]
        group.enter()
        store.execute(HKSampleQuery(sampleType: HKObjectType.workoutType(), predicate: day, limit: HKObjectQueryNoLimit, sortDescriptors: byStart) { [energyType] _, samples, error in
            let workouts = samples?.compactMap { $0 as? HKWorkout }.map { workout -> [String: Any] in
                var item: [String: Any] = [
                    "name": Self.name(of: workout.workoutActivityType),
                    "start": Self.millis(workout.startDate),
                    "end": Self.millis(workout.endDate),
                    "minutes": workout.duration / 60
                ]
                let energy: HKQuantity?
                if #available(iOS 16.0, *) {
                    energy = workout.statistics(for: energyType)?.sumQuantity()
                } else {
                    energy = workout.totalEnergyBurned
                }
                if let kcal = energy?.doubleValue(for: .kilocalorie()) { item["kcal"] = kcal }
                return item
            }
            finish("workouts", workouts, Self.realError(error))
        })

        let night = HKQuery.predicateForSamples(withStart: sleepStart, end: sleepEnd, options: [])
        group.enter()
        store.execute(HKSampleQuery(sampleType: sleepType, predicate: night, limit: HKObjectQueryNoLimit, sortDescriptors: byStart) { _, samples, error in
            let segments = samples?.compactMap { $0 as? HKCategorySample }.compactMap { sample -> [String: Any]? in
                guard let kind = Self.sleepKind(sample.value) else { return nil }
                return ["kind": kind, "start": Self.millis(sample.startDate), "end": Self.millis(sample.endDate)]
            }
            finish("sleep", segments, Self.realError(error))
        })

        group.notify(queue: .main) {
            if let error = failure {
                let locked = (error as? HKError)?.code == .errorDatabaseInaccessible
                call.reject("无法读取 Apple 健康数据", locked ? "locked" : nil, error)
            } else {
                call.resolve(result)
            }
        }
    }

    private func date(_ call: CAPPluginCall, _ key: String) -> Date? {
        guard let ms = call.getDouble(key) else { return nil }
        return Date(timeIntervalSince1970: ms / 1000)
    }

    private static func millis(_ date: Date) -> Double {
        (date.timeIntervalSince1970 * 1000).rounded()
    }

    /// 那一天没有样本时，统计查询回的是「没有数据」错误（iOS 14 起，错误码 11），不算失败。
    private static func realError(_ error: Error?) -> Error? {
        if #available(iOS 14.0, *), (error as? HKError)?.code == .errorNoData { return nil }
        return error
    }

    /// 睡着的各阶段归成 asleep，「醒着」不要。asleepUnspecified 就是旧系统的 asleep，原始值相同。
    private static func sleepKind(_ value: Int) -> String? {
        if value == HKCategoryValueSleepAnalysis.inBed.rawValue { return "inBed" }
        if value == HKCategoryValueSleepAnalysis.awake.rawValue { return nil }
        if #available(iOS 16.0, *) {
            let asleep = HKCategoryValueSleepAnalysis.allAsleepValues.map { $0.rawValue }
            return asleep.contains(value) ? "asleep" : nil
        }
        return value == HKCategoryValueSleepAnalysis.asleep.rawValue ? "asleep" : nil
    }

    private static func name(of type: HKWorkoutActivityType) -> String {
        switch type {
        case .walking: return "步行"
        case .running: return "跑步"
        case .cycling: return "骑行"
        case .hiking: return "徒步"
        case .swimming: return "游泳"
        case .yoga: return "瑜伽"
        case .pilates: return "普拉提"
        case .barre: return "芭杆"
        case .taiChi: return "太极"
        case .mindAndBody: return "身心训练"
        case .flexibility: return "柔韧训练"
        case .coreTraining: return "核心训练"
        case .traditionalStrengthTraining, .functionalStrengthTraining: return "力量训练"
        case .crossTraining: return "交叉训练"
        case .mixedCardio: return "混合有氧"
        case .highIntensityIntervalTraining: return "高强度间歇训练"
        case .elliptical: return "椭圆机"
        case .rowing: return "划船"
        case .stairClimbing, .stairs, .stepTraining: return "爬楼"
        case .jumpRope: return "跳绳"
        case .badminton: return "羽毛球"
        case .tableTennis: return "乒乓球"
        case .tennis: return "网球"
        case .basketball: return "篮球"
        case .soccer: return "足球"
        case .volleyball: return "排球"
        case .golf: return "高尔夫"
        case .climbing: return "攀岩"
        case .boxing, .kickboxing: return "拳击"
        case .martialArts: return "武术"
        case .skatingSports: return "滑冰"
        case .downhillSkiing, .crossCountrySkiing: return "滑雪"
        case .snowboarding: return "单板滑雪"
        default:
            if #available(iOS 14.0, *), type == .cardioDance || type == .socialDance { return "舞蹈" }
            return "体能训练"
        }
    }
}
