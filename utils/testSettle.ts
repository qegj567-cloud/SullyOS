/**
 * 测试用：等界面触发的本机异步（fake-indexeddb 的读写、Promise 链、React 更新）走完。
 *
 * 数事件循环的轮次，不数毫秒：固定等 30 毫秒在机器忙的时候可能只转了一两轮，读写还没做完，断言就落空。
 * 模拟的数据库每一步要一轮 setImmediate，几百轮够走完一次点按引起的全部读写；空闲时约几十毫秒。
 */
export async function settleTurns(): Promise<void> {
    for (let turn = 0; turn < 30; turn++) {
        for (let step = 0; step < 10; step++) await new Promise(resolve => setImmediate(resolve));
        await new Promise(resolve => setTimeout(resolve));
    }
}
