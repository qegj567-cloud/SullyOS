import React, { useCallback, useEffect, useRef, useState } from 'react';
import Modal, { MODAL_PRIMARY_BUTTON_CLASS, MODAL_SECONDARY_BUTTON_CLASS } from '../os/Modal';
import Checkbox from '../os/Checkbox';
import { FIELD_HELP_CLASS, ROW_CLASS, ROW_SUB_CLASS, ROW_TITLE_CLASS } from '../os/fieldStyles';
import { useLocalBackHandler } from '../../hooks/useLocalBackHandler';
import { CARD_OPTIONAL_BACKGROUNDS, externalImageHost, type CardBackgroundKey } from '../../utils/characterCard';

type Mode = 'export' | 'import';
type Picked = CardBackgroundKey[] | null;
interface Request { mode: Mode; card: Partial<Record<CardBackgroundKey, unknown>>; offered: CardBackgroundKey[]; settle: (picked: Picked) => void }

const CardBackgroundsDialog: React.FC<Request> = ({ mode, card, offered, settle }) => {
    const [picked, setPicked] = useState<CardBackgroundKey[]>([]);
    const importing = mode === 'import';
    // 导入时关掉弹窗照常导入角色、不采用背景，放弃整张卡走「取消导入」；导出时关掉就是不导出。
    const close = () => settle(importing ? [] : null);
    useLocalBackHandler(() => { close(); return true; }, 60);
    return (
        <Modal
            isOpen
            title={importing ? '导入角色卡' : '导出角色卡'}
            onClose={close}
            footer={<div className="flex flex-col gap-2 w-full">
                <button type="button" className={MODAL_PRIMARY_BUTTON_CLASS} onClick={() => settle(picked)}>{importing ? '导入' : '导出'}</button>
                {importing && <button type="button" className={MODAL_SECONDARY_BUTTON_CLASS} onClick={() => settle(null)}>取消导入</button>}
            </div>}
        >
            <p className={`${FIELD_HELP_CLASS} mb-2`}>{importing ? '此角色卡附带以下背景与场景，请选择要采用的内容。' : '请选择随角色卡带出的背景与场景。'}</p>
            {offered.map(key => {
                const host = externalImageHost(card[key]);
                return <Checkbox
                    key={key}
                    className={ROW_CLASS}
                    checked={picked.includes(key)}
                    onChange={next => setPicked(current => next ? [...current, key] : current.filter(item => item !== key))}
                    label={<>
                        <span className={ROW_TITLE_CLASS}>{CARD_OPTIONAL_BACKGROUNDS[key]}</span>
                        {/* 外部图片显示时会向对方服务器发请求，域名写全不截断 */}
                        {host && <span className={`${ROW_SUB_CLASS} break-all`}>外部图片 · {host}</span>}
                    </>}
                />;
            })}
        </Modal>
    );
};

/** 导出、导入角色卡前勾选背景与场景。返回勾选的字段；null 表示放弃这次导出或导入。 */
export function useCardBackgroundsDialog() {
    const [request, setRequest] = useState<Request | null>(null);
    const pending = useRef<((picked: Picked) => void) | null>(null);
    const pickCardBackgrounds = useCallback((mode: Mode, card: Request['card'], offered: CardBackgroundKey[]) => new Promise<Picked>(resolve => {
        pending.current?.(null);
        const settle = (picked: Picked) => { pending.current = null; setRequest(null); resolve(picked); };
        pending.current = settle;
        setRequest({ mode, card, offered, settle });
    }), []);
    // 页面关掉时还开着弹窗，按放弃处理
    useEffect(() => () => pending.current?.(null), []);
    return { pickCardBackgrounds, cardBackgroundsDialog: request && <CardBackgroundsDialog {...request} /> };
}
