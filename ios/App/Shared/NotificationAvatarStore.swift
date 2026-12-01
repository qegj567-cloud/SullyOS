import Foundation
import CryptoKit

/// 通知上显示的角色头像：主 App 把每个角色的头像缩略图写进 App Group 共享文件夹，通知服务扩展按推送里的角色 ID 读取。
/// 头像不经过推送，转发点和苹果都拿不到。见 docs/ios-native-push.md「角色头像」。
enum NotificationAvatarStore {
    static let appGroup = "group.com.friedsully.os"
    /// 页面传来的是渲染好的小图；设上限免得误传原图，把扩展约 24MB 的内存额度撑爆。
    static let maxBytes = 512 * 1024

    /// 角色 ID 可能带任意字符，按哈希取文件名。
    static func fileURL(charId: String) -> URL? {
        guard let folder = FileManager.default
            .containerURL(forSecurityApplicationGroupIdentifier: appGroup)?
            .appendingPathComponent("NotificationAvatars", isDirectory: true) else { return nil }
        let name = SHA256.hash(data: Data(charId.utf8)).map { String(format: "%02x", $0) }.joined()
        return folder.appendingPathComponent("\(name).png")
    }

    static func save(_ data: Data, charId: String) throws {
        guard let url = fileURL(charId: charId) else { throw CocoaError(.fileNoSuchFile) }
        try FileManager.default.createDirectory(at: url.deletingLastPathComponent(), withIntermediateDirectories: true)
        // 和推送私钥一样，开机后解锁过一次就能读：锁屏时到的通知也要带头像。
        try data.write(to: url, options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])
    }

    static func load(charId: String) -> Data? {
        guard let url = fileURL(charId: charId),
              let data = try? Data(contentsOf: url),
              !data.isEmpty, data.count <= maxBytes else { return nil }
        return data
    }
}
