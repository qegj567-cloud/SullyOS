import XCTest

/// 只负责真实点按和截图：点哪里、什么时候换下一项，都由 run.mjs 经本机接口告诉它。
final class KeyboardCheck: XCTestCase {
    private let env = ProcessInfo.processInfo.environment

    private func ask(_ path: String) -> [String: Any] {
        var reply: [String: Any] = [:]
        let done = DispatchSemaphore(value: 0)
        URLSession.shared.dataTask(with: URL(string: env["BASE"]! + path)!) { data, _, _ in
            reply = (data.flatMap { try? JSONSerialization.jsonObject(with: $0) } as? [String: Any]) ?? [:]
            done.signal()
        }.resume()
        _ = done.wait(timeout: .now() + 5)
        return reply
    }

    func testFields() {
        let safari = XCUIApplication(bundleIdentifier: "com.apple.mobilesafari")
        safari.launch()
        XCUIDevice.shared.orientation = .portrait
        var silent = 0
        // 每次问话最多等 5 秒；连续问不到说明脚本已经结束，不留在后台空转
        while silent < 5 {
            let order = ask("/order")
            silent = order["idle"] == nil && order["do"] == nil ? silent + 1 : 0
            switch order["do"] as? String {
            case "open":
                safari.open(URL(string: order["url"] as! String)!)
            case "tap":
                safari.coordinate(withNormalizedOffset: .zero)
                    .withOffset(CGVector(dx: order["x"] as! Double, dy: order["y"] as! Double)).tap()
            case "shot":
                let png = XCUIScreen.main.screenshot().pngRepresentation
                try? png.write(to: URL(fileURLWithPath: order["file"] as! String))
                _ = ask("/shot-done")
            case "finish":
                return
            default:
                usleep(200_000)
            }
        }
    }
}
