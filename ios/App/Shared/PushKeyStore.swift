import Foundation
import Security
import CryptoKit

/// Web Push 收件密钥：P-256 私钥（32 字节原始格式）和 auth（16 字节）连在一起，存成钥匙串里的一条。
/// 主 App 生成后把公钥交给页面登记订阅；通知服务扩展只读，用来解密推送。见 docs/ios-native-push.md。
enum PushKeyStore {
    struct Keys {
        let privateKey: Data
        let auth: Data
    }

    struct KeychainError: Error {
        let status: OSStatus
    }

    // 不设 kSecAttrAccessGroup：主 App 和扩展的 keychain-access-groups 都只列了同一个组
    // （<前缀>.com.friedsully.os.push），列表第一项就是默认访问组，新建的条目落在那里，两边都读得到。
    private static let query: [String: Any] = [
        kSecClass as String: kSecClassGenericPassword,
        kSecAttrService as String: "com.friedsully.os.push",
        kSecAttrAccount as String: "webpush-keys"
    ]

    /// 扩展用：只读，没有或读不出来就返回 nil。
    static func load() -> Keys? {
        guard let data = try? read() else { return nil }
        return parse(data)
    }

    /// 主 App 用：第一次生成一对存进去，之后一直返回同一对。
    static func loadOrCreate() throws -> Keys {
        let existing = try read()
        if let data = existing, let keys = parse(data) { return keys }
        // 长度不对的坏条目删掉重建。插件调用都在 Capacitor 的同一条串行队列上跑，不会两次创建撞在一起。
        if existing != nil { SecItemDelete(query as CFDictionary) }

        var auth = Data(count: 16)
        let randomStatus = auth.withUnsafeMutableBytes { SecRandomCopyBytes(kSecRandomDefault, 16, $0.baseAddress!) }
        guard randomStatus == errSecSuccess else { throw KeychainError(status: randomStatus) }
        let keys = Keys(privateKey: P256.KeyAgreement.PrivateKey().rawRepresentation, auth: auth)

        var item = query
        item[kSecValueData as String] = keys.privateKey + keys.auth
        // 首次解锁后可读：扩展要在锁屏时解密。仅本机：私钥不随备份迁到别的设备。
        item[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
        let status = SecItemAdd(item as CFDictionary, nil)
        guard status == errSecSuccess else { throw KeychainError(status: status) }
        return keys
    }

    /// 没有这一条返回 nil；其他错误（比如开机后还没解锁过）抛出，免得被当成「没有」而重建，换掉已登记的密钥。
    private static func read() throws -> Data? {
        var request = query
        request[kSecReturnData as String] = true
        var result: CFTypeRef?
        let status = SecItemCopyMatching(request as CFDictionary, &result)
        if status == errSecItemNotFound { return nil }
        guard status == errSecSuccess, let data = result as? Data else { throw KeychainError(status: status) }
        return data
    }

    private static func parse(_ data: Data) -> Keys? {
        guard data.count == 48 else { return nil }
        return Keys(privateKey: Data(data.prefix(32)), auth: Data(data.suffix(16)))
    }
}
