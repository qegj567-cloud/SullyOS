import Foundation

/// 推送解密后要显示的内容。只用 Foundation，Tests/WebPushCryptoCheck.swift 能直接在 Mac 上跑。
struct PushDisplay: Equatable {
    var title: String?
    var body: String
    var charId: String?
    var silent: Bool
    /// 点开后的去处（utils/noticeTarget.ts），没有就打开角色的私聊。
    var target: String?

    /// - Parameter amsg: 转发点放进 APNs 负载的消息体（标准 base64）
    /// - Returns: 任何一步失败都返回 nil，由调用方保留转发点写的兜底文字
    static func decrypt(amsg: String, privateKey: Data, authSecret: Data) -> PushDisplay? {
        // 补齐末尾的 =，转发点省掉填充也能解。
        let padded = amsg + String(repeating: "=", count: (4 - amsg.count % 4) % 4)
        guard let body = Data(base64Encoded: padded),
              let plaintext = try? WebPushCrypto.decrypt(body: body, privateKey: privateKey, authSecret: authSecret) else {
            return nil
        }
        return parse(plaintext)
    }

    /// 新版 Worker 发精简内容（title、body、charId、target、silent）；还没更新的 Worker 发完整负载，按旧字段读。
    static func parse(_ json: Data) -> PushDisplay? {
        guard let root = (try? JSONSerialization.jsonObject(with: json)) as? [String: Any] else { return nil }
        let notification = root["notification"] as? [String: Any]
        let metadata = root["metadata"] as? [String: Any]
        guard let body = firstText(root["body"], notification?["body"], root["message"]) else { return nil }
        return PushDisplay(
            title: firstText(root["title"], notification?["title"], root["contactName"], metadata?["charName"]),
            body: body,
            charId: firstText(root["charId"], metadata?["charId"]),
            silent: root["silent"] as? Bool == true,
            target: firstText(root["target"])
        )
    }

    /// 第一个非空字符串
    private static func firstText(_ candidates: Any?...) -> String? {
        candidates.lazy.compactMap { $0 as? String }.first { !$0.isEmpty }
    }
}
