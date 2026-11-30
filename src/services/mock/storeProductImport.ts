/**
 * Mock 版的匯入門市商品清單，規則跟後端 StoreProductImportService 一樣：
 * 貨號完全相同才算既有商品、正規化貨號與條碼只警告、任何一列有錯整批不寫、
 * 數量加到門市可售庫存點、庫存異動寫成一張 sourceType = import 的單據。
 */
import type { Product } from '@/types/product';
import { isDelistedProduct } from '@/types/product';
import type { InventoryMovement } from '@/types/inventory';
import type { StoreDto } from '@/types/system';
import { storeProductScope } from '@/types/system';
import type {
  ImportCell,
  StoreProductImportBrand,
  StoreProductImportDiffField,
  StoreProductImportRequest,
  StoreProductImportResult,
  StoreProductImportRow,
  StoreProductImportRowResult,
  StoreProductImportSummary,
} from '@/types/storeProductImport';
import { STORE_PRODUCT_IMPORT_MAX_ROWS } from '@/types/storeProductImport';
import { normalizeSku } from '@/utils/skuNormalizer';
import { BusinessError } from '@/utils/errors';
import { getProducts, getStoredStores, setProducts, setStoredStores } from './storageHelper';
import { MOVEMENTS_STORAGE_KEY, addQuantity, quantityAt, resolveLocationId } from './inventoryCatalog';
import { addListedProducts, listedProductIds } from './storeProductCatalog';

function text(value: ImportCell | undefined): string | null {
  if (value === null || value === undefined) return null;
  if (typeof value === 'number') return Number.isInteger(value) ? String(value) : String(value);
  const t = String(value).trim();
  return t || null;
}

function int(value: ImportCell | undefined, label: string): [number | null, string | null] {
  if (value === null || value === undefined) return [null, null];
  if (typeof value === 'number') {
    return Number.isInteger(value) ? [value, null] : [null, `${label}必須是整數（目前是 ${value}）`];
  }
  const t = String(value).trim().replace(/,/g, '');
  if (!t) return [null, null];
  if (!/^[+-]?\d+(\.0+)?$/.test(t)) {
    const n = Number(t);
    if (Number.isFinite(n) && !Number.isInteger(n)) return [null, `${label}必須是整數（目前是 ${t}）`];
    return [null, `${label}必須是整數（目前是「${String(value).trim()}」）`];
  }
  return [Math.trunc(Number(t)), null];
}

function isBlank(row: StoreProductImportRow): boolean {
  return [row.sku, row.name, row.listPrice, row.barcode, row.quantity].every((v) => text(v) === null);
}

const LIMITS: Array<[string, keyof StoreProductImportRowResult, number]> = [
  ['商品編號', 'sku', 128],
  ['商品名稱', 'name', 256],
  ['品牌', 'brand', 128],
  ['條碼', 'barcode', 128],
];

function brandKey(value: string): string {
  return value.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
}

