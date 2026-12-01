import Foundation
import CryptoKit

/// Web Push 消息解密（RFC 8291，aes128gcm 编码见 RFC 8188）。转发点原样转来 Worker 加密的消息体，
/// 通知服务扩展用本机私钥解开。见 docs/ios-native-push.md。
/// 只支持单条记录：推送密文最多 4KB，发送端从不分段。
/// 部署目标是 iOS 13，CryptoKit 的 HKDF 类型要 iOS 14 才有，所以 HKDF 用 HMAC 自己拼。
enum WebPushCrypto {
    struct DecryptError: Error {}

    /// - Parameters:
    ///   - body: 完整消息体：salt(16) | rs(4，大端) | idlen(1) | 发送方公钥(idlen) | 密文
    ///   - privateKey: 本机 P-256 私钥，32 字节原始格式
    ///   - authSecret: 订阅时交出去的 16 字节 auth
    /// - Returns: 去掉填充后的明文
    static func decrypt(body: Data, privateKey: Data, authSecret: Data) throws -> Data {
        let bytes = [UInt8](body)
        guard bytes.count > 21, authSecret.count == 16 else { throw DecryptError() }
        let salt = Array(bytes[0..<16])
        let recordSize = bytes[16..<20].reduce(0) { $0 << 8 | Int($1) }
        let keyIdLength = Int(bytes[20])
        let headerLength = 21 + keyIdLength
        // keyid 是发送方的非压缩公钥（65 字节）；密文至少有 16 字节标签加 1 字节分隔符，且整条不超过 rs。
        guard keyIdLength == 65,
              bytes.count >= headerLength + 17,
              bytes.count - headerLength <= recordSize else { throw DecryptError() }
        let senderPublicKey = bytes[21..<headerLength]

        let receiver = try P256.KeyAgreement.PrivateKey(rawRepresentation: privateKey)
        let sender = try P256.KeyAgreement.PublicKey(x963Representation: senderPublicKey)
        let ecdhSecret = try receiver.sharedSecretFromKeyAgreement(with: sender).withUnsafeBytes { [UInt8]($0) }

        let keyInfo = Array("WebPush: info\0".utf8) + [UInt8](receiver.publicKey.x963Representation) + senderPublicKey
        let ikm = expand(extract(salt: [UInt8](authSecret), ikm: ecdhSecret), info: keyInfo, length: 32)
        let prk = extract(salt: salt, ikm: ikm)
        let cek = expand(prk, info: Array("Content-Encoding: aes128gcm\0".utf8), length: 16)
        let nonce = expand(prk, info: Array("Content-Encoding: nonce\0".utf8), length: 12)

        let record = bytes[headerLength...]
        let box = try AES.GCM.SealedBox(nonce: AES.GCM.Nonce(data: nonce),
                                        ciphertext: record.dropLast(16),
                                        tag: record.suffix(16))
        var padded = [UInt8](try AES.GCM.open(box, using: SymmetricKey(data: cek)))
        // 最后一条记录的明文是：内容 | 0x02 | 任意个 0x00
        while padded.last == 0 { padded.removeLast() }
        guard padded.last == 2 else { throw DecryptError() }
        return Data(padded.dropLast())
    }

    /// HKDF-Extract（RFC 5869）
    private static func extract(salt: [UInt8], ikm: [UInt8]) -> [UInt8] {
        Array(HMAC<SHA256>.authenticationCode(for: ikm, using: SymmetricKey(data: salt)))
    }

    /// HKDF-Expand。这里要的长度都不超过 32 字节，只算第一块 T(1) = HMAC(PRK, info | 0x01)。
    private static func expand(_ prk: [UInt8], info: [UInt8], length: Int) -> [UInt8] {
        precondition(length <= 32)
        return Array(HMAC<SHA256>.authenticationCode(for: info + [1], using: SymmetricKey(data: prk)).prefix(length))
    }
}
