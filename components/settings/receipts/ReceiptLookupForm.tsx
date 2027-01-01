import React, { useEffect, useRef, useState } from 'react';
import { COMMON_TIMEZONES } from '../../../utils/timezone';
import SettingsSelect from '../SettingsSelect';
import BillTimePicker from './BillTimePicker';
import { claimStamp, receiptCents, receiptMemoPrefix, type ReceiptMonth, type ReceiptQuery } from '../../../utils/supportReceiptQuery';

const otherZones = typeof Intl.supportedValuesOf === 'function'
    ? Intl.supportedValuesOf('timeZone').filter(zone => !COMMON_TIMEZONES.some(item => item.id === zone) && zone !== 'UTC') : [];

function BillZone({ zone, onChange }: { zone: string; onChange: (value: string) => void }) {
    const deviceZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    const options = React.useMemo(() => [
        ...COMMON_TIMEZONES.map(({id,label})=>({value:id,label,description:id})),
        ...(deviceZone && !COMMON_TIMEZONES.some(item=>item.id===deviceZone) && deviceZone!=='UTC'
            ? [{value:deviceZone,label:'本机时区（'+deviceZone+'）'}] : []),
        {value:'UTC',label:'UTC（世界协调时）'},
        ...otherZones.filter(id=>id!==deviceZone).map(value=>({value,label:value})),
    ], [deviceZone]);
    return <div className="feeding-zone">账单显示的时区
        <SettingsSelect label="账单显示的时区" value={zone} options={options} searchPlaceholder="搜索城市或时区" onChange={onChange}/>
    </div>;
}

export function useBillFields(month: ReceiptMonth, clear: () => void, setError: (message: string) => void) {
    const [amount, setAmount] = useState('');
    const [stamp, setStamp] = useState('');
    const [zone, setZone] = useState('Asia/Shanghai');
    const amountField = <label>实付金额（元）<input inputMode="decimal" autoComplete="off" aria-required="true" value={amount}
        onChange={e => { setAmount(e.target.value); clear(); }} placeholder="按账单填写，如 6.66" /></label>;
    const paymentFields = <>
        <BillTimePicker month={month} zone={zone} value={stamp} onChange={value => { setStamp(value); clear(); }} />
        {amountField}
        <BillZone zone={zone} onChange={z => {
            if (z === 'Asia/Shanghai' && stamp.slice(0, 7).replace('-', '') !== month) setStamp('');
            setZone(z);
            clear();
        }} />
    </>;
    function readAmount() {
        const cents = receiptCents(amount);
        if (!cents) setError('请填写账单上的实付金额，最多两位小数。');
        return cents;
    }
    function readPayment() {
        const minute = claimStamp(stamp);
        if (!minute) { setError('请选择账单上的付款时间。'); return; }
        const cents = readAmount();
        if (cents) return { stamp: minute, zone, cents };
    }
    return { paymentFields, readPayment, amountField, readAmount };
}

export function ReceiptLookupForm({ month, byMemo, onChangeMethod, busy, error, clearError, onLookup, children }: {
    month: ReceiptMonth;
    byMemo: boolean; onChangeMethod: () => void;
    busy: boolean; error: string; clearError: () => void;
    onLookup: (query: ReceiptQuery) => void; children: React.ReactNode;
}) {
    const memoLabel = useRef<HTMLLabelElement>(null);
    const item = month === '202612' ? '车票' : '小票';
    const [memoClue, setMemoClue] = useState<'amount' | 'signature'>('amount');
    const [prefix, setPrefix] = useState('');
    const [signature, setSignature] = useState('');
    const [formError, setFormError] = useState('');
    useEffect(() => {
        setFormError('');
        if (byMemo) memoLabel.current?.focus();
    }, [byMemo]);
    function clear() { setFormError(''); clearError(); }
    const { paymentFields, readPayment, amountField, readAmount } = useBillFields(month, clear, setFormError);

    function submit(event: React.FormEvent) {
        event.preventDefault();
        if (busy) return;
        clear();
        if (!byMemo) {
            const bill = readPayment();
            if (bill) onLookup({ minute: bill.stamp, zone: bill.zone, cents: bill.cents });
            return;
        }
        const prefixClue = receiptMemoPrefix(prefix);
        if (!prefixClue) { setFormError('请填写原始留言的前两个字，仅有一个字时填写一个字。'); return; }
        if (memoClue === 'amount') {
            const cents = readAmount();
            if (cents) onLookup({ prefix: prefixClue, cents });
        } else {
            if (!signature.trim()) { setFormError('请填写打赏时留下的完整署名。'); return; }
            onLookup({ prefix: prefixClue, signature: signature.trim() });
        }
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
            {byMemo && memoClue === 'amount' && amountField}
            {byMemo && memoClue === 'signature' && <label>打赏时留下的完整署名<input value={signature} required onChange={e => setSignature(e.target.value)} autoComplete="off" placeholder="感谢名单上显示的名字" /></label>}
            {!byMemo && paymentFields}
        </fieldset>
        <p>提交后由 Sully 的 Cloudflare 服务核对，唯一匹配后打开{item}并取回备注。</p>
        {children}
        {(formError || error) && <p role="alert">{formError || error}</p>}
        <button type="button" className="feeding-method" disabled={busy} onClick={() => {
            clear(); onChangeMethod();
        }}>{byMemo ? '返回金额＋时间查询' : '时间不符？使用留言查找'}</button>
    </form>;
}
