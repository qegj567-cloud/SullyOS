import Foundation
import Security
import Capacitor

/// 读出这个安装包自己的身份：包名与实际签名的团队编号。不联网，结果只回给页面，
/// 由 utils/deploymentSource.ts 与登记的官方值比对。见 docs/deployment-notice.md。
@objc(AppIdentityPlugin)
public class AppIdentityPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "AppIdentityPlugin"
    public let jsName = "AppIdentity"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "getInfo", returnType: CAPPluginReturnPromise)
    ]

    @objc func getInfo(_ call: CAPPluginCall) {
        call.resolve([
            "bundleId": Bundle.main.bundleIdentifier ?? "",
            "teamId": AppIdentityPlugin.signingTeamId() ?? ""
        ])
    }

    /// 团队编号取自钥匙串访问组的前缀。新建条目落在默认访问组，即签名权限 keychain-access-groups 的
    /// 第一项 `<前缀>.com.friedsully.os.push`（和通知服务扩展共用）；早先建好的这一条在
    /// `<前缀>.<包名>`，同样读得到。两种前缀都是团队编号，由系统按实际签名强制，重新签名后跟着变；
    /// Info.plist 里的值是构建时写死的，随包原样带走，不能用来认签名。
    /// 模拟器和没签名的包没有签名权限，读不出来，返回 nil。
    private static func signingTeamId() -> String? {
        // 这一条本身不存任何数据，只为读它落在哪个访问组；留着不删，下次启动直接查到。
        let item: [String: Any] = [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: "sullyos.app-identity",
            kSecAttrAccount as String: "probe",
            kSecReturnAttributes as String: true
        ]
        var result: CFTypeRef?
        var status = SecItemCopyMatching(item as CFDictionary, &result)
        if status == errSecItemNotFound {
            var toAdd = item
            // 不随备份迁到别的设备，后台启动时也读得到。
            toAdd[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
            status = SecItemAdd(toAdd as CFDictionary, &result)
        }
        guard status == errSecSuccess,
              let attributes = result as? [String: Any],
              let group = attributes[kSecAttrAccessGroup as String] as? String,
              let prefix = group.split(separator: ".").first else { return nil }
        return String(prefix)
    }
}
