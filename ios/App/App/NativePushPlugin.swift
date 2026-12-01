import Foundation
import CryptoKit
import Capacitor

/// 给页面取本机 Web Push 订阅用的公钥和 auth，页面拿它们连同设备令牌登记到 Worker。
/// 密钥对第一次调用时生成，私钥只留在钥匙串里，由通知服务扩展解密推送。
/// 也替页面把角色头像存进共享文件夹，通知上按角色显示头像。见 docs/ios-native-push.md。
@objc(NativePushPlugin)
public class NativePushPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "NativePushPlugin"
    public let jsName = "NativePush"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "getWebPushKeys", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "saveNotificationAvatar", returnType: CAPPluginReturnPromise)
    ]

    /// 返回 { p256dh, auth }，都是不带填充的 base64url，和浏览器 PushSubscription 的 keys 同一格式。
    @objc func getWebPushKeys(_ call: CAPPluginCall) {
        do {
            let keys = try PushKeyStore.loadOrCreate()
            let publicKey = try P256.KeyAgreement.PrivateKey(rawRepresentation: keys.privateKey).publicKey
            call.resolve([
                "p256dh": NativePushPlugin.base64Url(publicKey.x963Representation),
                "auth": NativePushPlugin.base64Url(keys.auth)
            ])
        } catch {
            call.reject("读取推送密钥失败", nil, error)
        }
    }

    /// 收 { charId, png }：页面渲染好的头像小图（不带 data: 前缀的 base64），存给通知服务扩展显示在通知上。
    @objc func saveNotificationAvatar(_ call: CAPPluginCall) {
        guard let charId = call.getString("charId"), !charId.isEmpty,
              let base64 = call.getString("png"),
              let data = Data(base64Encoded: base64),
              !data.isEmpty, data.count <= NotificationAvatarStore.maxBytes else {
            return call.reject("通知头像数据不对")
        }
        do {
            try NotificationAvatarStore.save(data, charId: charId)
            call.resolve()
        } catch {
            call.reject("保存通知头像失败", nil, error)
        }
    }

    private static func base64Url(_ data: Data) -> String {
        data.base64EncodedString()
            .replacingOccurrences(of: "+", with: "-")
            .replacingOccurrences(of: "/", with: "_")
            .replacingOccurrences(of: "=", with: "")
    }
}
