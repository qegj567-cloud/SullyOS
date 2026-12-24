import React, { useState, useMemo, useRef, useLayoutEffect, useDeferredValue } from 'react';
import { useOS } from '../context/OSContext';
import { AppID as ShortcutAppID, Worldbook, WorldbookDepthRole, WorldbookPosition, WorldbookSelectiveLogic } from '../types';
import Modal, { MODAL_PRIMARY_BUTTON_CLASS } from '../components/os/Modal';
import { Books, CaretRight, Check, FolderSimplePlus, Info, ListChecks, Plus, BookOpen, DownloadSimple, Trash, UploadSimple, WarningCircle, X } from '@phosphor-icons/react';
import {
    buildWorldbookCatalog,
    computeWorldbookGroupMembershipChanges,
    normalizeWorldbookGroup,
    parseStandardWorldbook,
    resolveWorldbookCategoryMeta,
    serializeSullyWorldbook,
    splitWorldbookKeywords,
    WORLDBOOK_DEFAULT_CATEGORY,
    WORLDBOOK_POSITION_DESCRIPTIONS,
    WORLDBOOK_POSITION_LABELS,
    WORLDBOOK_ROLE_LABELS,
    type WorldbookPackage,
} from '../utils/worldbook';
import { confirmExportSafety } from '../utils/exportGuard';
import { shareOrDownloadFile } from '../utils/shareExport';
import { readShareFile } from '../utils/pngShare';
import { decodeTextFile } from '../utils/vrWorld/decodeText';
import { trackEvent } from '../utils/analytics';
import { summarizeWorldbookScenes } from '../utils/worldbookSceneEditing';
import type { WorldbookScenes } from '../utils/worldbookScenes';
import WorldbookSceneEditor from '../components/worldbook/WorldbookSceneEditor';
import { useAppShortcut } from '../utils/appShortcutLaunch';
import { useConfirmDialog } from '../hooks/useConfirmDialog';
import Switch from '../components/os/Switch';
import './worldbookLibrary.css';
import BackButton from '../components/os/BackButton';
import SearchField from '../components/os/SearchField';
import SearchHighlight from '../components/os/SearchHighlight';
import { matchesSearch } from '../utils/textSearch';
import { findHitLine } from '../utils/searchHighlight';

const SEARCH_PAGE = 50;

