import UIKit
import Capacitor

/// 自动备份用到的几样原生能力，页面那头在 utils/autoBackup.ts。备份文件本身由 @capacitor/filesystem 写进
/// Documents/自动备份；Info.plist 打开了 UIFileSharingEnabled，用户在「文件」App 的「我的 iPhone」里看得到。
/// 设计见 docs/auto-backup.md。
@objc(AutoBackupPlugin)
public class AutoBackupPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "AutoBackupPlugin"
    public let jsName = "AutoBackup"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "freeSpace", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "prepareFolder", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "beginBackgroundTask", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "endBackgroundTask", returnType: CAPPluginReturnPromise)
    ]

    private var backgroundTask: UIBackgroundTaskIdentifier = .invalid

    /// 系统给「重要数据」的可用空间：会算上系统能腾出来的可清除空间，和「设置 › 通用 › iPhone 储存空间」口径接近。
    @objc func freeSpace(_ call: CAPPluginCall) {
        do {
            let home = URL(fileURLWithPath: NSHomeDirectory())
            let values = try home.resourceValues(forKeys: [.volumeAvailableCapacityForImportantUsageKey])
            call.resolve(["bytes": values.volumeAvailableCapacityForImportantUsage ?? 0])
        } catch {
            call.reject("无法读取可用空间", nil, error)
        }
    }

    /// 在 Documents 下建好文件夹，并标成不进 iCloud 设备备份：里面是整份数据的副本，
    /// 网页数据库本身已经在设备备份里，再备一遍只是白占用户的 iCloud 空间。
    @objc func prepareFolder(_ call: CAPPluginCall) {
        guard let path = call.getString("path"), !path.isEmpty, !path.contains("..") else {
            call.reject("文件夹名称有误")
            return
        }
        do {
            let documents = try FileManager.default.url(for: .documentDirectory, in: .userDomainMask, appropriateFor: nil, create: true)
            var folder = documents.appendingPathComponent(path, isDirectory: true)
            try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
            var values = URLResourceValues()
            values.isExcludedFromBackup = true
            try folder.setResourceValues(values)
            call.resolve()
        } catch {
            call.reject("无法创建备份文件夹", nil, error)
        }
    }

    /// 备份进行中切到后台时，向系统多要一段时间写完。时间用完系统会挂起页面，
    /// 留下的 .partial 文件下次开始前清掉，之前写好的备份不受影响。同一时间只开一个。
    @objc func beginBackgroundTask(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            self.finishBackgroundTask()
            self.backgroundTask = UIApplication.shared.beginBackgroundTask(withName: "SullyOS 自动备份") { [weak self] in
                self?.finishBackgroundTask()
            }
            call.resolve()
        }
    }

    @objc func endBackgroundTask(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            self.finishBackgroundTask()
            call.resolve()
        }
    }

    private func finishBackgroundTask() {
        guard backgroundTask != .invalid else { return }
        UIApplication.shared.endBackgroundTask(backgroundTask)
        backgroundTask = .invalid
    }
}
