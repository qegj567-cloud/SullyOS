import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ArrowsOutSimple, CaretDown, CaretUp, Check, CursorClick, MagnifyingGlass, X } from '@phosphor-icons/react';
import { useLocalBackHandler } from '../../hooks/useLocalBackHandler';
import { portableCssImages } from '../../utils/cssImageAssets';
import { stripImageMetadataInText } from '../../utils/imageMetadata';
import { compactCssImages } from '../../utils/cssImagePlaceholders';
import {
    computeTextareaScrollTop,
    countCssLines,
    extractMatchSnippet,
    findMatchIndexFromCursor,
    searchCssCode,
    stepCssMatchIndex,
    type CssCodeMatch,
} from '../../utils/cssCodeSearch';
import { useModalOpenMarker } from '../../utils/modalOpenMarker';
import { focusLastRule, lastRuleCaret, useElementPick, type PickEditor } from '../../utils/elementPickSession';
import './CssCodeEditor.css';

export type CssCodeEditorTone = 'light' | 'dark';

export interface CssCodeExpandModalProps {
    open: boolean;
    value: string;
    onChange: (value: string) => void;
    onClose: (selection?: [number, number]) => void;
    title?: string;
    placeholder?: string;
    disabled?: boolean;
    tone?: CssCodeEditorTone;
    focusSearchOnOpen?: boolean;
    /** 'last-rule'：放进末尾刚插好的规则块里（从「选择元素」回来时用）。 */
    initialSelection?: [number, number] | 'last-rule' | null;
    validationErrors?: string[];
    pickElement?: { start: (expanded: boolean) => void; loading: boolean };
}

function measureTextareaOffsetTop(textarea: HTMLTextAreaElement, text: string, start: number, end: number): number | null {
    if (typeof document === 'undefined' || typeof window === 'undefined') return null;
    if (textarea.clientWidth <= 0) return null;

    const style = window.getComputedStyle(textarea);
    const mirror = document.createElement('div');
    mirror.style.position = 'fixed';
    mirror.style.top = '0';
    mirror.style.left = '-9999px';
    mirror.style.visibility = 'hidden';
    mirror.style.pointerEvents = 'none';
    mirror.style.whiteSpace = 'pre-wrap';
    mirror.style.wordWrap = 'break-word';
    mirror.style.overflowWrap = 'break-word';
    mirror.style.boxSizing = 'border-box';
    mirror.style.width = `${textarea.clientWidth}px`;
    mirror.style.fontFamily = style.fontFamily;
    mirror.style.fontSize = style.fontSize;
    mirror.style.fontWeight = style.fontWeight;
    mirror.style.fontStyle = style.fontStyle;
    mirror.style.letterSpacing = style.letterSpacing;
    mirror.style.lineHeight = style.lineHeight;
    mirror.style.paddingTop = style.paddingTop;
    mirror.style.paddingRight = style.paddingRight;
    mirror.style.paddingBottom = style.paddingBottom;
    mirror.style.paddingLeft = style.paddingLeft;
    mirror.style.tabSize = style.tabSize;

    mirror.textContent = text.slice(0, start);
    const marker = document.createElement('span');
    marker.textContent = text.slice(start, end) || '\u200b';
    mirror.appendChild(marker);
    document.body.appendChild(mirror);
    try {
        return marker.offsetTop;
    } finally {
        mirror.remove();
    }
}

function scrollTextareaToMatch(
    textarea: HTMLTextAreaElement | null,
    text: string,
    match: CssCodeMatch,
    focusEditor: boolean,
): void {
    if (!textarea) return;
    const style = typeof window !== 'undefined' ? window.getComputedStyle(textarea) : null;
    const lineHeight = style ? parseFloat(style.lineHeight) || (parseFloat(style.fontSize) || 14) * 1.65 : 22;
    const paddingTop = style ? parseFloat(style.paddingTop) || 0 : 0;

    const measuredTop = measureTextareaOffsetTop(textarea, text, match.start, match.end);
    const targetTop =
        measuredTop !== null && (measuredTop > 0 || match.start === 0)
            ? Math.max(0, Math.round(measuredTop - textarea.clientHeight / 3))
            : computeTextareaScrollTop(text, match.start, lineHeight, textarea.clientHeight, paddingTop);

    if (focusEditor) {
        textarea.focus({ preventScroll: true });
        try {
            textarea.setSelectionRange(match.start, match.end);
        } catch {
            // Ignore selection errors in non-interactive or hidden states.
        }
    }
    textarea.scrollTop = targetTop;
    if (focusEditor && typeof requestAnimationFrame === 'function') {
        requestAnimationFrame(() => {
            textarea.scrollTop = targetTop;
        });
    }
}

