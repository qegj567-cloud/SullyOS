import Intents
import UserNotifications

/// 把转发点送来的兜底通知换成解密后的角色名和消息。见 docs/ios-native-push.md「通知服务扩展」。
/// 任何一步失败都只显示固定兜底文字（重装后密钥换了、订阅还没重新登记时会这样）。
class NotificationService: UNNotificationServiceExtension {
    private var contentHandler: ((UNNotificationContent) -> Void)?
    private var bestAttemptContent: UNMutableNotificationContent?

    override func didReceive(_ request: UNNotificationRequest,
                             withContentHandler contentHandler: @escaping (UNNotificationContent) -> Void) {
        self.contentHandler = contentHandler
        guard let content = request.content.mutableCopy() as? UNMutableNotificationContent else {
            return deliver(request.content)
        }
        // 先换成固定兜底文字：解不开（不是用户自己的 Worker 加密的）或超时，都只显示这一句，
        // 推送原本带的文字一律不显示，拿到推送密钥的人也没法往通知栏里塞任意内容。
        content.title = "糯米机"
        content.subtitle = ""
        content.body = "收到一条新消息"
        // 推送带的附加字段也不留：解不开的推送点开后只回到 App，不按里面的角色 ID 跳转。
        content.userInfo = [:]
        bestAttemptContent = content

        if let amsg = request.content.userInfo["amsg"] as? String,
           let keys = PushKeyStore.load(),
           let display = PushDisplay.decrypt(amsg: amsg, privateKey: keys.privateKey, authSecret: keys.auth) {
            if let title = display.title { content.title = title }
            content.body = display.body
            if let charId = display.charId { content.threadIdentifier = "amsg-\(charId)" }
            // 密文用完就丢，只留点按跳转要的那一格：写好的去处，或者角色 ID。
            content.userInfo = (display.target ?? display.charId).map { ["charId": $0] } ?? [:]
            if display.silent { content.sound = nil }

            if #available(iOS 15.0, *),
               let charId = display.charId,
               let avatar = NotificationAvatarStore.load(charId: charId) {
                return deliverAsMessage(content, charId: charId, avatar: avatar)
            }
        }
        deliver(content)
    }

    /// 按「角色发来的消息」显示（苹果的通讯通知）：左边的 App 图标换成角色头像。
    /// 主 App 还没存这个角色的头像时（别的用户空间的角色、头像图拿不到）照普通通知显示。
    @available(iOS 15.0, *)
    private func deliverAsMessage(_ content: UNMutableNotificationContent, charId: String, avatar: Data) {
        let sender = INPerson(personHandle: INPersonHandle(value: charId, type: .unknown),
                              nameComponents: nil,
                              displayName: content.title,
                              image: INImage(imageData: avatar),
                              contactIdentifier: nil,
                              customIdentifier: charId)
        let intent = INSendMessageIntent(recipients: nil,
                                         outgoingMessageType: .outgoingMessageText,
                                         content: content.body,
                                         speakableGroupName: nil,
                                         conversationIdentifier: content.threadIdentifier,
                                         serviceName: nil,
                                         sender: sender,
                                         attachments: nil)
        let interaction = INInteraction(intent: intent, response: nil)
        interaction.direction = .incoming
        // 苹果要求先登记这条往来再换样式；登记失败也照样试着换，换不了就按普通通知显示。
        interaction.donate { _ in
            let updated = (try? content.updating(from: intent)) ?? content
            DispatchQueue.main.async { self.deliver(updated) }
        }
    }

    override func serviceExtensionTimeWillExpire() {
        if let content = bestAttemptContent { deliver(content) }
    }

    /// 通知只交一次：头像那条路是异步的，可能和超时兜底撞上。
    private func deliver(_ content: UNNotificationContent) {
        guard let handler = contentHandler else { return }
        contentHandler = nil
        handler(content)
    }
}
