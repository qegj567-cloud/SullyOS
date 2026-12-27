import UIKit
import Capacitor

/// Main.storyboard 指向这个类。写在 App 里的本地插件不在 capacitor.config.json 的
/// 自动注册名单里，要在这里手动注册，页面才找得到。
class MainViewController: CAPBridgeViewController {
    override open func capacitorDidLoad() {
        bridge?.registerPluginInstance(AppIdentityPlugin())
        bridge?.registerPluginInstance(NativePushPlugin())
        bridge?.registerPluginInstance(NativeHapticsPlugin())
        bridge?.registerPluginInstance(AutoBackupPlugin())
        bridge?.registerPluginInstance(AppleHealthPlugin())
        bridge?.registerPluginInstance(CallActivityPlugin())
    }
}
