import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Modal } from '@/components/common/Modal';
import { Button } from '@/components/common/Button';
import { Spinner } from '@/components/feedback/Spinner';
import { errorMessage } from '@/auth/businessError';
import type { ISystemService } from '@/services/interfaces/ISystemService';
import type {
  StoreProductImportDiffField,
  StoreProductImportResult,
  StoreProductImportRowResult,
} from '@/types/storeProductImport';
import { STORE_PRODUCT_IMPORT_MAX_ROWS } from '@/types/storeProductImport';
import { useUiStore } from '@/store/uiStore';
import { cn } from '@/utils/cn';
import { readWorkbook } from '../storeProductImport/readWorkbook';
import {
  parseCategorySheets,
  parseProductSheet,
  pickProductSheet,
  type ParsedProductSheet,
} from '../storeProductImport/workbookParser';
import {
  actionLabel,
  buildCategoryMapping,
  importIssuesCsv,
  toImportRows,
  unmappedCategories,
  type CategoryMappingRow,
} from '../storeProductImport/importPlan';

interface StoreProductImportModalProps {
  open: boolean;
  storeName: string;
  service: ISystemService;
  onClose: () => void;
  /** 正式匯入成功後（清單、販售範圍都變了）。 */
  onImported: (result: StoreProductImportResult) => void;
}

type RowFilter = 'all' | 'error' | 'warning' | 'create' | 'existing';

const ROW_PAGE = 100;

const DIFF_LABEL: Record<StoreProductImportDiffField, string> = {
  name: '名稱',
  listPrice: '售價',
  brand: '品牌',
  barcode: '條碼',
};

const ACTION_CLASS: Record<StoreProductImportRowResult['action'], string> = {
  create: 'border-emerald-700/60 bg-emerald-950/50 text-emerald-300',
  update: 'border-cyan-700/60 bg-cyan-950/50 text-cyan-300',
  unchanged: 'border-zinc-700 bg-zinc-800 text-zinc-300',
  skip: 'border-zinc-800 bg-zinc-900 text-zinc-500',
  error: 'border-rose-700/60 bg-rose-950/50 text-rose-300',
};

function existingValue(row: StoreProductImportRowResult, field: StoreProductImportDiffField): string {
  const existing = row.existing;
  if (!existing) return '';
  return String(existing[field] ?? '');
}

function fileValue(row: StoreProductImportRowResult, field: StoreProductImportDiffField): string {
  return String(row[field] ?? '');
}

function matchesFilter(row: StoreProductImportRowResult, filter: RowFilter): boolean {
  if (filter === 'all') return row.action !== 'skip';
  if (filter === 'error') return row.action === 'error';
  if (filter === 'warning') return row.warnings.length > 0;
  if (filter === 'create') return row.action === 'create';
  return row.action === 'update' || row.action === 'unchanged';
}

