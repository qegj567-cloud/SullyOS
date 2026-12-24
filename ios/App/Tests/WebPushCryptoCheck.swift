// 通知服务扩展解密链路的回归检查，在 Mac 上直接跑（在仓库根目录）：
//
//   swiftc ios/App/Shared/WebPushCrypto.swift ios/App/NotificationService/PushDisplay.swift \
//     ios/App/Tests/WebPushCryptoCheck.swift -o /tmp/webpush-check && /tmp/webpush-check
//
// 两组向量：RFC 8291 附录 A 的标准例子；用 Worker 实际调用的 @rei-standard/amsg-shared sendWebPush
// 加密后抓下的消息体，证明和真实发送端对得上。改了 WebPushCrypto 或 PushDisplay 都要跑一遍。

import Foundation
import CryptoKit

@main
enum WebPushCryptoCheck {
    static func main() throws {
        try rfc8291AppendixA()
        try amsgSharedSender()
        legacyPayloadFields()
        print("WebPushCryptoCheck: all passed")
    }

    /// RFC 8291 附录 A
    static func rfc8291AppendixA() throws {
        let uaPrivate = base64Url("q1dXpw3UpT5VOmu_cf_v6ih07Aems3njxI-JWgLcM94")
        let auth = base64Url("BTBZMqHH6r4Tts7J_aSIgg")
        let header = base64Url("DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8")
        let ciphertext = base64Url("8pfeW0KbunFT06SuDKoJH9Ql87S1QUrdirN6GcG7sFz1y1sqLgVi1VhjVkHsUoEsbI_0LpXMuGvnzQ")

        // 插件交给页面的 p256dh 就是这个非压缩公钥
        let uaPublic = try P256.KeyAgreement.PrivateKey(rawRepresentation: uaPrivate).publicKey.x963Representation
        check(uaPublic == base64Url("BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4"),
              "RFC: 由私钥推出的公钥")

        let plaintext = try WebPushCrypto.decrypt(body: header + ciphertext, privateKey: uaPrivate, authSecret: auth)
        check(String(decoding: plaintext, as: UTF8.self) == "When I grow up, I want to be a watermelon", "RFC: 明文")

        var tampered = header + ciphertext
        tampered[tampered.count - 1] ^= 1
        check((try? WebPushCrypto.decrypt(body: tampered, privateKey: uaPrivate, authSecret: auth)) == nil, "RFC: 篡改后应解不开")
        check((try? WebPushCrypto.decrypt(body: header, privateKey: uaPrivate, authSecret: auth)) == nil, "RFC: 只有头部应解不开")
    }

    /// amsg-shared 0.5.0-next.1 的 sendWebPush 加密，fetch 换成假的抓下消息体（标准 base64，和转发点放进负载的一样）。
    static func amsgSharedSender() throws {
        let uaPrivate = base64Url("_-7ii6aQ4MPQvLfa3ySJvdcETh9SdHc32S9i4wZ1YRw")
        let auth = base64Url("9zIPGhCcZEpuHk9fviQQ4g")
        let amsg = "FP2lRsi9rKHEopfcfzfWEwAAEABBBI1V6ZVs3X8uhB4qVsSmxB3/YPAXw410MDHxYmtP67YgRWRqHjhLJJ8qjAZ0hTklWIT76AqPCuppiptA7spxDnXCJ9HmLUWThqRGOAk9fxE6ExpV+GfyJW4BT8ukm+TWQfygsFSCfYrNlmb1xhXfba1xpgjt/MZyaNH+2bVCE+UEv5U/73bERbDoJYTb2f8avbUkPmVnMnJdw50YEzKR8g=="

        let display = PushDisplay.decrypt(amsg: amsg, privateKey: uaPrivate, authSecret: auth)
        check(display == PushDisplay(title: "小明", body: "晚安～明天见", charId: "char-1", silent: true), "amsg-shared: 精简内容")
        check(PushDisplay.decrypt(amsg: String(amsg.dropLast(2)), privateKey: uaPrivate, authSecret: auth) == display,
              "amsg-shared: 省掉填充也能解")
        check(PushDisplay.decrypt(amsg: amsg, privateKey: uaPrivate, authSecret: Data(count: 16)) == nil,
              "amsg-shared: auth 不对应解不开")
        check(PushDisplay.decrypt(amsg: "不是 base64", privateKey: uaPrivate, authSecret: auth) == nil,
              "amsg-shared: 坏 base64")
    }

    /// 还没更新的 Worker 发来的完整负载
    static func legacyPayloadFields() {
        let full = #"{"messageKind":"content","contactName":"小明","message":"在吗","metadata":{"charId":"char-2","charName":"别名"}}"#
        check(PushDisplay.parse(Data(full.utf8)) == PushDisplay(title: "小明", body: "在吗", charId: "char-2", silent: false),
              "旧负载: contactName / message / metadata.charId")

        let directive = #"{"message":"原文","notification":{"title":"通知标题","body":"通知正文"},"metadata":{"charName":"别名"}}"#
        check(PushDisplay.parse(Data(directive.utf8)) == PushDisplay(title: "通知标题", body: "通知正文", charId: nil, silent: false),
              "旧负载: notification 优先")

        let notice = #"{"title":"哔哔","body":"评论接话已完成","charId":"char-1","target":"app:friend-feed:char-1:p1"}"#
        check(PushDisplay.parse(Data(notice.utf8)) == PushDisplay(title: "哔哔", body: "评论接话已完成", charId: "char-1", silent: false, target: "app:friend-feed:char-1:p1"),
              "完成通知: 角色 ID 与点开后的去处分开")

        check(PushDisplay.parse(Data(#"{"title":"小明","body":""}"#.utf8)) == nil, "空正文按失败处理")
        check(PushDisplay.parse(Data("[1]".utf8)) == nil, "不是对象")
    }

    static func check(_ condition: Bool, _ name: String) {
        guard condition else {
            print("FAILED: \(name)")
            exit(1)
        }
    }

    static func base64Url(_ text: String) -> Data {
        var base64 = text.replacingOccurrences(of: "-", with: "+").replacingOccurrences(of: "_", with: "/")
        base64 += String(repeating: "=", count: (4 - base64.count % 4) % 4)
        return Data(base64Encoded: base64)!
    }
}
