import Foundation
import ActivityKit
import Capacitor

/// 通话期间在灵动岛和锁屏上挂「通话中」。只在 App 里发起和结束，不走推送。见 docs/ios-live-activity.md。
@objc(CallActivityPlugin)
public class CallActivityPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "CallActivityPlugin"
    public let jsName = "CallActivity"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "start", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "end", returnType: CAPPluginReturnPromise)
    ]

    /// 收 { charId, charName, startedAt（毫秒时间戳） }，回 { status: 'shown' | 'disabled' | 'unsupported' }。
    @objc func start(_ call: CAPPluginCall) {
        guard #available(iOS 16.2, *) else { return call.resolve(["status": "unsupported"]) }
        guard let charId = call.getString("charId"), !charId.isEmpty,
              let charName = call.getString("charName"),
              let startedAt = call.getDouble("startedAt") else {
            return call.reject("通话信息有误")
        }
        // 用户在系统设置里关掉了实时活动
        guard ActivityAuthorizationInfo().areActivitiesEnabled else { return call.resolve(["status": "disabled"]) }
        let attributes = CallActivityAttributes(
            charId: charId,
            charName: String(charName.prefix(40)),
            startedAt: Date(timeIntervalSince1970: startedAt / 1000)
        )
        Task {
            await Self.endAll()
            do {
                _ = try Activity.request(attributes: attributes, content: ActivityContent(state: .init(), staleDate: nil))
                call.resolve(["status": "shown"])
            } catch {
                call.reject("启动通话实时活动失败", nil, error)
            }
        }
    }

    @objc func end(_ call: CAPPluginCall) {
        guard #available(iOS 16.2, *) else { return call.resolve() }
        Task {
            await Self.endAll()
            call.resolve()
        }
    }

    /// 结束全部而不是记住某一个：上次 App 被系统结束时留下的也在这里清掉。
    @available(iOS 16.2, *)
    private static func endAll() async {
        for activity in Activity<CallActivityAttributes>.activities {
            await activity.end(nil, dismissalPolicy: .immediate)
        }
    }

    /// 用户划掉 App 时通话就没了，趁进程还在把实时活动收走。系统冻结后再结束进程时不会走到这里，留到下次打开时清。
    static func endBeforeTermination() {
        guard #available(iOS 16.2, *) else { return }
        let done = DispatchSemaphore(value: 0)
        // detached：这里正占着主线程等结果，任务不能排回主线程。
        Task.detached {
            await endAll()
            done.signal()
        }
        _ = done.wait(timeout: .now() + 2)
    }
}