function downloadText(fileName: string, text: string) {
  const blob = new Blob([text], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * 匯入門市商品清單（開新門市）：選商品建檔檔（必填）與類別對照檔（選填）→ 在瀏覽器解析 →
 * 類別對照成品牌、後端預覽（dryRun）→ 沒有錯誤才能確認匯入（整批寫入）→ 結果與匯入單連結。
 */
export function StoreProductImportModal({ open, storeName, service, onClose, onImported }: StoreProductImportModalProps) {
  const navigateToInventoryLog = useUiStore((s) => s.navigateToInventoryLog);
  const [productFileName, setProductFileName] = useState('');
  const [categoryFileName, setCategoryFileName] = useState('');
  const [parsed, setParsed] = useState<ParsedProductSheet | null>(null);
  const [categories, setCategories] = useState<Map<string, string>>(() => new Map());
  const [mapping, setMapping] = useState<CategoryMappingRow[]>([]);
  const [overwrite, setOverwrite] = useState(false);
  const [preview, setPreview] = useState<StoreProductImportResult | null>(null);
  const [result, setResult] = useState<StoreProductImportResult | null>(null);
  const [reading, setReading] = useState(false);
  const [previewing, setPreviewing] = useState(false);
  const [committing, setCommitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<RowFilter>('all');
  const [visible, setVisible] = useState(ROW_PAGE);
  const seq = useRef(0);

  const reset = useCallback(() => {
    seq.current++;
    setProductFileName('');
    setCategoryFileName('');
    setParsed(null);
    setCategories(new Map());
    setMapping([]);
    setOverwrite(false);
    setPreview(null);
    setResult(null);
    setError(null);
    setFilter('all');
    setVisible(ROW_PAGE);
  }, []);

  useEffect(() => {
    if (!open) reset();
  }, [open, reset]);

  const handleClose = () => {
    if (committing) return;
    onClose();
  };

  const readProductFile = async (file: File) => {
    setReading(true);
    setError(null);
    setPreview(null);
    try {
      const sheets = await readWorkbook(file);
      const sheet = pickProductSheet(sheets);
      if (!sheet) {
        setParsed(null);
        setError('找不到商品工作表：第 1 列要有「商品編號」表頭（廠商範本的工作表是「建檔」）。');
        return;
      }
      const next = parseProductSheet(sheet);
      if (next.missingHeaders.length > 0) {
        setParsed(null);
        setError(`工作表「${sheet.name}」缺少欄位：${next.missingHeaders.join('、')}`);
        return;
      }
      if (next.rows.length === 0) {
        setParsed(null);
        setError(`工作表「${sheet.name}」沒有填商品編號的列。`);
        return;
      }
      if (next.rows.length > STORE_PRODUCT_IMPORT_MAX_ROWS) {
        setParsed(null);
        setError(`一次最多匯入 ${STORE_PRODUCT_IMPORT_MAX_ROWS} 列，這個檔案有 ${next.rows.length} 列。`);
        return;
      }
      // 商品檔裡如果也有類別工作表，一併讀；另外選的類別檔優先。
      const inner = parseCategorySheets(sheets.filter((s) => s !== sheet));
      const merged = new Map(inner);
      categories.forEach((name, id) => {
        if (name || !merged.has(id)) merged.set(id, name);
      });
      setCategories(merged);
      setParsed(next);
      setProductFileName(file.name);
      setMapping((prev) => buildCategoryMapping(next.rows, merged, prev));
    } catch (err) {
      setParsed(null);
      setError(errorMessage(err, '無法讀取 Excel 檔'));
    } finally {
      setReading(false);
    }
  };

  const readCategoryFile = async (file: File) => {
    setReading(true);
    setError(null);
    try {
      const sheets = await readWorkbook(file);
      const map = parseCategorySheets(sheets);
      if (map.size === 0) {
        setError('類別檔找不到「類別編號」「類別名稱」表頭。');
        return;
      }
      // 另外選的類別檔優先，商品檔內的類別工作表補空缺。
      const merged = new Map(categories);
      map.forEach((name, id) => {
        if (name || !merged.has(id)) merged.set(id, name);
      });
      setCategories(merged);
      setCategoryFileName(file.name);
      if (parsed) setMapping((prev) => buildCategoryMapping(parsed.rows, merged, prev));
    } catch (err) {
      setError(errorMessage(err, '無法讀取類別檔'));
    } finally {
      setReading(false);
    }
  };

  const importRows = useMemo(() => (parsed ? toImportRows(parsed.rows, mapping) : []), [parsed, mapping]);

  // 對照表或覆蓋設定改了就重新預覽（稍等一下再送，打字時不會一直送）。
  useEffect(() => {
    if (!open || !parsed || result) return;
    const id = ++seq.current;
    setPreviewing(true);
    const timer = setTimeout(async () => {
      try {
        const res = await service.importStoreProducts(storeName, {
          dryRun: true,
          fileName: productFileName,
          overwriteExisting: overwrite,
          rows: importRows,
        });
        if (id !== seq.current) return;
        setPreview(res);
        setError(null);
      } catch (err) {
        if (id === seq.current) setError(errorMessage(err, '無法預覽匯入結果'));
      } finally {
        if (id === seq.current) setPreviewing(false);
      }
    }, 350);
    return () => clearTimeout(timer);
  }, [open, parsed, importRows, overwrite, productFileName, service, storeName, result]);

  // 只有需要建立新商品（預覽結果不是既有商品、也不是空白略過列）的類別才強制要求填品牌；
  // 全部都是既有商品時允許品牌留空，沿用既有商品原本的品牌。
  const requiredBrandCategoryIds = useMemo(() => {
    if (!parsed || !preview) return new Set<string>();
    const existingRowNums = new Set(
      preview.rows
        .filter((r) => Boolean(r.existing) || r.action === 'skip')
        .map((r) => r.rowNumber)
    );
    const ids = new Set<string>();
    for (const row of parsed.rows) {
      if (row.categoryId && !existingRowNums.has(row.rowNumber)) {
        ids.add(row.categoryId);
      }
    }
    return ids;
  }, [parsed, preview]);

  const unmapped = useMemo(
    () => unmappedCategories(mapping, requiredBrandCategoryIds),
    [mapping, requiredBrandCategoryIds]
  );
  const brandInfo = useMemo(() => new Map((preview?.brands ?? []).map((b) => [b.brand, b])), [preview]);
  const rows = preview?.rows ?? [];
  const filtered = rows.filter((row) => matchesFilter(row, filter));
  const summary = preview?.summary;
  const canCommit =
    Boolean(preview) && !previewing && !committing && !reading && summary?.errorRows === 0;

  const commit = async () => {
    if (!canCommit) return;
    seq.current++;
    setCommitting(true);
    setError(null);
    try {
      const res = await service.importStoreProducts(storeName, {
        dryRun: false,
        fileName: productFileName,
        overwriteExisting: overwrite,
        rows: importRows,
      });
      if (!res.committed) {
        setPreview(res);
        setFilter('error');
        setError('資料在預覽後有變動，有些列出現錯誤，整批都沒有匯入。請修正後再試。');
        return;
      }
      setResult(res);
      onImported(res);
    } catch (err) {
      setError(errorMessage(err, '匯入失敗，整批都沒有寫入'));
    } finally {
      setCommitting(false);
    }
  };

  const updateBrand = (categoryId: string, brand: string) => {
    setMapping((prev) => prev.map((row) => (row.categoryId === categoryId ? { ...row, brand } : row)));
  };

  const footer = result ? (
    <div className="flex justify-end gap-2">
      <Button variant="primary" onClick={onClose}>
        完成
      </Button>
    </div>
  ) : (
    <div className="flex flex-wrap items-center justify-end gap-2">
      {preview && !canCommit && !previewing && (
        <span className="mr-auto text-xs text-amber-300" role="status">
          {unmapped.length > 0
            ? `類別 ${unmapped.join('、')} 還沒有對應品牌`
            : summary && summary.errorRows > 0
              ? `還有 ${summary.errorRows} 列錯誤，修正 Excel 後重新選檔`
              : ''}
        </span>
      )}
      <Button variant="ghost" onClick={handleClose} disabled={committing}>
        取消
      </Button>
      <Button variant="primary" onClick={commit} disabled={!canCommit} loading={committing}>
        確認匯入
      </Button>
    </div>
  );

  return (
    <Modal open={open} onClose={handleClose} title={`從 Excel 匯入商品清單：${storeName}`} widthClassName="max-w-6xl" footer={footer}>
      {result ? (
        <ImportResultView
          result={result}
          onViewLog={() => {
            if (!result.logId) return;
            navigateToInventoryLog({
              keyword: result.logId,
              mode: 'text',
              category: 'import',
              storeName: result.storeName,
            });
            onClose();
          }}
        />
      ) : (
        <div className="space-y-4 text-sm">
          <div className="grid gap-3 md:grid-cols-2">
            <FilePicker
              label="商品建檔檔"
              required
              hint="讀取「建檔」工作表的 類別編號、商品編號、商品名稱、售價1、條碼、是否庫存、庫存量；其他欄位忽略。"
              fileName={productFileName}
              disabled={reading || committing}
              onFile={readProductFile}
              testId="import-product-file"
            />
            <FilePicker
              label="類別對照檔"
              hint="「類別編號 / 類別名稱」，用來預填品牌；沒有也可以直接在下方填。"
              fileName={categoryFileName}
              disabled={reading || committing}
              onFile={readCategoryFile}
              testId="import-category-file"
            />
          </div>

          {reading && (
            <div className="flex items-center gap-2 text-zinc-400">
              <Spinner size="sm" /> 讀取 Excel 中…
            </div>
          )}
          {error && (
            <p className="rounded-lg border border-rose-900/60 bg-rose-950/30 px-3 py-2 text-rose-200" role="alert">
              {error}
            </p>
          )}

          {parsed && (
            <>
              <p className="text-xs text-zinc-400" data-testid="import-file-summary">
                工作表「{parsed.sheetName}」：{parsed.rows.length} 列商品
                {parsed.skippedTemplateRows > 0 && `，略過 ${parsed.skippedTemplateRows} 列沒填商品編號的範本列`}。
                {preview && (
                  <>
                    {' '}數量會加到「{preview.locationName}」（{preview.storeName} 的可售庫存點）。
                    {preview.productScopeBefore === 'all' && (
                      <strong className="text-amber-300"> 匯入後這間門市會改為「只販售清單商品」。</strong>
                    )}
                  </>
                )}
              </p>

              {mapping.length > 0 && (
                <section className="rounded-xl border border-zinc-800 bg-zinc-950 p-3">
                  <h4 className="mb-2 font-bold text-zinc-200">類別對照品牌</h4>
                  <table className="w-full text-left text-sm" data-testid="import-category-table">
                    <thead className="text-xs text-zinc-500">
                      <tr>
                        <th className="w-20 py-1">類別編號</th>
                        <th className="w-40 py-1">類別名稱（檔案）</th>
                        <th className="w-16 py-1 text-right">列數</th>
                        <th className="py-1 pl-4">品牌</th>
                      </tr>
                    </thead>
                    <tbody>
                      {mapping.map((row) => {
                        const info = brandInfo.get(row.brand.trim());
                        const needsBrand = !row.brand.trim() && requiredBrandCategoryIds.has(row.categoryId);
                        return (
                          <tr key={row.categoryId} className="border-t border-zinc-800/70">
                            <td className="py-1.5 font-mono text-zinc-300">{row.categoryId}</td>
                            <td className="py-1.5 text-zinc-400">{row.fileName || <span className="text-zinc-600">（未命名）</span>}</td>
                            <td className="py-1.5 text-right font-mono text-zinc-400">{row.rowCount}</td>
                            <td className="py-1.5 pl-4">
                              <div className="flex flex-wrap items-center gap-2">
                                <input
                                  aria-label={`類別 ${row.categoryId} 的品牌`}
                                  value={row.brand}
                                  onChange={(event) => updateBrand(row.categoryId, event.target.value)}
                                  placeholder={requiredBrandCategoryIds.has(row.categoryId) ? '輸入品牌（新商品必填）' : '留空則沿用既有品牌'}
                                  className={cn(
                                    'w-48 rounded-md border bg-zinc-900 px-2 py-1 text-zinc-100 placeholder:text-zinc-500',
                                    needsBrand ? 'border-amber-600' : 'border-zinc-700'
                                  )}
                                />
                                {info?.exists && <span className="text-xs text-emerald-400">既有品牌</span>}
                                {info && !info.exists && info.suggestions.length === 0 && (
                                  <span className="text-xs text-zinc-500">新品牌</span>
                                )}
                                {info?.suggestions.map((suggestion) => (
                                  <button
                                    key={suggestion}
                                    type="button"
                                    onClick={() => updateBrand(row.categoryId, suggestion)}
                                    className="rounded-full border border-cyan-800 bg-cyan-950/40 px-2 py-0.5 text-xs text-cyan-300 hover:bg-cyan-900/50"
                                    title="改用既有品牌"
                                  >
                                    改用「{suggestion}」
                                  </button>
                                ))}
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </section>
              )}

              <label className="flex items-center gap-2 text-zinc-300">
                <input type="checkbox" checked={overwrite} onChange={(event) => setOverwrite(event.target.checked)} />
                既有商品（商品編號相同）以檔案的名稱、售價、品牌、條碼覆蓋
              </label>

              {summary && (
                <div className="flex flex-wrap items-center gap-2" data-testid="import-summary">
                  {(
                    [
                      ['all', `全部 ${summary.totalRows - summary.skipped}`],
                      ['error', `錯誤 ${summary.errorRows}`],
                      ['warning', `警告 ${summary.warningRows}`],
                      ['create', `新建 ${summary.created}`],
                      ['existing', `既有 ${summary.updated + summary.unchanged}`],
                    ] as Array<[RowFilter, string]>
                  ).map(([value, label]) => (
                    <button
                      key={value}
                      type="button"
                      onClick={() => {
                        setFilter(value);
                        setVisible(ROW_PAGE);
                      }}
                      className={cn(
                        'rounded-full border px-3 py-1 text-xs font-bold',
                        filter === value
                          ? 'border-cyan-500 bg-cyan-500/15 text-cyan-200'
                          : value === 'error' && summary.errorRows > 0
                            ? 'border-rose-700/60 text-rose-300'
                            : 'border-zinc-700 text-zinc-300'
                      )}
                    >
                      {label}
                    </button>
                  ))}
                  <span className="text-xs text-zinc-400">
                    加入清單 {summary.listAdded} 項・庫存 +{summary.totalQuantity}（{summary.stockRows} 項）
                  </span>
                  {previewing && <Spinner size="sm" />}
                  {(summary.errorRows > 0 || summary.warningRows > 0) && (
                    <Button
                      size="sm"
                      variant="ghost"
                      className="ml-auto"
                      onClick={() => downloadText(`匯入問題-${productFileName.replace(/\.[^.]+$/, '')}.csv`, importIssuesCsv(rows))}
                    >
                      下載錯誤報告
                    </Button>
                  )}
                </div>
              )}

              {preview && (
                <div className="overflow-x-auto rounded-xl border border-zinc-800">
                  <table className="w-full min-w-[900px] text-left text-sm" data-testid="import-preview-table">
                    <thead className="bg-zinc-900 text-xs text-zinc-500">
                      <tr>
                        <th className="px-2 py-2 w-12">列</th>
                        <th className="px-2 py-2 w-28">狀態</th>
                        <th className="px-2 py-2 w-36">商品編號</th>
                        <th className="px-2 py-2">商品名稱</th>
                        <th className="px-2 py-2 w-28">品牌</th>
                        <th className="px-2 py-2 w-16 text-right">售價</th>
                        <th className="px-2 py-2 w-32">條碼</th>
                        <th className="px-2 py-2 w-24 text-right">庫存</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filtered.slice(0, visible).map((row) => (
                        <PreviewRow key={row.rowNumber} row={row} />
                      ))}
                      {filtered.length === 0 && (
                        <tr>
                          <td colSpan={8} className="px-3 py-6 text-center text-zinc-500">
                            沒有符合的列
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                  {filtered.length > visible && (
                    <div className="border-t border-zinc-800 p-2 text-center">
                      <Button size="sm" variant="ghost" onClick={() => setVisible((v) => v + ROW_PAGE)}>
                        顯示更多（還有 {filtered.length - visible} 列）
                      </Button>
                    </div>
                  )}
                </div>
              )}
            </>
          )}
        </div>
      )}
    </Modal>
  );
}

function FilePicker({
  label,
  required = false,
  hint,
  fileName,
  disabled,
  onFile,
  testId,
}: {
  label: string;
  required?: boolean;
  hint: string;
  fileName: string;
  disabled: boolean;
  onFile: (file: File) => void;
  testId: string;
}) {
  return (
    <label className="block rounded-xl border border-dashed border-zinc-700 bg-zinc-950 p-3 text-zinc-300">
      <span className="font-bold">
        {label}
        {required && (
          <>
            {' '}
            <span className="text-rose-400">*</span>
          </>
        )}
      </span>
      <input
        type="file"
        accept=".xlsx,.xls"
        data-testid={testId}
        aria-label={label}
        required={required}
        disabled={disabled}
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = '';
          if (file) onFile(file);
        }}
        className="mt-2 block w-full text-xs text-zinc-400 file:mr-3 file:rounded-md file:border-0 file:bg-zinc-800 file:px-3 file:py-1.5 file:text-zinc-200"
      />
      {fileName && <span className="mt-1 block text-xs text-emerald-400">已讀取：{fileName}</span>}
      <span className="mt-1 block text-xs text-zinc-500">{hint}</span>
    </label>
  );
}

function PreviewRow({ row }: { row: StoreProductImportRowResult }) {
  const name = row.existing && !(row.overwrite && row.diffs.includes('name')) ? row.existing.name : row.name;
  return (
    <>
      <tr className={cn('border-t border-zinc-800/70', row.action === 'error' && 'bg-rose-950/20')}>
        <td className="px-2 py-1.5 font-mono text-zinc-500">{row.rowNumber}</td>
        <td className="px-2 py-1.5">
          <span className={cn('whitespace-nowrap rounded-full border px-2 py-0.5 text-xs font-bold', ACTION_CLASS[row.action])}>
            {actionLabel(row)}
          </span>
        </td>
        <td className="px-2 py-1.5 font-mono text-zinc-200">{row.sku ?? '—'}</td>
        <td className="max-w-[18rem] truncate px-2 py-1.5 text-zinc-200" title={name ?? ''}>
          {name ?? '—'}
        </td>
        <td className="px-2 py-1.5 text-zinc-300">{row.brand ?? '—'}</td>
        <td className="px-2 py-1.5 text-right font-mono text-zinc-300">{row.listPrice ?? '—'}</td>
        <td className="px-2 py-1.5 font-mono text-xs text-zinc-400">{row.barcode ?? '—'}</td>
        <td className="px-2 py-1.5 text-right font-mono">
          {row.quantity > 0 ? (
            <span className="text-emerald-300" title={`${row.oldQty ?? 0} → ${row.newQty ?? row.quantity}`}>
              +{row.quantity}
              <span className="ml-1 text-xs text-zinc-500">
                {row.oldQty ?? 0}→{row.newQty ?? row.quantity}
              </span>
            </span>
          ) : (
            <span className="text-xs text-zinc-600">{row.isInventory ? '—' : '非庫存品'}</span>
          )}
        </td>
      </tr>
      {(row.errors.length > 0 || row.warnings.length > 0 || row.diffs.length > 0) && (
        <tr className={cn(row.action === 'error' && 'bg-rose-950/20')}>
          <td />
          <td colSpan={7} className="px-2 pb-2 text-xs">
            {row.errors.map((message) => (
              <div key={message} className="text-rose-300">
                ✕ {message}
              </div>
            ))}
            {row.warnings.map((message) => (
              <div key={message} className="text-amber-300">
                ! {message}
              </div>
            ))}
            {row.diffs.length > 0 && (
              <div className="text-zinc-400">
                {row.overwrite ? '會覆蓋：' : '與既有商品不同（不覆蓋）：'}
                {row.diffs
                  .map((field) => `${DIFF_LABEL[field]} ${existingValue(row, field)} → ${fileValue(row, field)}`)
                  .join('；')}
              </div>
            )}
          </td>
        </tr>
      )}
    </>
  );
}

function ImportResultView({ result, onViewLog }: { result: StoreProductImportResult; onViewLog: () => void }) {
  const s = result.summary;
  return (
    <div className="space-y-4 text-sm" data-testid="import-result">
      <p className="rounded-lg border border-emerald-800/60 bg-emerald-950/30 px-4 py-3 text-emerald-200" role="status">
        已匯入到「{result.storeName}」。
      </p>
      <dl className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {(
          [
            ['新建商品', s.created],
            ['更新商品', s.updated],
            ['既有不變', s.unchanged],
            ['加入門市清單', s.listAdded],
            ['寫入庫存', `${s.stockRows} 項`],
            ['庫存合計', `+${s.totalQuantity}`],
            ['略過空白列', s.skipped],
            ['有警告', s.warningRows],
          ] as Array<[string, number | string]>
        ).map(([label, value]) => (
          <div key={label} className="rounded-xl border border-zinc-800 bg-zinc-950 p-3">
            <dt className="text-xs text-zinc-500">{label}</dt>
            <dd className="mt-1 font-mono text-xl font-bold text-zinc-100">{value}</dd>
          </div>
        ))}
      </dl>
      <p className="text-zinc-400">
        庫存加到「{result.locationName}」。
        {result.productScopeBefore === 'all' && '門市已改為「只販售清單商品」。'}
      </p>
      {result.logId ? (
        <Button variant="secondary" onClick={onViewLog}>
          查看庫存異動紀錄（匯入單 {result.logId}）
        </Button>
      ) : (
        <p className="text-xs text-zinc-500">這次沒有寫入任何庫存，所以沒有庫存異動紀錄。</p>
      )}
    </div>
  );
}