export function validateStoreProductImport(
  request: StoreProductImportRequest,
  products: Product[],
  listed: Set<string>,
  locationId: string
): StoreProductImportRowResult[] {
  const bySku = new Map(products.map((p) => [p.sku, p]));
  const active = products.filter((p) => !isDelistedProduct(p));
  const rows = [...request.rows].sort((a, b) => a.rowNumber - b.rowNumber);
  const skuRows = new Map<string, number[]>();
  const normRows = new Map<string, Array<[number, string]>>();
  const barcodeRows = new Map<string, number[]>();
  for (const row of rows) {
    const sku = text(row.sku);
    if (!sku || isBlank(row)) continue;
    skuRows.set(sku, [...(skuRows.get(sku) ?? []), row.rowNumber]);
    const norm = normalizeSku(sku);
    if (norm) normRows.set(norm, [...(normRows.get(norm) ?? []), [row.rowNumber, sku]]);
    const barcode = text(row.barcode);
    if (barcode) barcodeRows.set(barcode, [...(barcodeRows.get(barcode) ?? []), row.rowNumber]);
  }

  return rows.map((row) => {
    const sku = text(row.sku);
    const name = text(row.name);
    const brand = text(row.brand);
    const barcode = text(row.barcode);
    const result: StoreProductImportRowResult = {
      rowNumber: row.rowNumber,
      sku,
      name,
      brand,
      barcode,
      listPrice: null,
      action: 'skip',
      productId: null,
      existing: null,
      diffs: [],
      overwrite: false,
      inListBefore: false,
      isInventory: true,
      quantity: 0,
      oldQty: null,
      newQty: null,
      errors: [],
      warnings: [],
    };
    if (isBlank(row)) return result;
    const errors = (row.parseErrors ?? []).map((m) => m.trim()).filter(Boolean);
    const warnings: string[] = [];

    let [price, priceError] = int(row.listPrice, '售價');
    if (priceError) errors.push(priceError);
    else if (price !== null && price < 0) {
      errors.push('售價不可為負數');
      price = null;
    }
    result.listPrice = price;

    const [flag, flagError] = int(row.isInventory, '是否庫存');
    if (flagError || (flag !== null && flag !== 0 && flag !== 1)) errors.push('是否庫存只能填 0 或 1');
    result.isInventory = flag !== 0;

    const [qty, qtyError] = int(row.quantity, '庫存量');
    let quantity = 0;
    if (qtyError) errors.push(qtyError);
    else if (qty !== null && qty < 0) errors.push('庫存量不可為負數');
    else if (qty) quantity = qty;
    if (quantity && !result.isInventory) {
      warnings.push('非庫存品（是否庫存 = 0），不寫入庫存');
      quantity = 0;
    }
    for (const [label, key, limit] of LIMITS) {
      const value = result[key];
      if (typeof value === 'string' && value.length > limit) errors.push(`${label}超過 ${limit} 個字`);
    }

    let product: Product | undefined;
    if (!sku) {
      errors.push('商品編號空白');
    } else {
      const dup = skuRows.get(sku) ?? [];
      if (dup.length > 1) errors.push(`商品編號在檔案中重複（第 ${dup.join('、')} 列）`);
      product = bySku.get(sku);
      if (product && isDelistedProduct(product)) {
        errors.push('這個商品編號的商品已刪除，請先在商品管理恢復後再匯入');
        product = undefined;
      } else if (!product) {
        const norm = normalizeSku(sku);
        const similar = active.filter((p) => p.normalizedSku === norm && p.sku !== sku).map((p) => p.sku).sort();
        if (similar.length) warnings.push(`與既有商品編號 ${similar.join('、')} 只差大小寫或符號，會另外建立新商品`);
        const sameNorm = (normRows.get(norm) ?? []).filter(([, s]) => s !== sku).map(([n]) => n);
        if (sameNorm.length) warnings.push(`與檔案第 ${sameNorm.join('、')} 列的商品編號只差大小寫或符號`);
      }
    }
    if (barcode) {
      const others = active.filter((p) => p.barcode === barcode && p.id !== product?.id).map((p) => p.sku).sort();
      if (others.length) warnings.push(`條碼也用在既有商品 ${others.join('、')}`);
      const inFile = (barcodeRows.get(barcode) ?? []).filter((n) => n !== row.rowNumber);
      if (inFile.length) warnings.push(`條碼與檔案第 ${inFile.join('、')} 列相同`);
    }

    let action: StoreProductImportRowResult['action'];
    let oldQty = 0;
    if (product) {
      const diffs: StoreProductImportDiffField[] = [];
      if (name !== null && name !== product.name) diffs.push('name');
      if (price !== null && price !== product.listPrice) diffs.push('listPrice');
      if (brand !== null && brand !== product.brand) diffs.push('brand');
      if (barcode !== null && barcode !== product.barcode) diffs.push('barcode');
      result.productId = product.id;
      result.existing = {
        productId: product.id,
        sku: product.sku,
        name: product.name,
        listPrice: product.listPrice,
        brand: product.brand,
        barcode: product.barcode,
      };
      result.diffs = diffs;
      result.overwrite = row.overwrite ?? request.overwriteExisting ?? false;
      result.inListBefore = listed.has(product.id);
      action = result.overwrite && diffs.length ? 'update' : 'unchanged';
      oldQty = quantityAt(product, locationId);
    } else {
      if (!name) errors.push('新商品的商品名稱空白');
      if (!brand) errors.push('新商品的品牌（類別）空白');
      if (!barcode) errors.push('新商品的條碼空白');
      if (price === null && !priceError) errors.push('新商品的售價空白');
      action = 'create';
    }
    result.quantity = quantity;
    if (quantity) {
      result.oldQty = oldQty;
      result.newQty = oldQty + quantity;
    }
    result.errors = errors;
    result.warnings = warnings;
    result.action = errors.length ? 'error' : action;
    return result;
  });
}

export function summarizeImport(rows: StoreProductImportRowResult[]): StoreProductImportSummary {
  const valid = rows.filter((r) => r.action !== 'skip' && r.action !== 'error');
  const count = (action: StoreProductImportRowResult['action']) => rows.filter((r) => r.action === action).length;
  return {
    totalRows: rows.length,
    created: count('create'),
    updated: count('update'),
    unchanged: count('unchanged'),
    skipped: count('skip'),
    errorRows: count('error'),
    warningRows: rows.filter((r) => r.warnings.length > 0).length,
    listAdded: valid.filter((r) => !r.inListBefore).length,
    stockRows: valid.filter((r) => r.quantity > 0).length,
    totalQuantity: valid.reduce((sum, r) => sum + r.quantity, 0),
  };
}

export function importBrands(rows: StoreProductImportRowResult[], products: Product[]): StoreProductImportBrand[] {
  const wanted = Array.from(new Set(rows.filter((r) => r.brand && r.action !== 'skip').map((r) => r.brand!))).sort();
  const existing = Array.from(new Set(products.filter((p) => !isDelistedProduct(p)).map((p) => p.brand).filter(Boolean))).sort();
  return wanted.map((brand) => {
    const k = brandKey(brand);
    const suggestions = existing.filter((b) => {
      const kb = brandKey(b);
      return b !== brand && k && kb && (kb === k || kb.includes(k) || k.includes(kb));
    });
    return { brand, exists: existing.includes(brand), suggestions: suggestions.slice(0, 5) };
  });
}