export function CssCodeExpandModal({
    open,
    value,
    onChange,
    onClose,
    title = 'CSS 代码',
    placeholder,
    disabled,
    tone = 'light',
    focusSearchOnOpen = false,
    initialSelection = null,
    validationErrors,
    pickElement,
}: CssCodeExpandModalProps) {
    const compact = useMemo(() => compactCssImages(value), [value]);
    const dialogRef = useRef<HTMLDialogElement>(null);
    const editorRef = useRef<HTMLTextAreaElement>(null);
    const searchInputRef = useRef<HTMLInputElement>(null);
    const cursorRef = useRef<number>(0);

    const [query, setQuery] = useState('');
    const [activeIndex, setActiveIndex] = useState(-1);
    const [notice, setNotice] = useState('');

    const searchResult = useMemo(() => searchCssCode(compact.text, query), [compact.text, query]);
    const { matches, truncated } = searchResult;
    const lineCount = useMemo(() => countCssLines(compact.text), [compact.text]);

    const safeActiveIndex =
        matches.length === 0
            ? -1
            : activeIndex >= 0 && activeIndex < matches.length
                ? activeIndex
                : 0;
    const activeMatch = safeActiveIndex >= 0 ? matches[safeActiveIndex] : null;
    const activeSnippet = useMemo(
        () => (activeMatch ? extractMatchSnippet(compact.text, activeMatch) : null),
        [compact.text, activeMatch],
    );

    const handleClose = useCallback(() => {
        const editor = editorRef.current;
        const selection: [number, number] | undefined =
            editor ? [editor.selectionStart, editor.selectionEnd] : undefined;
        dialogRef.current?.close?.();
        onClose(selection);
    }, [onClose]);

    const handleBackOrEscape = useCallback(() => {
        if (typeof document !== 'undefined' && document.activeElement === searchInputRef.current) {
            searchInputRef.current?.blur();
            dialogRef.current?.focus({ preventScroll: true });
            return true;
        }
        handleClose();
        return true;
    }, [handleClose]);

    useLocalBackHandler(handleBackOrEscape, 45, open);
    useModalOpenMarker(open);

    useLayoutEffect(() => {
        if (!open) return;
        const dialog = dialogRef.current;
        if (!dialog) return;
        if (!dialog.open) {
            if (typeof dialog.showModal === 'function') {
                try {
                    dialog.showModal();
                } catch {
                    dialog.setAttribute('open', '');
                }
            } else {
                dialog.setAttribute('open', '');
            }
        }

        const editor = editorRef.current;
        if (editor && initialSelection === 'last-rule') {
            focusLastRule(editor);
            cursorRef.current = lastRuleCaret(editor.value);
        } else if (editor && Array.isArray(initialSelection)) {
            const max = compact.text.length;
            const start = Math.max(0, Math.min(initialSelection[0], max));
            const end = Math.max(start, Math.min(initialSelection[1], max));
            cursorRef.current = start;
            if (!focusSearchOnOpen && !disabled) {
                editor.focus({ preventScroll: true });
                try {
                    editor.setSelectionRange(start, end);
                } catch {
                    // Ignore selection failure on mount.
                }
            }
        } else {
            cursorRef.current = 0;
        }

        if (focusSearchOnOpen) {
            searchInputRef.current?.focus({ preventScroll: true });
            searchInputRef.current?.select();
        } else if (editor && !disabled) {
            if (typeof document === 'undefined' || document.activeElement !== editor) {
                editor.focus({ preventScroll: true });
            }
        } else {
            dialog.focus({ preventScroll: true });
        }

        return () => {
            if (dialog.open) {
                dialog.close?.();
            }
        };
        // Only run mount/open setup when `open` transitions.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [open]);

    useEffect(() => {
        if (!open) {
            setNotice('');
        }
    }, [open]);

    const jumpToIndex = useCallback(
        (nextIndex: number, focusEditor: boolean) => {
            if (nextIndex < 0 || nextIndex >= matches.length) {
                setActiveIndex(-1);
                return;
            }
            const match = matches[nextIndex];
            setActiveIndex(nextIndex);
            cursorRef.current = match.start;
            scrollTextareaToMatch(editorRef.current, compact.text, match, focusEditor);
        },
        [compact.text, matches],
    );

    const handleQueryChange = (nextQuery: string) => {
        setQuery(nextQuery);
        if (!nextQuery) {
            setActiveIndex(-1);
            return;
        }
        const nextResult = searchCssCode(compact.text, nextQuery);
        if (nextResult.matches.length === 0) {
            setActiveIndex(-1);
            return;
        }
        const nearest = findMatchIndexFromCursor(nextResult.matches, cursorRef.current, 1);
        setActiveIndex(nearest);
        const match = nextResult.matches[nearest];
        scrollTextareaToMatch(editorRef.current, compact.text, match, false);
    };

    const stepMatch = (delta: 1 | -1, focusEditor: boolean) => {
        if (matches.length === 0) return;
        const base = safeActiveIndex;
        const nextIndex = stepCssMatchIndex(matches.length, base, delta);
        jumpToIndex(nextIndex, focusEditor);
    };

    const handleDialogKeyDown = (event: React.KeyboardEvent<HTMLDialogElement>) => {
        if ((event.ctrlKey || event.metaKey) && !event.altKey && event.key.toLowerCase() === 'f') {
            event.preventDefault();
            event.stopPropagation();
            searchInputRef.current?.focus({ preventScroll: true });
            searchInputRef.current?.select();
        }
    };

    const handleSearchKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
        if (event.nativeEvent.isComposing) return;
        if (event.key === 'Enter') {
            event.preventDefault();
            if (matches.length === 0) return;
            if (matches.length === 1) {
                jumpToIndex(0, true);
                return;
            }
            stepMatch(event.shiftKey ? -1 : 1, false);
        }
    };

    if (!open || typeof document === 'undefined') return null;

    const showImageFooter = compact.count > 0 || value.includes('blobref:');

    return createPortal(
        <dialog
            ref={dialogRef}
            className="css-code-dialog"
            data-tone={tone}
            tabIndex={-1}
            aria-label={`放大编辑 ${title}`}
            onKeyDown={handleDialogKeyDown}
            onClick={event => {
                if (event.target === dialogRef.current) {
                    handleClose();
                }
            }}
            onCancel={event => {
                event.preventDefault();
                event.stopPropagation();
                handleBackOrEscape();
            }}
        >
            <div className="css-code-dialog-shell">
                <header className="css-code-dialog-header">
                    <div className="css-code-dialog-heading">
                        <h2>{title}</h2>
                        <small>{lineCount > 0 ? `共 ${lineCount} 行 · ${compact.text.length} 字` : '暂无代码'}</small>
                    </div>
                    {pickElement && <button type="button" className="css-code-dialog-close css-code-pick-btn" disabled={disabled || pickElement.loading} onClick={() => pickElement.start(true)}>
                        <CursorClick size={16} aria-hidden="true" />
                        <span>选择元素</span>
                    </button>}
                    <button type="button" className="css-code-dialog-close" onClick={handleClose}>
                        <Check size={16} weight="bold" aria-hidden="true" />
                        <span>收起</span>
                    </button>
                </header>

                <div className="css-code-search-bar" role="search" aria-label={`搜索${title}`}>
                    <div className="css-code-search-field">
                        <MagnifyingGlass size={15} aria-hidden="true" />
                        <input
                            ref={searchInputRef}
                            type="search"
                            value={query}
                            onChange={event => handleQueryChange(event.target.value)}
                            onKeyDown={handleSearchKeyDown}
                            placeholder="搜索选择器、属性或关键词…"
                            aria-label="搜索 CSS 代码"
                            spellCheck={false}
                            autoComplete="off"
                            autoCorrect="off"
                            autoCapitalize="off"
                        />
                        {query && (
                            <button
                                type="button"
                                className="css-code-search-clear"
                                aria-label="清空搜索"
                                onClick={() => {
                                    handleQueryChange('');
                                    searchInputRef.current?.focus({ preventScroll: true });
                                }}
                            >
                                <X size={13} aria-hidden="true" />
                            </button>
                        )}
                    </div>

                    {query && (
                        <span className="css-code-search-count" data-empty={matches.length === 0 ? 'true' : undefined} role="status">
                            {matches.length > 0 ? `${safeActiveIndex + 1} / ${matches.length}${truncated ? '+' : ''}` : '无匹配'}
                        </span>
                    )}

                    <button
                        type="button"
                        className="css-code-search-nav"
                        disabled={matches.length === 0}
                        aria-label="上一处匹配"
                        title="上一处 (Shift+Enter)"
                        onClick={() => stepMatch(-1, true)}
                    >
                        <CaretUp size={16} aria-hidden="true" />
                    </button>
                    <button
                        type="button"
                        className="css-code-search-nav"
                        disabled={matches.length === 0}
                        aria-label="下一处匹配"
                        title="下一处 (Enter)"
                        onClick={() => stepMatch(1, true)}
                    >
                        <CaretDown size={16} aria-hidden="true" />
                    </button>
                </div>

                {activeSnippet && activeMatch && (
                    <button
                        type="button"
                        className="css-code-match-strip"
                        onClick={() => jumpToIndex(safeActiveIndex, true)}
                        title="点击定位并选中代码中的这一处"
                    >
                        <span className="css-code-match-line">第 {activeSnippet.line} 行</span>
                        <span className="css-code-match-snippet">
                            {activeSnippet.before}
                            <mark>{activeSnippet.hit}</mark>
                            {activeSnippet.after}
                        </span>
                        <span className="css-code-match-jump">定位</span>
                    </button>
                )}

                <textarea
                    ref={editorRef}
                    className="css-code-dialog-textarea"
                    aria-label={`全屏编辑 ${title}`}
                    value={compact.text}
                    placeholder={placeholder}
                    disabled={disabled}
                    spellCheck={false}
                    autoComplete="off"
                    autoCorrect="off"
                    autoCapitalize="off"
                    onSelect={event => {
                        cursorRef.current = event.currentTarget.selectionStart;
                    }}
                    onChange={event => {
                        cursorRef.current = event.target.selectionStart;
                        onChange(compact.expand(event.target.value));
                    }}
                />

                {validationErrors && validationErrors.length > 0 && (
                    <div className="css-code-dialog-errors" role="alert">
                        {validationErrors.map((err, index) => (
                            <p key={`${err}-${index}`}>{err}</p>
                        ))}
                    </div>
                )}

                {showImageFooter && (
                    <footer className="css-code-dialog-footer">
                        <p>图片已折叠为短名称显示；复制完整 CSS 时会包含图片。</p>
                        <div className="flex items-center gap-2">
                            {notice && <span role="status">{notice}</span>}
                            <button
                                type="button"
                                disabled={disabled}
                                onClick={async () => {
                                    try {
                                        await navigator.clipboard.writeText(await stripImageMetadataInText(await portableCssImages(value)));
                                        setNotice('已复制完整 CSS');
                                    } catch {
                                        setNotice('复制失败，请重试');
                                    }
                                }}
                            >
                                复制完整 CSS（含图片）
                            </button>
                        </div>
                    </footer>
                )}
            </div>
        </dialog>,
        document.body,
    );
}

export interface CssCodeEditorProps extends Omit<React.TextareaHTMLAttributes<HTMLTextAreaElement>, 'value' | 'onChange'> {
    value: string;
    onChange: (value: string) => void;
    title?: string;
    tone?: CssCodeEditorTone;
    validationErrors?: string[];
    /** 开放「选择元素」：编辑器类别决定可选范围，field 用来认回这一个输入框。 */
    pick?: { editor: PickEditor; field: string };
}

export default function CssCodeEditor({
    value,
    onChange,
    title,
    tone = 'light',
    validationErrors,
    pick,
    ...props
}: CssCodeEditorProps) {
    const compact = useMemo(() => compactCssImages(value), [value]);
    const lineCount = useMemo(() => countCssLines(compact.text), [compact.text]);
    const [notice, setNotice] = useState('');
    const [expandState, setExpandState] = useState<{ open: boolean; focusSearch: boolean; afterPick?: boolean }>({ open: false, focusSearch: false });

    const inlineRef = useRef<HTMLTextAreaElement>(null);
    const triggerRef = useRef<HTMLButtonElement | null>(null);
    const selectionRef = useRef<[number, number] | null>(null);

    const modalTitle = title || (typeof props['aria-label'] === 'string' && props['aria-label']) || 'CSS 代码';

    const pickElement = useElementPick({
        editor: pick?.editor, field: pick?.field ?? '', value, onChange, textarea: inlineRef,
        expand: inserted => setExpandState({ open: true, focusSearch: false, afterPick: inserted }),
    });

    const openExpanded = (focusSearch: boolean, button: HTMLButtonElement | null) => {
        triggerRef.current = button;
        setExpandState({ open: true, focusSearch });
    };

    const handleExpandedClose = useCallback((selection?: [number, number]) => {
        setExpandState({ open: false, focusSearch: false });
        if (selection) {
            selectionRef.current = selection;
        }
        triggerRef.current?.focus({ preventScroll: true });
    }, []);

    return (
        <div className="css-code-editor">
            <div className="css-code-toolbar">
                {lineCount > 0 && <span className="css-code-meta">共 {lineCount} 行</span>}
                <div className="css-code-toolbar-actions">
                    {pickElement && <button type="button" className="css-code-toolbar-btn css-code-pick-btn" disabled={props.disabled || pickElement.loading} onClick={() => pickElement.start(false)}>
                        <CursorClick size={14} aria-hidden="true" />
                        <span>选择元素</span>
                    </button>}
                    <button
                        type="button"
                        className="css-code-toolbar-btn"
                        disabled={props.disabled}
                        aria-label={`搜索${modalTitle}`}
                        onClick={event => openExpanded(true, event.currentTarget)}
                    >
                        <MagnifyingGlass size={14} aria-hidden="true" />
                        <span>搜索</span>
                    </button>
                    <button
                        type="button"
                        className="css-code-toolbar-btn"
                        disabled={props.disabled}
                        aria-label={`放大编辑${modalTitle}`}
                        onClick={event => openExpanded(false, event.currentTarget)}
                    >
                        <ArrowsOutSimple size={14} aria-hidden="true" />
                        <span>放大</span>
                    </button>
                </div>
            </div>

            <textarea
                ref={inlineRef}
                {...props}
                value={compact.text}
                onSelect={event => {
                    selectionRef.current = [event.currentTarget.selectionStart, event.currentTarget.selectionEnd];
                    props.onSelect?.(event);
                }}
                onChange={event => {
                    selectionRef.current = [event.target.selectionStart, event.target.selectionEnd];
                    onChange(compact.expand(event.target.value));
                }}
            />

            {(compact.count > 0 || value.includes('blobref:')) && (
                <div className="css-code-image-bar">
                    <p>图片使用短名称显示；复制完整 CSS 时会包含图片。</p>
                    <button
                        type="button"
                        disabled={props.disabled}
                        onClick={async () => {
                            try {
                                await navigator.clipboard.writeText(await stripImageMetadataInText(await portableCssImages(value)));
                                setNotice('已复制完整 CSS');
                            } catch {
                                setNotice('复制失败，请重试');
                            }
                        }}
                    >
                        复制完整 CSS（含图片）
                    </button>
                    {notice && <p role="status">{notice}</p>}
                </div>
            )}

            <CssCodeExpandModal
                open={expandState.open}
                value={value}
                onChange={onChange}
                onClose={handleExpandedClose}
                title={modalTitle}
                placeholder={props.placeholder}
                disabled={props.disabled}
                tone={tone}
                focusSearchOnOpen={expandState.focusSearch}
                initialSelection={expandState.afterPick ? 'last-rule' : selectionRef.current}
                validationErrors={validationErrors}
                pickElement={pickElement}
            />
        </div>
    );
}