const WorldbookApp: React.FC = () => {
    const { closeApp, worldbooks, addWorldbook, updateWorldbook, updateWorldbooks, deleteWorldbook, deleteWorldbooks, addToast } = useOS();
    const { requestConfirm, confirmDialog } = useConfirmDialog({ portal: true });

    // View State
    const [isEditing, setIsEditing] = useState(false);
    const [editingBook, setEditingBook] = useState<Worldbook | null>(null);
    const [savingEntry, setSavingEntry] = useState(false);
    const importingDocument = useRef<{ format: 'TXT' | 'DOCX'; saving: boolean } | null>(null);
    const abandonDocument = () => {
        if (importingDocument.current) {
            if (!importingDocument.current.saving) trackEvent('世界书文档导入', { 格式: importingDocument.current.format, 结果: '放弃' });
            importingDocument.current = null;
        }
    };
    useLayoutEffect(() => abandonDocument, []);
    const [expandedCategory, setExpandedCategory] = useState<string | null>(null);
    const [collapsedOuterGroups, setCollapsedOuterGroups] = useState<Set<string>>(new Set());
    const [previewBookId, setPreviewBookId] = useState<string | null>(null);

    useAppShortcut(ShortcutAppID.Worldbook, intent => {
        abandonDocument();
        const target = worldbooks.find(book => book.id === intent.resourceId);
        setIsEditing(false);
        setIsSelecting(false);
        changeSearch('');
        setPreviewBookId(target?.id || null);
        if (target) {
            setExpandedCategory(target.category || WORLDBOOK_DEFAULT_CATEGORY);
            const g = normalizeWorldbookGroup(target.group);
            if (g) {
                setCollapsedOuterGroups(prev => {
                    const next = new Set(prev);
                    next.delete(`group:${g}`);
                    return next;
                });
            }
        }
        if (intent.resourceId && !target) addToast('该世界书已不存在，请重新设置槽位', 'error');
    });

    const [categoryPages, setCategoryPages] = useState<Record<string, number>>({});
    const [isSelecting, setIsSelecting] = useState(false);
    const [selectedBookIds, setSelectedBookIds] = useState<Set<string>>(new Set());

    // 整本世界书编辑弹窗
    const [groupEditor, setGroupEditor] = useState<{
        category: string;
        name: string;
        outerGroup: string;
        mode: 'keep' | 'constant' | 'keyword';
        scenesMode: 'keep' | 'set';
        scenes: WorldbookScenes;
    } | null>(null);
    const [savingGroup, setSavingGroup] = useState(false);

    // 外层分组（将多本世界书归入一组）编辑弹窗
    const [folderEditor, setFolderEditor] = useState<{
        mode: 'create' | 'edit';
        previousName?: string;
        name: string;
        selectedCategories: Set<string>;
    } | null>(null);
    const [savingFolder, setSavingFolder] = useState(false);

    const [togglingBusy, setTogglingBusy] = useState(false);
    const [deletingBooks, setDeletingBooks] = useState(false);
    const PAGE_SIZE = 12;

    // Edit Form State
    const [tempTitle, setTempTitle] = useState('');
    const [tempContent, setTempContent] = useState('');
    const [tempCategory, setTempCategory] = useState('');
    const [showCategoryPicker, setShowCategoryPicker] = useState(false);
    const [showImportConfirm, setShowImportConfirm] = useState(false);
    const importRef = useRef<HTMLInputElement>(null);
    // 编辑页会整页替换列表，列表卸载后滚动位置会丢；进编辑页前记下，回来时还原，免得每次都回到顶部。
    const listScrollRef = useRef<HTMLDivElement>(null);
    const listScrollTopRef = useRef(0);
    useLayoutEffect(() => {
        if (!isEditing && listScrollRef.current) listScrollRef.current.scrollTop = listScrollTopRef.current;
    }, [isEditing]);
    const openEditor = () => {
        listScrollTopRef.current = listScrollRef.current?.scrollTop ?? 0;
        setIsEditing(true);
    };
    const [tempEnabled, setTempEnabled] = useState(true);
    const [tempConstant, setTempConstant] = useState(true);
    const [tempKeywords, setTempKeywords] = useState('');
    const [tempSecondaryKeywords, setTempSecondaryKeywords] = useState('');
    const [tempSelectiveLogic, setTempSelectiveLogic] = useState<WorldbookSelectiveLogic>(0);
    const [tempPosition, setTempPosition] = useState<WorldbookPosition>(1);
    const [tempDepth, setTempDepth] = useState(4);
    const [tempRole, setTempRole] = useState<WorldbookDepthRole>(0);
    const [tempOrder, setTempOrder] = useState(100);
    const [tempScanDepth, setTempScanDepth] = useState(4);
    const [tempUseProbability, setTempUseProbability] = useState(false);
    const [tempProbability, setTempProbability] = useState(100);
    const [tempCaseSensitive, setTempCaseSensitive] = useState(false);
    const [tempWholeWords, setTempWholeWords] = useState(false);
    const [tempScenes, setTempScenes] = useState<WorldbookScenes>(undefined);

    const catalog = useMemo(() => buildWorldbookCatalog(worldbooks), [worldbooks]);
    const categoryNames = useMemo(() => catalog.packages.map(pkg => pkg.category), [catalog.packages]);
    const outerGroupNames = catalog.groupNames;

    const [search, setSearch] = useState('');
    const [searchLimit, setSearchLimit] = useState(SEARCH_PAGE);
    const deferredSearch = useDeferredValue(search).trim();
    const searchResults = useMemo(() => {
        if (!deferredSearch) return null;
        return worldbooks.filter(book => matchesSearch(
            [book.title, book.category || WORLDBOOK_DEFAULT_CATEGORY, book.group, book.content].filter(Boolean).join(' '),
            deferredSearch,
        ));
    }, [worldbooks, deferredSearch]);
    function changeSearch(next: string) {
        setSearch(next);
        setSearchLimit(SEARCH_PAGE);
        listScrollTopRef.current = 0;
        if (listScrollRef.current) listScrollRef.current.scrollTop = 0;
    }

    // 编辑页「已有世界书」建议列表：随输入实时过滤。
    // 不能用原生 datalist —— 候选一多，移动端 WebView 会把候选渲染成撑爆屏幕、无法滚动的巨型下拉。
    const filteredCategorySuggestions = useMemo(() => {
        const query = tempCategory.trim().toLowerCase();
        if (!query) return categoryNames;
        return categoryNames.filter(cat => cat.toLowerCase().includes(query));
    }, [categoryNames, tempCategory]);

    const handleCreate = (content = '') => {
        setEditingBook(null);
        setTempTitle('');
        setTempContent(content);
        setTempCategory('');
        setTempEnabled(true);
        setTempConstant(true);
        setTempKeywords('');
        setTempSecondaryKeywords('');
        setTempSelectiveLogic(0);
        setTempPosition(1);
        setTempDepth(4);
        setTempRole(0);
        setTempOrder(100);
        setTempScanDepth(4);
        setTempUseProbability(false);
        setTempProbability(100);
        setTempCaseSensitive(false);
        setTempWholeWords(false);
        setTempScenes(undefined);
        setShowCategoryPicker(false);
        openEditor();
        trackEvent('打开世界书编辑页', { mode: 'create' });
    };

    const handleEdit = (book: Worldbook) => {
        abandonDocument();
        setEditingBook(book);
        setTempTitle(book.title);
        setTempContent(book.content);
        setTempCategory(book.category || '');
        setTempEnabled(!book.disable);
        setTempConstant(book.constant ?? !(book.key && book.key.length > 0));
        setTempKeywords((book.key || []).join(', '));
        setTempSecondaryKeywords((book.keysecondary || []).join(', '));
        setTempSelectiveLogic(book.selectiveLogic ?? 0);
        setTempPosition(book.position ?? 1);
        setTempDepth(book.depth ?? 4);
        setTempRole(book.role ?? 0);
        setTempOrder(book.order ?? 100);
        setTempScanDepth(book.scanDepth ?? 4);
        setTempUseProbability(book.useProbability === true);
        setTempProbability(book.probability ?? 100);
        setTempCaseSensitive(book.caseSensitive === true);
        setTempWholeWords(book.matchWholeWords === true);
        setTempScenes(book.scenes);
        setShowCategoryPicker(false);
        openEditor();
        trackEvent('打开世界书编辑页', { mode: 'edit' });
    };

    const handleSave = async () => {
        if (!tempTitle.trim()) {
            addToast('请输入标题', 'error');
            return;
        }

        const category = tempCategory.trim() || WORLDBOOK_DEFAULT_CATEGORY;
        const primaryKeywords = splitWorldbookKeywords(tempKeywords);
        const secondaryKeywords = splitWorldbookKeywords(tempSecondaryKeywords);
        if (!tempConstant && primaryKeywords.length === 0) {
            addToast('关键词触发模式至少需要一个主要关键词', 'error');
            return;
        }
        const entryConfig = {
            disable: !tempEnabled,
            constant: tempConstant,
            key: primaryKeywords,
            keysecondary: secondaryKeywords,
            selective: secondaryKeywords.length > 0,
            selectiveLogic: tempSelectiveLogic,
            position: tempPosition,
            depth: Math.max(0, Math.floor(tempDepth || 0)),
            role: tempRole,
            order: Number.isFinite(tempOrder) ? tempOrder : 100,
            scanDepth: Math.max(0, Math.floor(tempScanDepth || 0)),
            useProbability: tempUseProbability,
            probability: Math.max(0, Math.min(100, tempProbability || 0)),
            caseSensitive: tempCaseSensitive,
            matchWholeWords: tempWholeWords,
            scenes: tempScenes,
        };
        const targetMeta = resolveWorldbookCategoryMeta(worldbooks, category);

        if (editingBook) {
            const movedBook = (editingBook.category || WORLDBOOK_DEFAULT_CATEGORY) !== category;
            await updateWorldbook(editingBook.id, {
                title: tempTitle,
                content: tempContent,
                category,
                ...entryConfig,
                ...(movedBook ? { group: targetMeta.group, bookDisabled: targetMeta.bookDisabled ?? false } : {}),
            });
            addToast('已保存 (同步至相关角色)', 'success');
        } else {
            const newBook: Worldbook = {
                id: `wb-${Date.now()}`,
                title: tempTitle,
                content: tempContent,
                category,
                ...targetMeta,
                ...entryConfig,
                createdAt: Date.now(),
                updatedAt: Date.now(),
            };
            const draft = importingDocument.current;
            if (draft) draft.saving = true;
            setSavingEntry(true);
            try {
                await addWorldbook(newBook);
            } catch {
                if (draft) {
                    draft.saving = false;
                    trackEvent('世界书文档导入', { 格式: draft.format, 结果: '失败', 原因: '写入失败' });
                }
                addToast('词条保存失败，正文仍在编辑页，请重试', 'error');
                return;
            } finally {
                setSavingEntry(false);
            }
            if (draft) {
                trackEvent('世界书文档导入', { 格式: draft.format, 结果: '保存' });
                trackEvent('导入世界书文件');
                if (draft === importingDocument.current) importingDocument.current = null;
            }
            addToast('新词条已创建', 'success');
        }
        setIsEditing(false);
    };

    const handleImport = async (event: React.ChangeEvent<HTMLInputElement>) => {
        const file = event.target.files?.[0];
        if (!file) return;
        event.target.value = '';
        abandonDocument();
        const format = /\.docx$/i.test(file.name) ? 'DOCX' : /\.txt$/i.test(file.name) ? 'TXT' : null;
        if (format) {
            const attempt = { format, saving: false } as const;
            importingDocument.current = attempt;
            trackEvent('选择世界书文档', { 格式: format });
            try {
                const content = format === 'TXT'
                    ? (await decodeTextFile(file)).text
                    : await (await import('../utils/docxText')).extractDocxText(file);
                if (importingDocument.current !== attempt) return;
                if (!content.trim()) {
                    importingDocument.current = null;
                    trackEvent('世界书文档导入', { 格式: format, 结果: '失败', 原因: '无正文' });
                    addToast('该文件中没有可导入的文字', 'error');
                    return;
                }
                handleCreate(content);
            } catch {
                if (importingDocument.current !== attempt) return;
                importingDocument.current = null;
                trackEvent('世界书文档导入', { 格式: format, 结果: '失败', 原因: '读取失败' });
                addToast(`无法读取 ${format} 文件，请检查文件是否损坏或加密`, 'error');
            }
            return;
        }
        try {
            const source = await readShareFile(file, 'worldbook');
            const text = await source.text();
            const category = source.name.replace(/\.json$/i, '').trim() || '导入世界书';
            const targetMeta = resolveWorldbookCategoryMeta(worldbooks, category);
            const imported = parseStandardWorldbook(text, category).map(book => ({ ...book, ...targetMeta }));
            for (const book of imported) await addWorldbook(book);
            trackEvent('导入世界书文件');
            addToast(`已导入 ${imported.length} 条世界书词条`, 'success');
            setExpandedCategory(category);
        } catch (error: any) {
            addToast(error?.message || '世界书导入失败', 'error');
        }
    };

    const confirmImport = () => {
        setShowImportConfirm(false);
        importRef.current?.click();
    };

    const handleExportGroup = async (event: React.MouseEvent, category: string, books: Worldbook[]) => {
        event.stopPropagation();
        const json = serializeSullyWorldbook(books);
        // 导出前明文密钥体检 + 二次确认（世界书正常不含密钥 → 提示「安全，可分享」）。
        if (!(await confirmExportSafety(JSON.parse(json)))) return;
        const safeName = category.replace(/[<>:"/\\|?*\u0000-\u001F]/g, '_').trim() || 'worldbook';
        // 原生 / WebView 壳里 `<a download>` 常常点了没反应，强制先拉起分享面板，兜底才走下载。
        const result = await shareOrDownloadFile({
            card: { kind: 'worldbook', title: category },
            content: json,
            fileName: `${safeName}.json`,
            mimeType: 'application/json;charset=utf-8',
            shareTitle: `导出世界书「${category}」`,
        });
        if (result === 'cancelled') return;
        const verb = result === 'shared' ? '已调起分享' : '已导出';
        addToast(`${verb}「${category}」共 ${books.length} 条`, 'success');
        trackEvent('导出分组为标准世界书', { 格式: '糯米机 v1' });
    };

    const requestDelete = async (e: React.MouseEvent, book: Worldbook) => {
        e.stopPropagation();
        const ok = await requestConfirm({
            title: `删除词条「${book.title}」？`,
            message: '此操作无法撤销。',
            confirmText: '删除',
            variant: 'danger',
        });
        if (!ok) return;
        await deleteWorldbook(book.id);
    };

    const leaveSelectionMode = () => {
        setIsSelecting(false);
        setSelectedBookIds(new Set());
    };

    const toggleBookSelection = (id: string) => {
        setSelectedBookIds(current => {
            const next = new Set(current);
            if (next.has(id)) next.delete(id);
            else next.add(id);
            return next;
        });
    };

    // 搜索时「全选」只管搜到的条目，之前勾选的保持不变
    const selectableBooks = searchResults ?? worldbooks;
    const allSelected = selectableBooks.length > 0 && selectableBooks.every(book => selectedBookIds.has(book.id));
    const toggleSelectAll = () => {
        setSelectedBookIds(current => {
            const next = new Set(current);
            for (const book of selectableBooks) {
                if (allSelected) next.delete(book.id);
                else next.add(book.id);
            }
            return next;
        });
    };

    // 「删除整本」和多选删除共用：传了 packageName 就是删一整本，标题按整本写
    const requestBulkDelete = async (ids: string[], packageName?: string) => {
        if (ids.length === 0) return;
        if (deletingBooks) return;
        const hiddenCount = !packageName && searchResults ? ids.filter(id => !searchResults.some(book => book.id === id)).length : 0;
        const ok = await requestConfirm({
            title: packageName ? `删除世界书「${packageName}」？` : `删除选中的 ${ids.length} 条词条？`,
            message: packageName
                ? `整本 ${ids.length} 条词条将一并删除，并从已挂载的角色中移除，无法撤销。`
                : `${hiddenCount ? `其中 ${hiddenCount} 条不在当前搜索结果中。` : ''}会同时从已挂载的角色中移除，无法撤销。`,
            confirmText: '删除',
            variant: 'danger',
        });
        if (!ok) return;
        setDeletingBooks(true);
        try {
            await deleteWorldbooks(ids);
        } catch (error: any) {
            addToast(error?.message || '删除失败，未更改世界书', 'error');
            return;
        } finally { setDeletingBooks(false); }
        leaveSelectionMode();
        addToast(`已删除 ${ids.length} 条世界书词条`, 'success');
    };

    const saveGroup = async () => {
        if (!groupEditor || savingGroup) return;
        const name = groupEditor.name.trim();
        if (!name) { addToast('请填写世界书名称', 'error'); return; }
        if (name !== groupEditor.category && categoryNames.includes(name)) {
            addToast('已有同名世界书，请更换名称，以免意外合并', 'error'); return;
        }
        const pkg = catalog.packages.find(item => item.category === groupEditor.category);
        const books = pkg?.books || [];
        if (groupEditor.mode === 'keyword' && books.some(book => !book.key?.length)) {
            addToast('部分词条尚未设置主要关键词，请先补充；本次未作修改', 'error'); return;
        }
        const nextOuterGroup = normalizeWorldbookGroup(groupEditor.outerGroup);
        setSavingGroup(true);
        try {
            await updateWorldbooks(books.map(book => book.id), {
                category: name,
                group: nextOuterGroup,
                ...(groupEditor.mode === 'keep' ? {} : { constant: groupEditor.mode === 'constant' }),
                ...(groupEditor.scenesMode === 'keep' ? {} : { scenes: groupEditor.scenes }),
            });
            setExpandedCategory(name);
            setGroupEditor(null);
            addToast('整本世界书已保存，原有角色挂载保持不变', 'success');
        } catch (error: any) { addToast(error?.message || '保存失败', 'error'); }
        finally { setSavingGroup(false); }
    };

    const openCreateFolderModal = () => {
        setFolderEditor({
            mode: 'create',
            name: '',
            selectedCategories: new Set(),
        });
    };

    const openEditFolderModal = (groupName: string) => {
        const selected = new Set(
            catalog.packages.filter(pkg => pkg.group === groupName).map(pkg => pkg.category),
        );
        setFolderEditor({
            mode: 'edit',
            previousName: groupName,
            name: groupName,
            selectedCategories: selected,
        });
    };

    const toggleFolderCategory = (category: string) => {
        setFolderEditor(current => {
            if (!current) return null;
            const next = new Set(current.selectedCategories);
            if (next.has(category)) next.delete(category);
            else next.add(category);
            return { ...current, selectedCategories: next };
        });
    };

    const saveFolder = async () => {
        if (!folderEditor || savingFolder) return;
        const name = folderEditor.name.trim();
        if (!name) {
            addToast('请填写分组名称', 'error');
            return;
        }
        if ((folderEditor.mode === 'create' || name !== folderEditor.previousName) && outerGroupNames.includes(name)) {
            addToast('已有同名分组，请更换名称', 'error');
            return;
        }
        if (folderEditor.selectedCategories.size === 0) {
            addToast('请至少勾选一本世界书归入该分组', 'error');
            return;
        }
        const changes = computeWorldbookGroupMembershipChanges(
            catalog.packages,
            name,
            folderEditor.selectedCategories,
            folderEditor.previousName,
        );
        setSavingFolder(true);
        try {
            for (const change of changes) {
                await updateWorldbooks(change.ids, { group: change.group });
            }
            trackEvent('保存世界书分组', { 动作: folderEditor.mode === 'create' ? '新建' : '编辑' });
            setFolderEditor(null);
            addToast(`已保存分组「${name}」`, 'success');
        } catch (error: any) {
            addToast(error?.message || '分组保存失败', 'error');
        } finally {
            setSavingFolder(false);
        }
    };

    const handleDissolveGroup = async (event: React.MouseEvent, groupName: string, packageCount: number) => {
        event.stopPropagation();
        const ok = await requestConfirm({
            title: `解散分组「${groupName}」？`,
            message: `组内的 ${packageCount} 本世界书将退回「未分组」，世界书内容、开关状态和角色挂载都会保留。`,
            confirmText: '确认解散',
            variant: 'warning',
        });
        if (!ok) return;
        const changes = computeWorldbookGroupMembershipChanges(catalog.packages, '', [], groupName);
        setSavingFolder(true);
        try {
            for (const change of changes) {
                await updateWorldbooks(change.ids, { group: change.group });
            }
            if (folderEditor?.previousName === groupName) setFolderEditor(null);
            trackEvent('保存世界书分组', { 动作: '解散' });
            addToast(`已解散分组「${groupName}」`, 'success');
        } catch (error: any) {
            addToast(error?.message || '解散分组失败', 'error');
        } finally {
            setSavingFolder(false);
        }
    };

    const handleToggleOuterGroup = async (
        event: React.MouseEvent,
        packages: WorldbookPackage<Worldbook>[],
        currentlyAnyEnabled: boolean,
    ) => {
        event.stopPropagation();
        if (togglingBusy) return;
        const ids = packages.flatMap(pkg => pkg.books.map(book => book.id));
        if (ids.length === 0) return;
        const nextBookDisabled = currentlyAnyEnabled;
        setTogglingBusy(true);
        try {
            await updateWorldbooks(ids, { bookDisabled: nextBookDisabled });
            trackEvent('切换世界书启用状态', { 范围: '分组', 状态: nextBookDisabled ? '关' : '开' });
        } catch (error: any) {
            addToast(error?.message || '切换分组状态失败', 'error');
        } finally {
            setTogglingBusy(false);
        }
    };

    const handleTogglePackage = async (event: React.MouseEvent, pkg: WorldbookPackage<Worldbook>) => {
        event.stopPropagation();
        if (togglingBusy) return;
        const ids = pkg.books.map(book => book.id);
        if (ids.length === 0) return;
        const nextBookDisabled = !pkg.bookDisabled;
        setTogglingBusy(true);
        try {
            await updateWorldbooks(ids, { bookDisabled: nextBookDisabled });
            trackEvent('切换世界书启用状态', { 范围: '整本', 状态: nextBookDisabled ? '关' : '开' });
        } catch (error: any) {
            addToast(error?.message || '切换世界书状态失败', 'error');
        } finally {
            setTogglingBusy(false);
        }
    };

    const handleToggleEntry = async (event: React.MouseEvent, book: Worldbook) => {
        event.stopPropagation();
        if (togglingBusy) return;
        const nextDisable = !book.disable;
        setTogglingBusy(true);
        try {
            await updateWorldbook(book.id, { disable: nextDisable });
            trackEvent('切换世界书启用状态', { 范围: '单条', 状态: nextDisable ? '关' : '开' });
        } catch (error: any) {
            addToast(error?.message || '切换词条状态失败', 'error');
        } finally {
            setTogglingBusy(false);
        }
    };

    const toggleOuterGroupCollapse = (sectionKey: string) => {
        setCollapsedOuterGroups(prev => {
            const next = new Set(prev);
            if (next.has(sectionKey)) next.delete(sectionKey);
            else next.add(sectionKey);
            return next;
        });
    };

    const toggleCategory = (cat: string) => {
        setExpandedCategory(expandedCategory === cat ? null : cat);
    };

    const setCategoryPage = (cat: string, page: number) => {
        setCategoryPages(prev => ({ ...prev, [cat]: page }));
    };

    const togglePreview = (id: string) => {
        setPreviewBookId(previewBookId === id ? null : id);
    };

    const renderWorldbookPackage = (pkg: WorldbookPackage<Worldbook>) => {
        const { category, books, bookDisabled } = pkg;
        const totalPages = Math.max(1, Math.ceil(books.length / PAGE_SIZE));
        const currentPage = Math.min(categoryPages[category] || 1, totalPages);
        const pagedBooks = books.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE);
        const isExpanded = expandedCategory === category;

        return (
            <div key={category} className="wb-book">
                <div className="wb-book-head">
                    <button type="button" className="wb-book-title" aria-expanded={isExpanded} onClick={() => toggleCategory(category)}>
                        <BookOpen size={22} weight="duotone" aria-hidden="true" />
                        <span>
                            <b>{category}</b>
                            <small>{books.length} 条词条{bookDisabled && ' · 已停用'}</small>
                        </span>
                        <CaretRight size={15} className={isExpanded ? 'rotate-90' : ''} aria-hidden="true" />
                    </button>
                    <button
                        type="button"
                        onClick={(event) => handleExportGroup(event, category, books)}
                        className="wb-export"
                        title="导出该本世界书"
                    >
                        <DownloadSimple size={15} weight="bold" />
                    </button>
                    {!isSelecting && (
                        <Switch
                            size="sm"
                            checked={!bookDisabled}
                            disabled={togglingBusy}
                            aria-label={`启用世界书 ${category}`}
                            onChange={(_next, event) => void handleTogglePackage(event, pkg)}
                        />
                    )}
                </div>

                {!isSelecting && (
                    <div className="flex justify-end gap-3 px-2 pt-1">
                        <button
                            type="button"
                            className="wb-book-command"
                            onClick={() => setGroupEditor({
                                category,
                                name: category,
                                outerGroup: pkg.group || '',
                                mode: 'keep',
                                scenesMode: 'keep',
                                scenes: undefined,
                            })}
                        >
                            编辑整本
                        </button>
                        <button
                            type="button"
                            className="wb-book-command"
                            onClick={() => void requestBulkDelete(books.map(book => book.id), category)}
                        >
                            删除整本
                        </button>
                    </div>
                )}

                {/* Entries inside this Worldbook */}
                <div hidden={!isExpanded} className="space-y-2.5 mt-2.5">
                    {pagedBooks.map(book => (
                        <div key={book.id} className={`backdrop-blur-md rounded-2xl border shadow-sm transition-all group relative overflow-hidden ${book.disable || bookDisabled ? 'bg-slate-50/70 border-slate-200/60' : 'bg-white/85 border-slate-100 hover:shadow-md'}`}>
                            <div
                                onClick={() => isSelecting ? toggleBookSelection(book.id) : togglePreview(book.id)}
                                className="p-3.5 cursor-pointer flex justify-between items-start gap-2"
                            >
                                {isSelecting && (
                                    <span className={`w-5 h-5 mt-0.5 mr-1 shrink-0 rounded-md border flex items-center justify-center transition-colors ${selectedBookIds.has(book.id) ? 'bg-primary-fill border-primary-fill text-on-primary' : 'bg-white border-slate-300 text-transparent'}`}>
                                        <Check size={13} weight="bold" />
                                    </span>
                                )}
                                <div className="flex-1 min-w-0">
                                    <div className="flex items-center gap-2 mb-1">
                                        <div className={`w-1.5 h-1.5 rounded-full ${previewBookId === book.id ? 'bg-primary/70' : 'bg-slate-300'}`} />
                                        <h4 className={`text-sm font-bold truncate transition-colors ${book.disable || bookDisabled ? 'text-slate-400' : previewBookId === book.id ? 'text-primary-text' : 'text-slate-700'}`}>{book.title}</h4>
                                    </div>
                                    <div className="text-[11px] text-slate-500 pl-3.5">
                                        更新于 {new Date(book.updatedAt).toLocaleDateString()}
                                    </div>
                                    <div className="flex flex-wrap gap-1.5 mt-2 pl-3.5">
                                        <span className={`text-xs px-2 py-0.5 rounded-full font-bold ${book.disable ? 'bg-slate-200 text-slate-600' : bookDisabled ? 'bg-amber-50 text-amber-700' : 'bg-primary/10 text-primary-text'}`}>
                                            {book.disable ? '词条停用' : bookDisabled ? '整本已停用' : (book.constant ?? !(book.key && book.key.length > 0)) ? '常驻' : '关键词'}
                                        </span>
                                        <span className="text-xs px-2 py-0.5 rounded-full bg-slate-100/80 text-slate-600">
                                            {WORLDBOOK_POSITION_LABELS[book.position ?? 1]}
                                        </span>
                                        {(() => {
                                            const sceneKind = summarizeWorldbookScenes(book.scenes).kind;
                                            if (sceneKind === 'all') return null;
                                            return sceneKind === 'none'
                                                ? <span className="text-xs px-2 py-0.5 rounded-full font-bold bg-amber-50 text-amber-700">未启用场景</span>
                                                : <span className="text-xs px-2 py-0.5 rounded-full bg-slate-100/80 text-slate-600">限定场景</span>;
                                        })()}
                                    </div>
                                </div>

                                {!isSelecting && (
                                    <div className="flex items-center gap-3 shrink-0">
                                        <button
                                            type="button"
                                            onClick={(e) => { e.stopPropagation(); handleEdit(book); }}
                                            className="relative before:absolute before:-inset-1.5 before:content-[''] p-1.5 rounded-full hover:bg-slate-100 text-slate-400 hover:text-primary transition-colors"
                                            title="编辑"
                                        >
                                            <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor" className="w-4 h-4"><path strokeLinecap="round" strokeLinejoin="round" d="m16.862 4.487 1.687-1.688a1.875 1.875 0 1 1 2.652 2.652L10.582 16.07a4.5 4.5 0 0 1-1.897 1.13L6 18l.8-2.685a4.5 4.5 0 0 1 1.13-1.897l8.932-8.931Zm0 0L19.5 7.125M18 14v4.75A2.25 2.25 0 0 1 15.75 21H5.25A2.25 2.25 0 0 1 3 18.75V8.25A2.25 2.25 0 0 1 5.25 6H10" /></svg>
                                        </button>
                                        <button
                                            type="button"
                                            onClick={(e) => requestDelete(e, book)}
                                            className="relative before:absolute before:-inset-1.5 before:content-[''] p-1.5 rounded-full hover:bg-red-50 text-slate-400 hover:text-red-500 transition-colors"
                                            title="删除"
                                        >
                                            <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor" className="w-4 h-4"><path strokeLinecap="round" strokeLinejoin="round" d="m14.74 9-.346 9m-4.788 0L9.26 9m9.968-3.21c.342.052.682.107 1.022.166m-1.022-.165L18.16 19.673a2.25 2.25 0 0 1-2.244 2.077H8.084a2.25 2.25 0 0 1-2.244-2.077L4.772 5.79m14.456 0a48.108 48.108 0 0 0-3.478-.397m-12 .562c.34-.059.68-.114 1.022-.165m0 0a48.11 48.11 0 0 1 3.478-.397m7.5 0v-.916c0-1.18-.91-2.164-2.09-2.201a51.964 51.964 0 0 0-3.32 0c-1.18.037-2.09 1.022-2.09 2.201v.916m7.5 0a48.667 48.667 0 0 0-7.5 0" /></svg>
                                        </button>
                                        <Switch
                                            size="sm"
                                            checked={!book.disable}
                                            disabled={togglingBusy}
                                            aria-label={`启用词条 ${book.title}`}
                                            onChange={(_next, e) => void handleToggleEntry(e, book)}
                                        />
                                    </div>
                                )}
                            </div>

                            {previewBookId === book.id && (
                                <div className="px-4 pb-4 pt-0 animate-fade-in">
                                    <div className="h-px w-full bg-gradient-to-r from-transparent via-slate-200 to-transparent mb-3" />
                                    <p className="text-xs text-slate-600 leading-relaxed whitespace-pre-wrap font-light select-text">
                                        {book.content || <span className="italic text-slate-500">暂无内容...</span>}
                                    </p>
                                </div>
                            )}
                        </div>
                    ))}

                    {totalPages > 1 && (
                        <div className="flex items-center justify-center gap-2 pt-1 pb-1 select-none">
                            <button
                                type="button"
                                onClick={() => setCategoryPage(category, currentPage - 1)}
                                disabled={currentPage <= 1}
                                className="px-3 py-1.5 rounded-full text-xs font-bold bg-white/80 border border-slate-200/70 text-slate-500 shadow-sm active:scale-95 transition-transform disabled:opacity-40 disabled:active:scale-100"
                            >
                                上一页
                            </button>
                            <span className="text-[11px] font-mono text-slate-500 min-w-[3rem] text-center">{currentPage} / {totalPages}</span>
                            <button
                                type="button"
                                onClick={() => setCategoryPage(category, currentPage + 1)}
                                disabled={currentPage >= totalPages}
                                className="px-3 py-1.5 rounded-full text-xs font-bold bg-white/80 border border-slate-200/70 text-slate-500 shadow-sm active:scale-95 transition-transform disabled:opacity-40 disabled:active:scale-100"
                            >
                                下一页
                            </button>
                        </div>
                    )}
                </div>
            </div>
        );
    };

    const renderSearchResult = (book: Worldbook) => {
        const category = book.category || WORLDBOOK_DEFAULT_CATEGORY;
        const selected = selectedBookIds.has(book.id);
        return (
            <button
                key={book.id}
                type="button"
                aria-pressed={isSelecting ? selected : undefined}
                onClick={() => isSelecting ? toggleBookSelection(book.id) : handleEdit(book)}
                className="flex w-full items-start gap-2 rounded-2xl border border-slate-100 bg-white p-3.5 text-left shadow-sm"
            >
                {isSelecting && (
                    <span className={`w-5 h-5 mt-0.5 mr-1 shrink-0 rounded-md border flex items-center justify-center transition-colors ${selected ? 'bg-primary-fill border-primary-fill text-on-primary' : 'bg-white border-slate-300 text-transparent'}`}>
                        <Check size={13} weight="bold" />
                    </span>
                )}
                <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-bold text-slate-700"><SearchHighlight text={book.title} query={deferredSearch} /></span>
                    <span className="mt-0.5 block truncate text-xs text-slate-500">
                        <SearchHighlight text={[normalizeWorldbookGroup(book.group), category].filter(Boolean).join(' · ')} query={deferredSearch} />
                        {(book.disable || book.bookDisabled) && ' · 已停用'}
                    </span>
                    {findHitLine([book.content], deferredSearch) === 0 && (
                        <span className="mt-1.5 line-clamp-2 text-xs leading-5 text-slate-600"><SearchHighlight snippet text={book.content} query={deferredSearch} /></span>
                    )}
                </span>
            </button>
        );
    };

    // EDIT MODAL (Full Screen Overlay Style)
    if (isEditing) {
        return (
            <div className="h-full w-full bg-[#f5f6fa] flex flex-col font-sans animate-fade-in">
                <div className="sully-side-bleed short-kb:hidden bg-white/90 backdrop-blur-xl border-b border-slate-200/70 shrink-0 z-20" style={{ paddingTop: 'var(--chrome-top)' }}>
                    <div className="h-16 max-w-2xl mx-auto w-full flex items-center justify-between px-5">
                        <button disabled={savingEntry} onClick={() => { abandonDocument(); setIsEditing(false); }} className="px-3 py-2 -ml-3 rounded-xl text-slate-500 font-semibold text-sm hover:bg-slate-100 active:scale-95 transition-all">取消</button>
                        <div className="text-center">
                            <div className="text-[10px] font-bold tracking-[0.16em] text-primary/70 uppercase">Worldbook</div>
                            <div className="text-sm font-bold text-slate-800 mt-0.5">{editingBook ? '编辑词条' : '新建词条'}</div>
                        </div>
                        <button disabled={savingEntry} onClick={handleSave} className="px-4 py-2 -mr-1 bg-primary-fill text-on-primary rounded-xl text-xs font-bold active:scale-95 transition-all hover:bg-primary-fill-focus">{savingEntry ? '保存中…' : '保存'}</button>
                    </div>
                </div>

                <div className="flex-1 overflow-y-auto">
                    <div className="w-full max-w-2xl mx-auto px-5 py-5 pb-10 space-y-4">
                        <div className="bg-white rounded-[1.5rem] border border-slate-200/70 p-5 shadow-sm shadow-slate-200/40 space-y-4">
                            <div>
                                <div className="text-[11px] font-bold tracking-[0.14em] text-primary-text uppercase">基础信息</div>
                                <p className="text-xs text-slate-500 mt-1">用于识别、整理和挂载此世界书词条。</p>
                            </div>
                            <div>
                                <label className="text-xs font-bold text-slate-500 mb-2 block">标题</label>
                                <input
                                    value={tempTitle}
                                    onChange={e => setTempTitle(e.target.value)}
                                    placeholder="例如: 魔法体系、公司背景..."
                                    className="w-full text-base font-bold text-slate-800 bg-slate-50/80 border border-slate-200 rounded-xl px-4 py-3 outline-none focus:bg-white focus:border-primary/60 focus:ring-4 focus:ring-primary/10 transition-all"
                                />
                            </div>
                            <div>
                                <label className="text-xs font-bold text-slate-500 mb-2 block">所属世界书</label>
                                <input
                                    value={tempCategory}
                                    onChange={e => setTempCategory(e.target.value)}
                                    placeholder="例如: 赛博世界观、人物设定..."
                                    className="w-full text-sm text-slate-700 bg-slate-50/80 border border-slate-200 rounded-xl px-4 py-3 outline-none focus:bg-white focus:border-primary/60 focus:ring-4 focus:ring-primary/10 transition-all"
                                />
                                {categoryNames.length > 0 && (
                                    <div className="mt-2">
                                        <button
                                            type="button"
                                            onClick={() => setShowCategoryPicker(v => !v)}
                                            className="flex items-center gap-1.5 text-xs font-bold text-primary-text px-1 py-1 active:scale-95 transition-transform"
                                        >
                                            <span className={`transition-transform duration-200 inline-block ${showCategoryPicker ? 'rotate-90' : ''}`}>
                                                <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20" fill="currentColor" className="w-3 h-3"><path fillRule="evenodd" d="M7.21 14.77a.75.75 0 01.02-1.06L11.168 10 7.23 6.29a.75.75 0 111.04-1.08l4.5 4.25a.75.75 0 010 1.08l-4.5 4.25a.75.75 0 01-1.06-.02z" clipRule="evenodd" /></svg>
                                            </span>
                                            选择已有世界书 ({categoryNames.length})
                                        </button>
                                        {showCategoryPicker && (
                                            <div className="mt-1.5 max-h-36 overflow-y-auto rounded-xl border border-slate-200 bg-slate-50/60 p-2 flex flex-wrap gap-1.5 overscroll-contain">
                                                {filteredCategorySuggestions.length === 0 ? (
                                                    <span className="text-xs text-slate-500 px-1 py-0.5">未找到匹配「{tempCategory.trim()}」的世界书，保存后将新建。</span>
                                                ) : (
                                                    filteredCategorySuggestions.map(cat => (
                                                        <button
                                                            key={cat}
                                                            type="button"
                                                            onClick={() => { setTempCategory(cat); setShowCategoryPicker(false); }}
                                                            className={`max-w-full truncate text-xs px-2.5 py-1 rounded-full border transition-colors active:scale-95 ${tempCategory.trim() === cat ? 'bg-primary-fill text-on-primary border-primary-fill' : 'bg-white text-slate-600 border-slate-200 hover:border-primary/50'}`}
                                                        >
                                                            {cat}
                                                        </button>
                                                    ))
                                                )}
                                            </div>
                                        )}
                                    </div>
                                )}
                                <p className="text-xs text-slate-500 mt-1.5 px-1">书名相同的词条会归入同一本世界书；输入文字可过滤上方候选。</p>
                            </div>
                        </div>

                        <div className="bg-white rounded-[1.5rem] border border-slate-200/70 p-5 shadow-sm shadow-slate-200/40 space-y-5">
                            <div className="flex items-center justify-between gap-4">
                                <div>
                                    <div className="text-xs font-bold text-slate-700">启用词条</div>
                                    <p className="text-xs text-slate-500 mt-1">关闭后保留内容，但不会注入提示词。</p>
                                </div>
                                <Switch checked={tempEnabled} onChange={setTempEnabled} aria-label="启用词条" />
                            </div>

                            <div className="border-t border-slate-100 pt-4">
                                <WorldbookSceneEditor value={tempScenes} onChange={setTempScenes} />
                            </div>

                            <div className="border-t border-slate-100 pt-4">
                                <label className="text-[11px] font-bold text-slate-500 uppercase mb-2 block tracking-[0.12em]">触发方式</label>
                                <div className="flex items-center justify-between gap-4 py-2">
                                    <div>
                                        <div className="text-sm font-semibold text-slate-700">启用关键词触发</div>
                                        <p className="mt-1 text-xs text-slate-500">关闭后改为常驻，已填关键词会保留。</p>
                                    </div>
                                    <Switch checked={!tempConstant} onChange={next => setTempConstant(!next)} aria-label="启用关键词触发" />
                                </div>
                                <p className={`text-xs leading-relaxed mt-1 ${tempConstant ? 'text-slate-500' : 'text-primary-text'}`}>
                                    {tempConstant
                                        ? '已关闭：不检查关键词，此词条始终生效。'
                                        : '已开启：仅在主要关键词命中时生效；未填写关键词将无法保存。'}
                                </p>
                            </div>

                            {!tempConstant && (
                                <div className="space-y-4 animate-fade-in">
                                    <div>
                                        <label className="text-xs font-bold text-slate-500 mb-2 block">主要关键词</label>
                                        <input
                                            value={tempKeywords}
                                            onChange={e => setTempKeywords(e.target.value)}
                                            placeholder="多个关键词用逗号或换行分隔"
                                            className="w-full text-sm text-slate-700 bg-slate-50/80 border border-slate-200 rounded-xl px-4 py-3 outline-none focus:bg-white focus:border-primary/60 focus:ring-4 focus:ring-primary/10 transition-all"
                                        />
                                    </div>
                                    <div>
                                        <label className="text-xs font-bold text-slate-500 mb-2 block">辅助关键词（可选）</label>
                                        <input
                                            value={tempSecondaryKeywords}
                                            onChange={e => setTempSecondaryKeywords(e.target.value)}
                                            placeholder="用于进一步限制触发条件"
                                            className="w-full text-sm text-slate-700 bg-slate-50/80 border border-slate-200 rounded-xl px-4 py-3 outline-none focus:bg-white focus:border-primary/60 focus:ring-4 focus:ring-primary/10 transition-all"
                                        />
                                    </div>
                                    {splitWorldbookKeywords(tempSecondaryKeywords).length > 0 && (
                                        <div>
                                            <label className="text-xs font-bold text-slate-500 mb-2 block">辅助关键词条件</label>
                                            <select
                                                value={tempSelectiveLogic}
                                                onChange={e => setTempSelectiveLogic(Number(e.target.value) as WorldbookSelectiveLogic)}
                                                className="w-full text-sm text-slate-700 bg-slate-50/80 border border-slate-200 rounded-xl px-4 py-3 outline-none focus:bg-white focus:border-primary/60 focus:ring-4 focus:ring-primary/10 transition-all"
                                            >
                                                <option value={0}>至少匹配一个</option>
                                                <option value={3}>全部匹配</option>
                                                <option value={2}>全部不能匹配</option>
                                                <option value={1}>不能全部匹配</option>
                                            </select>
                                        </div>
                                    )}
                                    <div className="grid grid-cols-2 gap-3">
                                        <div className="flex items-center justify-between gap-2 text-xs text-slate-600">
                                            区分大小写
                                            <Switch size="sm" checked={tempCaseSensitive} onChange={setTempCaseSensitive} aria-label="区分大小写" />
                                        </div>
                                        <div className="flex items-center justify-between gap-2 text-xs text-slate-600">
                                            完整词匹配
                                            <Switch size="sm" checked={tempWholeWords} onChange={setTempWholeWords} aria-label="完整词匹配" />
                                        </div>
                                    </div>
                                    <div>
                                        <label className="text-xs font-bold text-slate-500 mb-2 block">扫描最近消息数</label>
                                        <input
                                            type="number"
                                            min={0}
                                            value={tempScanDepth}
                                            onChange={e => setTempScanDepth(Number(e.target.value))}
                                            className="w-full text-sm text-slate-700 bg-slate-50/80 border border-slate-200 rounded-xl px-4 py-3 outline-none focus:bg-white focus:border-primary/60 focus:ring-4 focus:ring-primary/10 transition-all"
                                        />
                                    </div>
                                </div>
                            )}
                        </div>

                        <div className="bg-white rounded-[1.5rem] border border-slate-200/70 p-5 shadow-sm shadow-slate-200/40 space-y-4">
                            <div>
                                <div className="text-[11px] font-bold tracking-[0.14em] text-primary-text uppercase">注入设置</div>
                                <p className="text-xs text-slate-500 mt-1">控制词条在提示词中的位置和优先级。</p>
                            </div>
                            <div>
                                <label className="text-xs font-bold text-slate-500 mb-2 block">注入位置</label>
                                <select
                                    value={tempPosition}
                                    onChange={e => {
                                        const nextPosition = Number(e.target.value) as WorldbookPosition;
                                        setTempPosition(nextPosition);
                                        trackEvent('切换世界书注入位置', { position: nextPosition });
                                    }}
                                    className="w-full text-sm text-slate-700 bg-slate-50/80 border border-slate-200 rounded-xl px-4 py-3 outline-none focus:bg-white focus:border-primary/60 focus:ring-4 focus:ring-primary/10 transition-all"
                                >
                                    {(Object.entries(WORLDBOOK_POSITION_LABELS) as [string, string][]).map(([value, label]) => (
                                        <option key={value} value={value}>
                                            {label}{value === '1' ? '（默认 · 旧版位置）' : ''}
                                        </option>
                                    ))}
                                </select>
                                <p className="text-xs leading-relaxed text-slate-500 mt-2 px-1">
                                    {WORLDBOOK_POSITION_DESCRIPTIONS[tempPosition]}
                                </p>
                            </div>

                            {tempPosition === 4 && (
                                <div className="grid grid-cols-2 gap-3 animate-fade-in">
                                    <div>
                                        <label className="text-xs font-bold text-slate-500 mb-2 block">消息深度</label>
                                        <input
                                            type="number"
                                            min={0}
                                            value={tempDepth}
                                            onChange={e => setTempDepth(Number(e.target.value))}
                                            className="w-full text-sm text-slate-700 bg-slate-50/80 border border-slate-200 rounded-xl px-4 py-3 outline-none focus:bg-white focus:border-primary/60 focus:ring-4 focus:ring-primary/10 transition-all"
                                        />
                                        <p className="text-xs text-slate-500 mt-1 px-1">0 最靠近最新消息，数字越大越往前。</p>
                                    </div>
                                    <div>
                                        <label className="text-xs font-bold text-slate-500 mb-2 block">消息角色</label>
                                        <select
                                            value={tempRole}
                                            onChange={e => setTempRole(Number(e.target.value) as WorldbookDepthRole)}
                                            className="w-full text-sm text-slate-700 bg-slate-50/80 border border-slate-200 rounded-xl px-4 py-3 outline-none focus:bg-white focus:border-primary/60 focus:ring-4 focus:ring-primary/10 transition-all"
                                        >
                                            {(Object.entries(WORLDBOOK_ROLE_LABELS) as [string, string][]).map(([value, label]) => (
                                                <option key={value} value={value}>{label}</option>
                                            ))}
                                        </select>
                                    </div>
                                </div>
                            )}

                            <div className="grid grid-cols-2 gap-3">
                                <div>
                                    <label className="text-xs font-bold text-slate-500 mb-2 block">插入顺序</label>
                                    <input
                                        type="number"
                                        value={tempOrder}
                                        onChange={e => setTempOrder(Number(e.target.value))}
                                        className="w-full text-sm text-slate-700 bg-slate-50/80 border border-slate-200 rounded-xl px-4 py-3 outline-none focus:bg-white focus:border-primary/60 focus:ring-4 focus:ring-primary/10 transition-all"
                                    />
                                </div>
                                <div>
                                    <div className="flex items-center justify-between gap-2 text-xs font-bold text-slate-500 mb-2">
                                        启用随机概率
                                        <Switch size="sm" checked={tempUseProbability} onChange={setTempUseProbability} aria-label="启用随机概率" />
                                    </div>
                                    <input
                                        type="number"
                                        min={0}
                                        max={100}
                                        disabled={!tempUseProbability}
                                        value={tempProbability}
                                        onChange={e => setTempProbability(Number(e.target.value))}
                                        className="w-full text-sm text-slate-700 bg-slate-50/80 border border-slate-200 rounded-xl px-4 py-3 outline-none focus:bg-white focus:border-primary/60 focus:ring-4 focus:ring-primary/10 transition-all disabled:opacity-40"
                                    />
                                </div>
                            </div>
                            <div className="rounded-xl border border-primary/20 bg-primary/10 px-4 py-3 text-xs leading-relaxed text-primary-text">
                                <span className="font-bold">关闭「启用随机概率」不代表词条未激活。</span>
                                关闭时跳过随机判定：词条与所属世界书已启用且满足常驻／关键词条件时，按 100% 通过；开启后，条件满足时再按上方百分比随机判定。
                            </div>
                        </div>

                        <div className="bg-white rounded-[1.5rem] border border-slate-200/70 p-5 shadow-sm shadow-slate-200/40">
                            <div className="text-[11px] font-bold tracking-[0.14em] text-primary-text uppercase">设定内容</div>
                            <p className="text-xs text-slate-500 mt-1 mb-3">支持 Markdown；仅填写实际需要注入模型的内容。</p>
                            <textarea
                                value={tempContent}
                                onChange={e => setTempContent(e.target.value)}
                                placeholder="在此输入详细的设定内容，支持 Markdown 格式..."
                                className="w-full h-80 short:h-56 bg-slate-50/80 border border-slate-200 rounded-2xl p-4 text-sm text-slate-700 leading-relaxed resize-none outline-none focus:bg-white focus:border-primary/60 focus:ring-4 focus:ring-primary/10 transition-all font-mono"
                            />
                        </div>
                    </div>
                </div>
            </div>
        );
    }

    // Library actions are shared by the first-use page and the populated toolbar.
    const hasBooks = catalog.packages.length > 0;
    const libraryActions = (
        <div className="wb-actions">
            <button type="button" className="wb-action wb-primary" title="新建词条" onClick={() => { abandonDocument(); handleCreate(); }}>
                <Plus size={18} weight="bold" /> 新建词条
            </button>
            <button type="button" className="wb-action wb-secondary" title="导入世界书或文档正文"
                onClick={() => { setShowImportConfirm(true); trackEvent('打开导入世界书弹窗'); }}>
                <UploadSimple size={18} /> 导入世界书
            </button>
        </div>
    );
    const selectButton = (
        <button
            type="button"
            onClick={() => {
                if (isSelecting) { leaveSelectionMode(); return; }
                setSelectedBookIds(new Set());
                setIsSelecting(true);
                trackEvent('进入批量管理模式');
            }}
            className="wb-tool"
            aria-pressed={isSelecting}
            title={isSelecting ? '退出批量管理' : '批量管理世界书'}
        >
            {isSelecting ? <X size={15} weight="bold" /> : <ListChecks size={17} />}
            {isSelecting ? '取消' : '管理'}
        </button>
    );
    return (
        <div className="wb-library h-full w-full relative overflow-hidden font-sans flex flex-col">
            {confirmDialog}
            <input ref={importRef} type="file" accept=".json,.png,.txt,.docx,application/json,image/png,text/plain,application/vnd.openxmlformats-officedocument.wordprocessingml.document" className="hidden" onChange={handleImport} />
            <header className="wb-nav sully-side-bleed" style={{ paddingTop: 'var(--chrome-top)' }}>
                <div className="wb-width wb-nav-inner">
                    <BackButton onClick={closeApp} className="wb-back" />
                    <h1>世界书</h1>
                </div>
            </header>

            {isSelecting && (
                <div className="relative z-10 shrink-0 bg-white/90 backdrop-blur-xl border-b border-primary/20 px-5 py-2.5 flex items-center gap-3 shadow-sm">
                    <button
                        type="button"
                        onClick={toggleSelectAll}
                        className="relative before:absolute before:-inset-y-2.5 before:-inset-x-2 before:content-[''] flex items-center gap-2 text-xs font-bold text-primary-text active:scale-95 transition-transform"
                    >
                        <span className={`w-5 h-5 rounded-md border flex items-center justify-center ${allSelected ? 'bg-primary-fill border-primary-fill text-on-primary' : 'bg-white border-slate-300 text-transparent'}`}>
                            <Check size={13} weight="bold" />
                        </span>
                        {allSelected ? '取消全选' : '全选'}
                    </button>
                    <span className="text-[11px] text-slate-500">已选 {selectedBookIds.size} / {worldbooks.length}</span>
                    <button
                        type="button"
                        onClick={() => void requestBulkDelete([...selectedBookIds])}
                        disabled={selectedBookIds.size === 0}
                        className="relative before:absolute before:-inset-y-1.5 before:-inset-x-1 before:content-[''] ml-auto px-3 py-1.5 rounded-full bg-red-600 text-white text-xs font-bold flex items-center gap-1.5 shadow-sm shadow-red-200 active:scale-95 transition-all disabled:opacity-40 disabled:shadow-none"
                    >
                        <Trash size={14} weight="bold" /> 删除
                    </button>
                </div>
            )}

            {(worldbooks.length > 10 || search) && (
                <div className="wb-search wb-width">
                    <SearchField value={search} onChange={changeSearch} aria-label="搜索世界书" placeholder="搜索世界书" />
                </div>
            )}

            <div ref={listScrollRef} className="min-h-0 flex-1 overflow-y-auto">
              {searchResults ? (
                <div className="wb-width wb-content">
                    <div className="wb-list-heading">
                        <p className="wb-count wb-result-count" role="status">{searchResults.length ? `共 ${searchResults.length} 条词条` : ''}</p>
                        {selectButton}
                    </div>
                    {searchResults.length === 0 && <p className="py-10 text-center text-sm text-slate-500">未找到匹配的词条</p>}
                    <div className="space-y-2.5">
                        {searchResults.slice(0, searchLimit).map(renderSearchResult)}
                    </div>
                    {searchResults.length > searchLimit && (
                        <button type="button" className="wb-action wb-secondary mt-4 w-full" onClick={() => setSearchLimit(limit => limit + SEARCH_PAGE)}>加载更多</button>
                    )}
                </div>
              ) : (
              <div className="wb-width wb-content">
                {hasBooks ? (
                    <div className="wb-intro">
                        <h2 className="wb-title">我的书库</h2>
                        <p className="wb-count">{catalog.packages.length} 本世界书 · {worldbooks.length} 条词条</p>
                        {libraryActions}
                    </div>
                ) : (
                    <section className="wb-empty">
                        <Books size={72} weight="duotone" aria-hidden="true" />
                        <h2 className="wb-title">暂无世界书</h2>
                        <p>将地点、人物关系或世界规则写成词条，挂载到角色后，TA 即可在对话中使用这些设定。</p>
                        {libraryActions}
                    </section>
                )}
                <details className="wb-help">
                    <summary><Info size={18} aria-hidden="true" />使用说明<CaretRight size={16} aria-hidden="true" /></summary>
                    <div>
                        <p><strong>挂载到角色</strong>在「神经链接」的角色编辑页打开「扩展设定」，挂载整本书或单条词条。世界书按条件提供补充设定，与角色记忆独立。</p>
                        <p><strong>按组管理</strong>添加世界书后，可使用「分组」归类，统一启停整组，也可单独开关某一本。</p>
                        <p><strong>随机概率</strong>关闭「启用随机概率」时，满足其他条件的词条会按 100% 通过。</p>
                    </div>
                </details>
                {hasBooks && (
                    <div className="wb-list-heading">
                        <h3>书目</h3>
                        <div className="wb-tools">
                            {!isSelecting && (
                                <button
                                    type="button"
                                    onClick={openCreateFolderModal}
                                    className="wb-tool"
                                    title="新建分组归类多本世界书"
                                >
                                    <FolderSimplePlus size={17} /> 分组
                                </button>
                            )}
                            {selectButton}
                        </div>
                    </div>
                )}
                {hasBooks && !catalog.hasNamedGroups && (
                    <div className="space-y-3">
                        {catalog.packages.map(pkg => renderWorldbookPackage(pkg))}
                    </div>
                )}

                {hasBooks && catalog.hasNamedGroups && (
                    <div className="space-y-4">
                        {catalog.groups.map(section => {
                            const isGroupCollapsed = collapsedOuterGroups.has(section.key);
                            return (
                                <section
                                    key={section.key}
                                    data-worldbook-outer-group={section.name}
                                    className="wb-group"
                                >
                                    <div className="wb-group-head">
                                        <button type="button" className="wb-group-title" aria-expanded={!isGroupCollapsed} onClick={() => toggleOuterGroupCollapse(section.key)}>
                                            <CaretRight size={16} className={isGroupCollapsed ? '' : 'rotate-90'} aria-hidden="true" />
                                            <span>{section.name}</span>
                                            <small>{section.enabledPackageCount}/{section.packages.length} 本启用</small>
                                        </button>
                                        {!isSelecting && !section.isUngrouped && (
                                            <div className="wb-group-tools">
                                                <button
                                                    type="button"
                                                    onClick={() => openEditFolderModal(section.name)}
                                                    className="wb-book-command"
                                                >
                                                    编辑分组
                                                </button>
                                                <button
                                                    type="button"
                                                    data-dissolve-group={section.name}
                                                    onClick={(e) => void handleDissolveGroup(e, section.name, section.packages.length)}
                                                    className="wb-book-command"
                                                >
                                                    解散
                                                </button>
                                                <Switch
                                                    checked={section.anyEnabled}
                                                    disabled={togglingBusy}
                                                    aria-label={`启用分组 ${section.name}`}
                                                    onChange={(_next, e) => void handleToggleOuterGroup(e, section.packages, section.anyEnabled)}
                                                />
                                            </div>
                                        )}
                                    </div>

                                    {!isGroupCollapsed && (
                                        <div className="space-y-3 pt-0.5">
                                            {section.packages.map(pkg => renderWorldbookPackage(pkg))}
                                        </div>
                                    )}
                                </section>
                            );
                        })}
                    </div>
                )}
              </div>
              )}
            </div>

            {/* Import Notice Modal */}
            <Modal
                isOpen={showImportConfirm}
                title="导入世界书"
                onClose={() => setShowImportConfirm(false)}
                footer={
                    <button
                        type="button"
                        onClick={confirmImport}
                        className={MODAL_PRIMARY_BUTTON_CLASS}
                    >
                        选择文件
                    </button>
                }
            >
                <div className="py-3 text-sm text-slate-600 flex flex-col items-center gap-4">
                    <div className="w-14 h-14 bg-amber-50 rounded-full flex items-center justify-center text-amber-500 ring-8 ring-amber-50/50">
                        <WarningCircle size={28} weight="fill" />
                    </div>
                    <p className="text-center leading-6">
                        请注意，如果导入的不是你的作品，请确认该世界书的作者允许将其用于免费小手机。
                    </p>
                    <p className="text-xs leading-5">糯米机或酒馆的世界书 JSON、糯米机世界书分享图会按原文件导入词条。</p>
                    <p className="text-xs leading-5">TXT、DOCX 每个文件读入一条正文。请在编辑页填写标题，设置所属世界书和触发规则后保存。</p>
                </div>
            </Modal>

            {/* 新建 / 编辑外层分组 Modal */}
            <Modal
                isOpen={!!folderEditor}
                title={folderEditor?.mode === 'edit' ? '编辑世界书分组' : '新建世界书分组'}
                onClose={() => { if (!savingFolder) setFolderEditor(null); }}
                footer={
                    <button
                        type="button"
                        disabled={savingFolder}
                        onClick={() => void saveFolder()}
                        className={MODAL_PRIMARY_BUTTON_CLASS}
                    >
                        {savingFolder ? '保存中…' : '保存分组'}
                    </button>
                }
            >
                {folderEditor && (
                    <div className="space-y-4 text-sm text-slate-600">
                        <label className="block">
                            <span className="text-xs font-bold text-slate-500">分组名称</span>
                            <input
                                aria-label="外层分组名称"
                                value={folderEditor.name}
                                onChange={event => setFolderEditor({ ...folderEditor, name: event.target.value })}
                                placeholder="例如：现代日常、奇幻跑团…"
                                className="mt-2 w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm outline-none focus:border-primary/60"
                            />
                        </label>
                        <div>
                            <div className="flex items-center justify-between mb-2">
                                <span className="text-xs font-bold text-slate-500">勾选归入本组的世界书</span>
                                <span className="text-[11px] text-slate-500">已选 {folderEditor.selectedCategories.size} 本</span>
                            </div>
                            <div className="max-h-60 overflow-y-auto rounded-2xl border border-slate-200/80 divide-y divide-slate-100 bg-slate-50/50">
                                {catalog.packages.map(pkg => {
                                    const checked = folderEditor.selectedCategories.has(pkg.category);
                                    const inOtherGroup = pkg.group && pkg.group !== folderEditor.previousName;
                                    return (
                                        <button
                                            key={pkg.category}
                                            type="button"
                                            data-group-pick-book={pkg.category}
                                            onClick={() => toggleFolderCategory(pkg.category)}
                                            className="w-full px-3.5 py-2.5 flex items-center gap-3 text-left hover:bg-white transition-colors"
                                        >
                                            <span className={`w-5 h-5 shrink-0 rounded-md border flex items-center justify-center transition-colors ${checked ? 'bg-primary-fill border-primary-fill text-on-primary' : 'bg-white border-slate-300 text-transparent'}`}>
                                                <Check size={13} weight="bold" />
                                            </span>
                                            <span className="min-w-0 flex-1">
                                                <span className="block text-xs font-bold text-slate-700 truncate">{pkg.category}</span>
                                                <span className="block text-[11px] text-slate-500">
                                                    {pkg.books.length} 条词条{inOtherGroup ? ` · 当前在「${pkg.group}」` : ''}
                                                </span>
                                            </span>
                                        </button>
                                    );
                                })}
                            </div>
                        </div>
                        <p className="text-xs leading-relaxed text-slate-500">
                            分组用于归类多本世界书并统一开关，组内也可单独调整某一本。取消勾选或解散分组仅会退回「未分组」，不会删除任何内容。
                        </p>
                    </div>
                )}
            </Modal>

            {/* 编辑整本世界书 Modal */}
            <Modal
                isOpen={!!groupEditor}
                title="编辑整本世界书"
                onClose={() => { if (!savingGroup) setGroupEditor(null); }}
                footer={
                    <button
                        type="button"
                        disabled={savingGroup}
                        onClick={() => void saveGroup()}
                        className={MODAL_PRIMARY_BUTTON_CLASS}
                    >
                        {savingGroup ? '保存中…' : '保存整本'}
                    </button>
                }
            >
                {groupEditor && (
                    <div className="space-y-4 text-sm text-slate-600">
                        <label className="block">
                            世界书名称
                            <input
                                aria-label="世界书名称"
                                value={groupEditor.name}
                                onChange={event => setGroupEditor({ ...groupEditor, name: event.target.value })}
                                className="mt-2 w-full rounded-xl border border-slate-200 p-3"
                            />
                        </label>
                        <div>
                            <label className="block">
                                所属分组（可选）
                                <input
                                    aria-label="所属分组"
                                    value={groupEditor.outerGroup}
                                    onChange={event => setGroupEditor({ ...groupEditor, outerGroup: event.target.value })}
                                    placeholder="留空则归入未分组"
                                    className="mt-2 w-full rounded-xl border border-slate-200 p-3"
                                />
                            </label>
                            {(outerGroupNames.length > 0 || groupEditor.outerGroup.trim()) && (
                                <div className="mt-2 flex flex-wrap gap-1.5">
                                    {outerGroupNames.map(gName => (
                                        <button
                                            key={gName}
                                            type="button"
                                            onClick={() => setGroupEditor({ ...groupEditor, outerGroup: gName })}
                                            className={`text-xs px-2.5 py-1 rounded-full border transition-colors ${groupEditor.outerGroup.trim() === gName ? 'bg-primary-fill text-on-primary border-primary-fill' : 'bg-slate-50 text-slate-600 border-slate-200 hover:border-primary/50'}`}
                                        >
                                            {gName}
                                        </button>
                                    ))}
                                    {groupEditor.outerGroup.trim() && (
                                        <button
                                            type="button"
                                            onClick={() => setGroupEditor({ ...groupEditor, outerGroup: '' })}
                                            className="text-xs px-2.5 py-1 rounded-full border border-slate-200 bg-white text-slate-500 hover:text-slate-600"
                                        >
                                            移出分组
                                        </button>
                                    )}
                                </div>
                            )}
                        </div>
                        <label className="block">
                            整本触发方式
                            <select
                                aria-label="整本触发方式"
                                value={groupEditor.mode}
                                onChange={event => setGroupEditor({ ...groupEditor, mode: event.target.value as 'keep' | 'constant' | 'keyword' })}
                                className="mt-2 w-full rounded-xl border border-slate-200 p-3"
                            >
                                <option value="keep">保持各词条原设置</option>
                                <option value="constant">全部常驻</option>
                                <option value="keyword">全部关键词触发</option>
                            </select>
                        </label>
                        <label className="block">
                            整本启用场景
                            <select
                                aria-label="整本启用场景"
                                value={groupEditor.scenesMode}
                                onChange={event => setGroupEditor({ ...groupEditor, scenesMode: event.target.value as 'keep' | 'set' })}
                                className="mt-2 w-full rounded-xl border border-slate-200 p-3"
                            >
                                <option value="keep">保持各条原设置</option>
                                <option value="set">统一设为…</option>
                            </select>
                        </label>
                        {groupEditor.scenesMode === 'set' && (
                            <WorldbookSceneEditor label="统一设为" value={groupEditor.scenes} onChange={scenes => setGroupEditor({ ...groupEditor, scenes })} />
                        )}
                        <p className="text-xs leading-relaxed text-slate-500">
                            修改本书全部 {catalog.packages.find(item => item.category === groupEditor.category)?.books.length || 0} 条词条，并同步到已经挂载它们的角色。保留原有词条、关键词和挂载关系；不会给其他角色新增挂载。停用的词条仍保持停用。
                        </p>
                    </div>
                )}
            </Modal>

        </div>
    );
};

export default WorldbookApp;
