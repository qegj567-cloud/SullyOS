import Foundation
import Security
import StoreKit
import Capacitor
#if canImport(DeclaredAgeRange)
import DeclaredAgeRange
#endif

/// 读出这个安装包自己的身份：包名与实际签名的团队编号。不联网，结果只回给页面，
/// 由 utils/deploymentSource.ts 与登记的官方值比对。见 docs/deployment-notice.md。
/// 另有系统地区、App Store 商店地区和「是不是从 App Store 正式下载的」三项，
/// 供求助卡片选热线和计数用，见 docs/in-use-notices.md。
/// 部分地区启动时请求的年龄范围也在这里，见 docs/age-signal.md。
@objc(AppIdentityPlugin)
public class AppIdentityPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "AppIdentityPlugin"
    public let jsName = "AppIdentity"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "getInfo", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "getSystemRegion", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "getStoreRegion", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "isAppStoreRelease", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "requestAgeRange", returnType: CAPPluginReturnPromise)
    ]

    @objc func getInfo(_ call: CAPPluginCall) {
        call.resolve([
            "bundleId": Bundle.main.bundleIdentifier ?? "",
            "teamId": AppIdentityPlugin.signingTeamId() ?? ""
        ])
    }

    /// 系统设置里的「地区」，两位字母（ISO 3166-1 alpha-2），没有时是空串。
    @objc func getSystemRegion(_ call: CAPPluginCall) {
        call.resolve(["region": Locale.current.regionCode ?? ""])
    }

    /// 设备当前的 App Store 商店地区，三位字母（ISO 3166-1 alpha-3），读不到时是空串。
    /// 这个值随时会变，苹果要求现用现读、不和用户信息存在一起，也不用于画像和广告追踪。
    @objc func getStoreRegion(_ call: CAPPluginCall) {
        guard #available(iOS 15.0, *) else {
            call.resolve(["region": ""])
            return
        }
        Task {
            call.resolve(["region": await Storefront.current?.countryCode ?? ""])
        }
    }

    /// 这个包是不是从 App Store 正式下载的。TestFlight、审核、开发包和模拟器都不是；判断不出来也算不是。
    @objc func isAppStoreRelease(_ call: CAPPluginCall) {
        #if DEBUG || targetEnvironment(simulator)
        call.resolve(["release": false])
        #else
        // 沙盒收据：TestFlight、审核和本机签名的包。先看文件名，这些包就不用去问 StoreKit；
        // 没有收据的开发包读 AppTransaction 可能弹出登录框。
        let receipt = Bundle.main.appStoreReceiptURL
        if receipt?.lastPathComponent == "sandboxReceipt" {
            call.resolve(["release": false])
            return
        }
        // AppTransaction 要 iOS 16，也可能因为没登录、没联网而抛错；这时看正式收据在不在。
        let hasReceipt = receipt.map { FileManager.default.fileExists(atPath: $0.path) } ?? false
        guard #available(iOS 16.0, *) else {
            call.resolve(["release": hasReceipt])
            return
        }
        Task {
            do {
                // 只用 shared，不用 refresh()：后者会弹出 App Store 登录框。
                if case .verified(let transaction) = try await AppTransaction.shared {
                    call.resolve(["release": transaction.environment == .production])
                } else {
                    call.resolve(["release": false, "error": "AppTransaction 未通过校验"])
                }
            } catch {
                call.resolve(["release": hasReceipt, "error": String(describing: error)])
            }
        }
        #endif
    }

    /// 以 18 岁为门槛向系统请求年龄范围。用户没答过时系统会弹窗询问，答过的由系统直接给出。
    /// 怎么判断由页面决定（utils/ageSignal.ts），这里只转述，不保存、不写日志。
    @objc func requestAgeRange(_ call: CAPPluginCall) {
        #if canImport(DeclaredAgeRange)
        guard #available(iOS 26.0, *) else {
            call.resolve(["status": "error", "error": "unsupported"])
            return
        }
        Task { @MainActor in
            guard let viewController = self.bridge?.viewController else {
                call.resolve(["status": "error", "error": "bridge", "detail": "没有可用的视图控制器"])
                return
            }
            do {
                switch try await AgeRangeService.shared.requestAgeRange(ageGates: 18, in: viewController) {
                case .declinedSharing:
                    call.resolve(["status": "declined"])
                case .sharing(let range):
                    // 用枚举在运行时的名字，不逐个 case 列：iOS 26.5 的 confirmed 在更早的 SDK 里没有，照样认得出来。
                    var result: [String: Any] = [
                        "status": "sharing",
                        "declaration": range.ageRangeDeclaration.map { String(describing: $0) } ?? ""
                    ]
                    result["lowerBound"] = range.lowerBound
                    result["upperBound"] = range.upperBound
                    call.resolve(result)
                @unknown default:
                    call.resolve(["status": "error", "error": "unknownResponse"])
                }
            } catch {
                let name = (error as? AgeRangeService.Error).map { String(describing: $0) } ?? "other"
                call.resolve(["status": "error", "error": name, "detail": String(describing: error as NSError)])
            }
        }
        #else
        call.resolve(["status": "error", "error": "unsupported"])
        #endif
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
