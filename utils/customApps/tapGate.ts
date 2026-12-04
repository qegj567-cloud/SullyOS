// 「用户触发」的认定，跑在渲染器里。规则见 docs/custom-apps.md「调模型」。
//
// 用户的操作先到渲染器、再转告 Worker，所以渲染器看到的点按是 App 伪造不了的。
// 一次真实的点按（点击或回车）之后几秒内的一次调模型算用户触发，用掉就没了。
// 打字、滑动、指针移动不算，否则 App 可以做成每敲一个字调一次。

export interface TapEvent {
  type: string;
  /** 脚本造出来的事件是 false；渲染器从不替 App 派发事件，这里再守一道。 */
  isTrusted: boolean;
  key?: string;
  repeat?: boolean;
  isComposing?: boolean;
}

export function createTapGate(windowMs: number, now: () => number = Date.now) {
  let tapAt = Number.NEGATIVE_INFINITY;
  return {
    /** 接到 click / keydown 时调。按住回车的连发和输入法选词的回车不算。 */
    note(event: TapEvent): void {
      if (!event.isTrusted) return;
      if (event.type === 'keydown' && (event.key !== 'Enter' || event.repeat || event.isComposing)) return;
      tapAt = now();
    },
    /** 有没有一次还没用掉的点按；有就用掉。 */
    take(): boolean {
      const fresh = now() - tapAt <= windowMs;
      tapAt = Number.NEGATIVE_INFINITY;
      return fresh;
    },
  };
}