export function runMockStoreProductImport(
  storeName: string,
  request: StoreProductImportRequest,
  actor: string,
  locations: Array<{ id: string; name: string }>
): StoreProductImportResult {
  if (!request.rows?.length || request.rows.length > STORE_PRODUCT_IMPORT_MAX_ROWS) {
    throw new BusinessError('VALIDATION_ERROR', `一次最多匯入 ${STORE_PRODUCT_IMPORT_MAX_ROWS} 列`);
  }
  const stores = getStoredStores();
  const store = stores.find((row) => row.name === storeName);
  if (!store) throw new BusinessError('STORE_NOT_FOUND', '找不到門市');
  const locationId = resolveLocationId(store.inventoryLocationId);
  const location = locations.find((loc) => loc.id === locationId);
  if (!location) throw new BusinessError('LOCATION_NOT_FOUND', '找不到門市對應的庫存地點');

  const products = getProducts();
  const rows = validateStoreProductImport(request, products, listedProductIds(store.name), location.id);
  const scopeBefore = storeProductScope(store);
  const hasErrors = rows.some((r) => r.action === 'error');
  const dryRun = request.dryRun;
  let committed = false;
  let logId: string | null = null;

  if (!dryRun && !hasErrors) {
    const now = new Date().toISOString();
    const next = products.map((p) => ({ ...p, inventories: p.inventories.map((row) => ({ ...row })) }));
    const byId = new Map(next.map((p, idx) => [p.id, idx]));
    const importId = `imp-${Date.now().toString(16)}`;
    const fileName = request.fileName?.trim();
    const note = fileName ? `匯入商品清單：${fileName}` : '匯入商品清單';
    const movements: InventoryMovement[] = [];
    let seq = 0;
    rows.forEach((row, i) => {
      if (row.action === 'skip' || row.action === 'error') return;
      let idx: number;
      if (row.action === 'create') {
        const created: Product = {
          id: `prod-imp-${Date.now()}-${i}`,
          sku: row.sku!,
          normalizedSku: normalizeSku(row.sku!),
          barcode: row.barcode!,
          brand: row.brand!,
          name: row.name!,
          listPrice: row.listPrice!,
          scale: '',
          inventories: [],
          totalInventory: 0,
          loginStoreQuantity: null,
          loginStoreReturnedQuantity: null,
          status: 'active',
          deleted: false,
          createdAt: now,
          createdBy: actor,
          updatedAt: now,
          updatedBy: actor,
        };
        next.push(created);
        idx = next.length - 1;
        byId.set(created.id, idx);
        row.productId = created.id;
      } else {
        idx = byId.get(row.productId!)!;
        if (row.action === 'update') {
          const p = { ...next[idx] };
          if (row.diffs.includes('name')) p.name = row.name!;
          if (row.diffs.includes('listPrice')) p.listPrice = row.listPrice!;
          if (row.diffs.includes('brand')) p.brand = row.brand!;
          if (row.diffs.includes('barcode')) p.barcode = row.barcode!;
          p.updatedAt = now;
          p.updatedBy = actor;
          next[idx] = p;
        }
      }
      if (row.quantity > 0) {
        const updated = addQuantity(next[idx], location.id, row.quantity, locations);
        next[idx] = updated;
        const after = quantityAt(updated, location.id);
        row.oldQty = after - row.quantity;
        row.newQty = after;
        movements.push({
          id: `${importId}-${seq}`,
          type: 'import',
          productId: updated.id,
          sku: updated.sku,
          name: updated.name,
          locationId: location.id,
          locationName: location.name,
          quantityDelta: row.quantity,
          quantityAfter: after,
          reason: note,
          sourceType: 'import',
          sourceId: importId,
          seq: seq++,
          operatorName: actor,
          createdAt: now,
        });
      }
    });
    setProducts(next);
    addListedProducts(
      store.name,
      rows.filter((r) => r.productId && r.action !== 'skip' && r.action !== 'error').map((r) => r.productId!),
      actor
    );
    setStoredStores(stores.map((s): StoreDto => (s.name === store.name ? { ...s, productScope: 'list' } : s)));
    if (movements.length) {
      const raw = localStorage.getItem(MOVEMENTS_STORAGE_KEY);
      const current = raw ? (JSON.parse(raw) as InventoryMovement[]) : [];
      localStorage.setItem(MOVEMENTS_STORAGE_KEY, JSON.stringify([...movements.reverse(), ...current]));
      logId = importId;
    }
    committed = true;
  }

  return {
    storeName: store.name,
    locationId: location.id,
    locationName: location.name,
    dryRun,
    committed,
    fileName: request.fileName?.trim() || null,
    overwriteExisting: Boolean(request.overwriteExisting),
    productScopeBefore: scopeBefore,
    productScopeAfter: committed || dryRun ? 'list' : scopeBefore,
    logId,
    summary: summarizeImport(rows),
    brands: importBrands(rows, products),
    rows,
  };
}
