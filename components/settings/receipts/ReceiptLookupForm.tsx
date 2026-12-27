import React, { useEffect, useRef, useState } from 'react';
import { COMMON_TIMEZONES } from '../../../utils/timezone';
import { receiptCents, receiptMemoPrefix, type ReceiptQuery } from '../../../utils/supportReceiptQuery';

const otherZones = typeof Intl.supportedValuesOf === 'function'
    ? Intl.supportedValuesOf('timeZone').filter(zone => !COMMON_TIMEZONES.some(item => item.id === zone) && zone !== 'UTC') : [];

export function ReceiptLookupForm({ byMemo, onChangeMethod, busy, error, clearError, onLookup, children }: {
    byMemo: boolean; onChangeMethod: () => void;
    busy: boolean; error: string; clearError: () => void;
    onLookup: (query: ReceiptQuery) => void; children: React.ReactNode;
}) {
    const memoLabel = useRef<HTMLLabelElement>(null);
    const [amount, setAmount] = useState('');
    const [stamp, setStamp] = useState('');
    const [memoClue, setMemoClue] = useState<'amount' | 'signature'>('amount');
    const [prefix, setPrefix] = useState('');
    const [signature, setSignature] = useState('');
    const [zone, setZone] = useState('Asia/Shanghai');
    const [formError, setFormError] = useState('');
    useEffect(() => {
        setFormError('');
        if (byMemo) memoLabel.current?.focus();
    }, [byMemo]);
    const deviceZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    const showAmount = !byMemo || memoClue === 'amount';
    function clear() { setFormError(''); clearError(); }

    function submit(event: React.FormEvent) {
        event.preventDefault();
        if (busy) return;
        clear();
        const query: ReceiptQuery = {};
        if (showAmount) {
            query.cents = receiptCents(amount);
            if (!query.cents) { setFormError('请填写账单上的实付金额，最多两位小数。'); return; }
        }
        if (!byMemo && stamp) { query.minute = stamp; query.zone = zone; }
        if (byMemo) {
            query.prefix = receiptMemoPrefix(prefix);
            if (!query.prefix) { setFormError('请填写原始留言的前两个字；仅有一个字时填写一个字。'); return; }
            if (memoClue === 'signature') {
                query.signature = signature.trim();
                if (!query.signature) { setFormError('请填写打赏时留下的完整署名。'); return; }
            }
        } else if (!query.minute) { setFormError('请填写付款时间。'); return; }
        onLookup(query);
    }

    return <form className="feeding-form" onSubmit={submit} onChange={clear}>
        <fieldset disabled={busy} className="feeding-fields">
            {byMemo && <>
                <label ref={memoLabel} tabIndex={-1}>原始留言前两个字<input value={prefix} onChange={e => setPrefix(e.target.value)} required autoComplete="off" placeholder="仅有一个字时填写一个字" /></label>
                <fieldset className="receipt-clues"><legend>请选择一项用于核对（二选一）</legend>
                    <label><input type="radio" name="memo-clue" checked={memoClue === 'amount'} onChange={() => setMemoClue('amount')} />实付金额</label>
                    <label><input type="radio" name="memo-clue" checked={memoClue === 'signature'} onChange={() => setMemoClue('signature')} />完整留言署名</label>
                </fieldset>
            </>}
            {showAmount && <label>实付金额（元）<input inputMode="decimal" autoComplete="off" required value={amount}
                onChange={e => setAmount(e.target.value)} placeholder="按账单填写，如 6.66" /></label>}
            {byMemo && memoClue === 'signature' && <label>打赏时留下的完整署名<input value={signature} required onChange={e => setSignature(e.target.value)} autoComplete="off" placeholder="感谢名单上显示的名字" /></label>}
            {!byMemo && <>
                <label>付款时间<input type="datetime-local" required step="60" value={stamp} onChange={e => setStamp(e.target.value)} /></label>
                <label>账单显示的时区<select value={zone} onChange={e => setZone(e.target.value)}>
                    {COMMON_TIMEZONES.map(item => <option key={item.id} value={item.id}>{item.label}</option>)}
                    {deviceZone && !COMMON_TIMEZONES.some(item => item.id === deviceZone) && deviceZone !== 'UTC' &&
                        <option value={deviceZone}>本机时区（{deviceZone}）</option>}
                    <option value="UTC">UTC（世界协调时）</option>
                    {otherZones.length > 0 && <optgroup label="其他地区">{otherZones.filter(id => id !== deviceZone)
                        .map(id => <option key={id} value={id}>{id}</option>)}</optgroup>}
                </select></label>
                <p>请按账单填写日期和时间，精确到分钟。海外账单可选择当地时区，系统会自动换算。</p>
            </>}
        </fieldset>
        <p>提交后由 Sully 的 Cloudflare 服务核对，仅在唯一匹配时打开小票。</p>
        {children}
        {(formError || error) && <p role="alert">{formError || error}</p>}
        <button type="button" className="feeding-method" disabled={busy} onClick={() => {
            clear(); onChangeMethod();
        }}>{byMemo ? '返回金额＋时间查询' : '时间不符？使用留言查找'}</button>
    </form>;
}
