import UIKit
import Capacitor

/// 给页面一下系统触感。iPhone 的网页内核不支持 navigator.vibrate，页面里现成的震动调用
/// 由 utils/iosHaptics.ts 换成这里。用户在系统设置里关了「系统触感」时，系统自己会静音。
@objc(NativeHapticsPlugin)
public class NativeHapticsPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "NativeHapticsPlugin"
    public let jsName = "NativeHaptics"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "impact", returnType: CAPPluginReturnPromise)
    ]

    /// 收 { style: 'light' | 'medium' | 'heavy' }，认不出的按 medium。
    @objc func impact(_ call: CAPPluginCall) {
        let style: UIImpactFeedbackGenerator.FeedbackStyle
        switch call.getString("style") {
        case "light": style = .light
        case "heavy": style = .heavy
        default: style = .medium
        }
        DispatchQueue.main.async {
            UIImpactFeedbackGenerator(style: style).impactOccurred()
            call.resolve()
        }
    }
}
