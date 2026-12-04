import UIKit
import Capacitor

@UIApplicationMain
class AppDelegate: UIResponder, UIApplicationDelegate {

    var window: UIWindow?

    func application(_ application: UIApplication, didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]?) -> Bool {
        // 键盘弹出时 WebView 整体缩短（Keyboard.resize = native），键盘半透明的底部那排会透出窗口底色；
        // 窗口默认没有底色、显示成黑色，跟网页版透出浅色页面对不上，所以铺成白色，配合浅色键盘。
        window?.backgroundColor = .white
        // 后台播放只靠 Info.plist 的 UIBackgroundModes audio，这里不设 AVAudioSession：
        // 网页 <audio> 的音频会话由 WebKit 自己管，应用设的 category 对它不生效，切换时反而可能打断网页里正在放的声音。
        removeWebKitTempLeftovers()
        return true
    }

    /// WebKit 留在 tmp 里不删的临时文件：OPFS 每次 createWritable 写的整份副本、文件选择器拷进来的文件。
    /// 网页碰不到 tmp，只能在原生侧清。冷启动时页面还没跑，不会有正在写的流或正在读的选中文件。
    /// 背景见 docs/ios-package.md「WebKit 残留的临时文件」。
    private func removeWebKitTempLeftovers() {
        let fileManager = FileManager.default
        let tmp = fileManager.temporaryDirectory
        let targets: [(directory: URL, prefix: String)] = [
            (tmp.appendingPathComponent("com.apple.WebKit.Networking"), "FileSystemWritableStream"),
            (tmp, "WKFileUploadPanel-"),
        ]
        for (directory, prefix) in targets {
            guard let names = try? fileManager.contentsOfDirectory(atPath: directory.path) else { continue }
            for name in names where name.hasPrefix(prefix) {
                try? fileManager.removeItem(at: directory.appendingPathComponent(name))
            }
        }
    }

    func applicationWillResignActive(_ application: UIApplication) {
        // Sent when the application is about to move from active to inactive state. This can occur for certain types of temporary interruptions (such as an incoming phone call or SMS message) or when the user quits the application and it begins the transition to the background state.
        // Use this method to pause ongoing tasks, disable timers, and invalidate graphics rendering callbacks. Games should use this method to pause the game.
    }

    func applicationDidEnterBackground(_ application: UIApplication) {
        // Use this method to release shared resources, save user data, invalidate timers, and store enough application state information to restore your application to its current state in case it is terminated later.
        // If your application supports background execution, this method is called instead of applicationWillTerminate: when the user quits.
    }

    func applicationWillEnterForeground(_ application: UIApplication) {
        // Called as part of the transition from the background to the active state; here you can undo many of the changes made on entering the background.
    }

    func applicationDidBecomeActive(_ application: UIApplication) {
        // Restart any tasks that were paused (or not yet started) while the application was inactive. If the application was previously in the background, optionally refresh the user interface.
    }

    func applicationWillTerminate(_ application: UIApplication) {
        // Called when the application is about to terminate. Save data if appropriate. See also applicationDidEnterBackground:.
    }

    // APNs 注册结果转交给 @capacitor/push-notifications，由它把设备令牌交给页面登记到 Worker。
    func application(_ application: UIApplication, didRegisterForRemoteNotificationsWithDeviceToken deviceToken: Data) {
        NotificationCenter.default.post(name: .capacitorDidRegisterForRemoteNotifications, object: deviceToken)
    }

    func application(_ application: UIApplication, didFailToRegisterForRemoteNotificationsWithError error: Error) {
        NotificationCenter.default.post(name: .capacitorDidFailToRegisterForRemoteNotifications, object: error)
    }

    func application(_ app: UIApplication, open url: URL, options: [UIApplication.OpenURLOptionsKey: Any] = [:]) -> Bool {
        // Called when the app was launched with a url. Feel free to add additional processing here,
        // but if you want the App API to support tracking app url opens, make sure to keep this call
        return ApplicationDelegateProxy.shared.application(app, open: url, options: options)
    }

    func application(_ application: UIApplication, continue userActivity: NSUserActivity, restorationHandler: @escaping ([UIUserActivityRestoring]?) -> Void) -> Bool {
        // Called when the app was launched with an activity, including Universal Links.
        // Feel free to add additional processing here, but if you want the App API to support
        // tracking app url opens, make sure to keep this call
        return ApplicationDelegateProxy.shared.application(application, continue: userActivity, restorationHandler: restorationHandler)
    }

}
