import Foundation
import ActivityKit

/// 「通话中」实时活动的内容，主 App 启动时填好，Widgets 扩展据此画灵动岛和锁屏。见 docs/ios-live-activity.md。
/// 通话期间没有要更新的东西：时长由系统按 startedAt 自己走，App 被冻结也不停。
@available(iOS 16.2, *)
struct CallActivityAttributes: ActivityAttributes {
    struct ContentState: Codable, Hashable {}

    /// 头像不放进来（整份内容上限 4KB），扩展按角色 ID 从共享文件夹读通知用的那份小图。
    let charId: String
    let charName: String
    let startedAt: Date

    /// 点灵动岛时交给主 App 的地址，utils/callLiveActivity.ts 里认的是同一条。
    static let returnURL = URL(string: "sullyos-call://return")!
}
