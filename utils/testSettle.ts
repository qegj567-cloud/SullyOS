/**
 * 测试用：等界面触发的本机异步（fake-indexeddb 的读写、Promise 链、React 更新）走完。
 *
 * 数事件循环的轮次，不只数毫秒：固定等几十毫秒在机器忙的时候可能只转了一两轮，读写还没做完，断言就落空。
 * 模拟的数据库每一步要一轮 setImmediate，几百轮够走完一次点按引起的全部读写；空闲时约几十毫秒。
 * ms 是至少要等的时间，被测的代码自己带短定时器时才需要。加载时就取走真的计时函数，测试里换成假计时器也照常能等。
 */
const { setTimeout: later, setImmediate: nextTurn } = globalThis;
const now = performance.now.bind(performance);
export async function settleTurns(ms = 0): Promise<void> {
    const end = now() + ms;
    for (let turn = 0; turn < 30 || now() < end; turn++) {
        for (let step = 0; step < 10; step++) await new Promise(resolve => nextTurn(resolve));
        await new Promise(resolve => later(resolve, 0));
    }
}
