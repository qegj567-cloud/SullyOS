import ActivityKit
import SwiftUI
import UIKit
import WidgetKit

/// 「通话中」在灵动岛和锁屏上的样子。没有灵动岛的机型只用锁屏那份。
@main
struct CallActivityWidget: Widget {
    var body: some WidgetConfiguration {
        ActivityConfiguration(for: CallActivityAttributes.self) { context in
            HStack(spacing: 12) {
                CallAvatar(charId: context.attributes.charId, size: 44)
                CallTitle(name: context.attributes.charName)
                Spacer(minLength: 8)
                CallTimer(startedAt: context.attributes.startedAt)
                    .font(.title2)
                    .frame(maxWidth: 96)
            }
            .padding(16)
            .widgetURL(CallActivityAttributes.returnURL)
        } dynamicIsland: { context in
            DynamicIsland {
                // 中间区域从镜头下沿开始排，两侧往下让一点才对得齐。名字放中间，长名字才有地方。
                DynamicIslandExpandedRegion(.leading) {
                    CallAvatar(charId: context.attributes.charId, size: 44)
                        .padding(.top, 10)
                }
                DynamicIslandExpandedRegion(.center) {
                    CallTitle(name: context.attributes.charName)
                        .frame(maxWidth: .infinity, alignment: .leading)
                }
                DynamicIslandExpandedRegion(.trailing) {
                    CallTimer(startedAt: context.attributes.startedAt)
                        .font(.title3)
                        .frame(width: 72, height: 44, alignment: .trailing)
                        .padding(.top, 10)
                }
            } compactLeading: {
                CallAvatar(charId: context.attributes.charId, size: 24)
            } compactTrailing: {
                CallTimer(startedAt: context.attributes.startedAt)
                    .font(.caption)
                    .frame(maxWidth: 44)
            } minimal: {
                CallAvatar(charId: context.attributes.charId, size: 24)
            }
            .widgetURL(CallActivityAttributes.returnURL)
            .keylineTint(.green)
        }
    }
}

private struct CallTitle: View {
    let name: String

    var body: some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(name).font(.headline).lineLimit(1)
            Text("通话中").font(.subheadline).foregroundStyle(.secondary)
        }
    }
}

private struct CallTimer: View {
    let startedAt: Date

    var body: some View {
        // 计时文字默认会占满可用宽度，外面都要限宽；满一小时变长时缩小字号，不截断。
        Text(timerInterval: startedAt...startedAt.addingTimeInterval(24 * 3600), countsDown: false)
            .monospacedDigit()
            .multilineTextAlignment(.trailing)
            .lineLimit(1)
            .minimumScaleFactor(0.6)
            .foregroundStyle(.green)
    }
}

private struct CallAvatar: View {
    let charId: String
    let size: CGFloat

    var body: some View {
        Group {
            if let avatar {
                Image(uiImage: avatar).resizable().scaledToFill()
            } else {
                Image(systemName: "phone.fill").font(.system(size: size * 0.5)).foregroundStyle(.green)
            }
        }
        .frame(width: size, height: size)
        .clipShape(Circle())
        .accessibilityHidden(true)
    }

    /// 按显示尺寸缩小：图片比展示区域大时，系统可能不显示整个实时活动。
    private var avatar: UIImage? {
        guard let data = NotificationAvatarStore.load(charId: charId) else { return nil }
        return UIImage(data: data)?.preparingThumbnail(of: CGSize(width: size * 3, height: size * 3))
    }
}
