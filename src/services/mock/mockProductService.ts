import type { IProductService } from '@/services/interfaces/IProductService';
import type {
  CartProductAvailability,
  Product,
  ProductPage,
  ProductPageParams,
  ProductSearchParams,
  ProductStoreScope,
  CreateProductRequest,
  UpdateProductRequest,
} from '@/types/product';
import { isDelistedProduct, matchesStockFilters, productAvailability } from '@/types/product';
import type { StoreDto } from '@/types/system';
import { storeProductScope } from '@/types/system';
import type {
  InventoryTransferRequest,
  InventoryAdjustRequest,
  BatchInventoryAdjustRequest,
  InventoryItemAdjustment,
  InventoryLocationChange,
  MoveAllInventoryRequest,
  CreateInventoryReceiptRequest,
  InventoryReceipt,
  InventoryMovement,
  InventoryLog,
  InventoryLogCategory,
  InventoryLogPage,
  InventoryLogQuery,
  InventoryLogSourceType,
} from '@/types/inventory';
import { getOrders, getProducts, setProducts, getStoredStores, simulateDelay } from './storageHelper';
import {
  MOVEMENTS_STORAGE_KEY,
  RECEIPTS_STORAGE_KEY,
  addQuantity,
  defaultLocationRows,
  loginStoreFrom,
  quantityAt,
  withStoreQuantities,
  withSystemLocations,
  resolveLocationId,
  setQuantity,
} from './inventoryCatalog';
import type { InventoryLocationDto } from '@/types/inventory';
import { resolveLocationDisplayName } from '@/utils/locationName';
import { addListedProducts, listedProductIds, soldInStore } from './storeProductCatalog';
import { isSkuMatch, normalizeSku } from '@/utils/skuNormalizer';
import { BusinessError } from '@/utils/errors';
import { taipeiDate } from '@/utils/date';

function readJson<T>(key: string, fallback: T): T {
  const raw = localStorage.getItem(key);
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function readLocations(): Array<{ id: string; name: string }> {
  const stored = readJson<InventoryLocationDto[]>(
    'FREDS_POS_LOCATIONS',
    defaultLocationRows()
  );
  return withSystemLocations(stored.length > 0 ? stored : defaultLocationRows());
}

function knownLocation(locationId: string): { id: string; name: string } {
  const id = resolveLocationId(locationId);
  const found = readLocations().find((location) => location.id === id);
  if (!found) throw new BusinessError('LOCATION_NOT_FOUND', '找不到庫存地點');
  return found;
}

async function loginStore(): Promise<StoreDto | null> {
  const { useSessionStore } = await import('@/store/sessionStore');
  const name = useSessionStore.getState().storeName ?? '';
  return loginStoreFrom(getStoredStores(), name);
}

/** 跟後端一樣：有帶 storeName 就看那間門市（找不到 404 STORE_NOT_FOUND），否則看登入門市。 */
async function contextStore(storeName?: string): Promise<StoreDto | null> {
  const name = storeName?.trim();
  if (!name) return loginStore();
  const found = getStoredStores().find((store) => store.name === name);
  if (!found) throw new BusinessError('STORE_NOT_FOUND', '找不到門市');
  return found;
}

async function presentAll(products: Product[], storeName?: string): Promise<Product[]> {
  const store = await contextStore(storeName);
  const listed = store ? listedProductIds(store.name) : new Set<string>();
  return products.map((product) => ({
    ...withStoreQuantities(product, store),
    soldInLoginStore: soldInStore(store, product.id, listed),
  }));
}

/** 跟後端 GET /products 一樣：list 門市只列清單商品；allProducts 任何人都可以帶。 */
async function scopedProducts(products: Product[], scope: ProductStoreScope = {}): Promise<Product[]> {
  const store = await contextStore(scope.storeName);
  if (scope.allProducts || !store || storeProductScope(store) !== 'list') return products;
  const listed = listedProductIds(store.name);
  return products.filter((product) => listed.has(product.id));
}

function requireProduct(products: Product[], productId: string): number {
  const idx = products.findIndex((product) => product.id === productId);
  if (idx === -1) throw new BusinessError('PRODUCT_NOT_FOUND', '找不到指定商品');
  return idx;
}

async function operatorName(): Promise<string> {
  const { useSessionStore } = await import('@/store/sessionStore');
  return useSessionStore.getState().cashierName || '店長 Fred';
}

function writeMovement(movement: InventoryMovement): void {
  const current = readJson<InventoryMovement[]>(MOVEMENTS_STORAGE_KEY, []);
  localStorage.setItem(MOVEMENTS_STORAGE_KEY, JSON.stringify([movement, ...current]));
}

async function matchingProducts(params: ProductSearchParams): Promise<Product[]> {
  const products = await presentAll(await scopedProducts(getProducts(), params), params.storeName);
  const keyword = params.keyword?.trim() ?? '';

  const status = params.status ?? 'active';
  return products.filter((product) => {
    if (status !== 'all' && isDelistedProduct(product) !== (status === 'deleted')) return false;
    if (keyword) {
      const matchesSku = isSkuMatch(keyword, product.sku, product.barcode);
      const matchesName = product.name.toLowerCase().includes(keyword.toLowerCase());
      const matchesBrand = product.brand.toLowerCase().includes(keyword.toLowerCase());
      if (!matchesSku && !matchesName && !matchesBrand) return false;
    }
    if (params.scale && params.scale !== 'ALL' && product.scale !== params.scale) return false;
    if (params.brand && params.brand !== 'ALL' && product.brand !== params.brand) return false;
    if (params.inInventoryOnly && product.totalInventory <= 0) return false;
    return matchesStockFilters(product, params);
  });
}

export class MockProductService implements IProductService {
  async searchProductPage(params: ProductPageParams): Promise<ProductPage> {
    await simulateDelay();
    const all = (await matchingProducts(params)).sort((a, b) => a.sku.localeCompare(b.sku));
    const start = (params.page - 1) * params.pageSize;
    return {
      items: all.slice(start, start + params.pageSize),
      page: params.page,
      pageSize: params.pageSize,
      total: all.length,
    };
  }

  async getProductsByBarcode(barcode: string, options?: ProductStoreScope): Promise<Product[]> {
    const code = barcode.trim();
    if (!code) return [];
    await simulateDelay();
    return presentAll(
      await scopedProducts(
        getProducts().filter((product) => product.barcode === code && !isDelistedProduct(product)),
        options
      ),
      options?.storeName
    );
  }

  async getProductById(id: string): Promise<Product | null> {
    await simulateDelay();
    const found = getProducts().find((product) => product.id === id);
    if (!found) return null;
    return (await presentAll([found]))[0];
  }

  async checkProductAvailability(id: string): Promise<CartProductAvailability> {
    const product = await this.getProductById(id);
    if (!product) return 'missing';
    return productAvailability(product);
  }

  async listBrands(): Promise<string[]> {
    await simulateDelay();
    const brands = new Set(
      getProducts()
        .filter((product) => product.status !== 'deleted')
        .map((product) => (product.brand ?? '').trim())
        .filter(Boolean)
    );
    return [...brands].sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' }));
  }

  async createProduct(product: CreateProductRequest): Promise<Product> {
    await simulateDelay();
    const products = getProducts();
    const normalized = normalizeSku(product.sku);
    const exists = products.some(
      (item) => item.normalizedSku === normalized || item.sku.toLowerCase() === product.sku.trim().toLowerCase()
    );
    if (exists) throw new BusinessError('PRODUCT_SKU_DUPLICATE', '貨號已存在');

    const created: Product = {
      ...product,
      id: `prod-${Date.now()}`,
      normalizedSku: normalized,
      inventories: [],
      totalInventory: 0,
      loginStoreQuantity: null,
      loginStoreReturnedQuantity: null,
      createdAt: new Date().toISOString(),
      createdBy: await operatorName(),
      updatedAt: new Date().toISOString(),
      updatedBy: await operatorName(),
    };
    setProducts([...products, created]);
    // 在 list 門市登入時建立的商品，加入該門市清單；不會加入其他 list 門市。
    const store = await loginStore();
    if (store && storeProductScope(store) === 'list') {
      addListedProducts(store.name, [created.id], await operatorName());
    }
    return (await presentAll([created]))[0];
  }

  async updateProduct(id: string, updates: UpdateProductRequest): Promise<Product> {
    await simulateDelay();
    const products = getProducts();
    const idx = requireProduct(products, id);
    const orig = products[idx];

    if (updates.sku && updates.sku.trim() !== orig.sku) {
      const nextNormalized = normalizeSku(updates.sku);
      const duplicate = products.some(
        (product) =>
          product.id !== id &&
          (product.normalizedSku === nextNormalized || product.sku.toLowerCase() === updates.sku!.trim().toLowerCase())
      );
      if (duplicate) throw new BusinessError('PRODUCT_SKU_DUPLICATE', '貨號已存在');
    }

    const updated: Product = {
      ...orig,
      ...updates,
      ...(updates.status ? { deleted: updates.status === 'deleted' } : {}),
      sku: updates.sku ? updates.sku.trim() : orig.sku,
      normalizedSku: updates.sku ? normalizeSku(updates.sku) : orig.normalizedSku,
      inventories: orig.inventories,
      totalInventory: orig.inventories.reduce((sum, row) => sum + row.quantity, 0),
      updatedAt: new Date().toISOString(),
      updatedBy: await operatorName(),
    };
    const next = [...products];
    next[idx] = updated;
    setProducts(next);
    return (await presentAll([updated]))[0];
  }

  async transferStock(request: InventoryTransferRequest): Promise<boolean> {
    await simulateDelay();
    const from = knownLocation(request.fromLocation);
    const to = knownLocation(request.toLocation);
    if (from.id === to.id) throw new BusinessError('INVALID_LOCATION_TRANSFER', '調出與調入地點不可相同');
    if (!Number.isInteger(request.quantity) || request.quantity < 1) {
      throw new BusinessError('INVALID_LOCATION_TRANSFER', '調撥數量至少為 1');
    }

    const products = getProducts();
    const idx = requireProduct(products, request.productId);
    if (quantityAt(products[idx], from.id) < request.quantity) {
      throw new BusinessError('INSUFFICIENT_INVENTORY', '調出地點庫存不足');
    }

    const locations = readLocations();
    let next = addQuantity(products[idx], from.id, -request.quantity, locations);
    next = addQuantity(next, to.id, request.quantity, locations);
    const copy = [...products];
    copy[idx] = next;
    setProducts(copy);

    const sourceId = `trf-${Date.now()}`;
    const operator = await operatorName();
    const createdAt = new Date().toISOString();
    const cleanedReason = request.reason?.trim() || undefined;
    writeMovement({
      id: `${sourceId}-out`,
      type: 'transfer_out',
      productId: request.productId,
      sku: next.sku,
      name: next.name,
      locationId: from.id,
      locationName: from.name,
      quantityDelta: -request.quantity,
      quantityAfter: quantityAt(next, from.id),
      reason: cleanedReason,
      sourceType: 'transfer',
      sourceId,
      seq: 0,
      operatorName: operator,
      createdAt,
    });
    writeMovement({
      id: `${sourceId}-in`,
      type: 'transfer_in',
      productId: request.productId,
      sku: next.sku,
      name: next.name,
      locationId: to.id,
      locationName: to.name,
      quantityDelta: request.quantity,
      quantityAfter: quantityAt(next, to.id),
      reason: cleanedReason,
      sourceType: 'transfer',
      sourceId,
      seq: 1,
      operatorName: operator,
      createdAt,
    });
    return true;
  }

  async moveAllStock(request: MoveAllInventoryRequest): Promise<boolean> {
    await simulateDelay();
    const from = knownLocation(request.fromLocation);
    const to = knownLocation(request.toLocation);
    if (from.id === to.id) throw new BusinessError('INVALID_LOCATION_TRANSFER', '調出與調入地點不可相同');

    const locations = readLocations();
    const products = getProducts();
    const sourceId = `trf-${Date.now()}`;
    const operator = await operatorName();
    const createdAt = new Date().toISOString();
    const cleanedReason = request.reason?.trim() || undefined;
    let seq = 0;
    const next = products.map((product) => {
      const moved = quantityAt(product, from.id);
      if (moved === 0) return product;
      let updated = setQuantity(product, from.id, 0, locations);
      updated = addQuantity(updated, to.id, moved, locations);
      writeMovement({
        id: `${sourceId}-${product.id}-out`,
        type: 'transfer_out',
        productId: product.id,
        sku: product.sku,
        name: product.name,
        locationId: from.id,
        locationName: from.name,
        quantityDelta: -moved,
        quantityAfter: 0,
        reason: cleanedReason,
        sourceType: 'transfer',
        sourceId,
        seq: seq++,
        operatorName: operator,
        createdAt,
      });
      writeMovement({
        id: `${sourceId}-${product.id}-in`,
        type: 'transfer_in',
        productId: product.id,
        sku: product.sku,
        name: product.name,
        locationId: to.id,
        locationName: to.name,
        quantityDelta: moved,
        quantityAfter: quantityAt(updated, to.id),
        reason: cleanedReason,
        sourceType: 'transfer',
        sourceId,
        seq: seq++,
        operatorName: operator,
        createdAt,
      });
      return updated;
    });
    setProducts(next);
    return true;
  }

  async adjustStock(request: InventoryAdjustRequest): Promise<boolean> {
    await simulateDelay();
    if (!request.reason?.trim()) throw new BusinessError('INVALID_LOCATION_TRANSFER', '調整原因不可空白');
    const location = knownLocation(request.location);
    const products = getProducts();
    const idx = requireProduct(products, request.productId);
    const oldQty = quantityAt(products[idx], location.id);
    const updated = setQuantity(products[idx], location.id, request.newQuantity, readLocations());
    const copy = [...products];
    copy[idx] = updated;
    setProducts(copy);
    const sourceId = `adj-${Date.now()}`;
    writeMovement({
      id: `${sourceId}-0`,
      type: 'adjust',
      productId: request.productId,
      sku: updated.sku,
      name: updated.name,
      locationId: location.id,
      locationName: location.name,
      quantityDelta: request.newQuantity - oldQty,
      quantityAfter: request.newQuantity,
      reason: request.reason.trim(),
      sourceType: 'adjustment',
      sourceId,
      seq: 0,
      operatorName: await operatorName(),
      createdAt: new Date().toISOString(),
    });
    return true;
  }

  async batchAdjustStock(request: BatchInventoryAdjustRequest): Promise<boolean> {
    await simulateDelay();
    // 與後端相同：異動原因選填，空白視為沒填。
    const note = request.note?.trim() || undefined;

    const locations = readLocations();
    const products = getProducts();
    const next = products.map((product) => ({ ...product, inventories: product.inventories.map((row) => ({ ...row })) }));
    const operator = await operatorName();
    const timestamp = new Date().toISOString();
    const sourceId = `adj-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    let seq = 0;

    for (const item of request.adjustments) {
      const idx = next.findIndex((product) => product.id === item.productId);
      if (idx === -1) continue;
      let current = next[idx];
      for (const change of item.changes) {
        const location = knownLocation(change.location);
        const oldQty = quantityAt(current, location.id);
        current = setQuantity(current, location.id, change.newQty, locations);
        writeMovement({
          id: `${sourceId}-${seq}`,
          type: 'adjust',
          productId: item.productId,
          sku: current.sku,
          name: current.name,
          locationId: location.id,
          locationName: location.name,
          quantityDelta: change.newQty - oldQty,
          quantityAfter: change.newQty,
          reason: note,
          sourceType: 'adjustment',
          sourceId,
          seq: seq++,
          operatorName: operator,
          createdAt: timestamp,
        });
      }
      next[idx] = current;
    }

    setProducts(next);
    return true;
  }

  async createReceipt(request: CreateInventoryReceiptRequest): Promise<InventoryReceipt> {
    await simulateDelay();
    const location = knownLocation(request.locationId);
    if (!request.items?.length) throw new BusinessError('PRODUCT_NOT_FOUND', '進貨明細不可空白');

    const merged = new Map<string, number>();
    for (const line of request.items) {
      if (!Number.isInteger(line.quantity) || line.quantity < 1) {
        throw new BusinessError('INVALID_LOCATION_TRANSFER', '進貨數量至少為 1');
      }
      merged.set(line.productId, (merged.get(line.productId) ?? 0) + line.quantity);
    }

    const products = getProducts();
    const locations = readLocations();
    const operator = await operatorName();
    const createdAt = new Date().toISOString();
    const receiptId = `rcv-${Date.now()}`;
    const cleanedNote = request.note?.trim() || undefined;
    const cleanedSupplier = request.supplier?.trim() || undefined;
    const items: InventoryReceipt['items'] = [];
    const next = products.map((product) => ({ ...product, inventories: product.inventories.map((row) => ({ ...row })) }));
    let seq = 0;

    for (const [productId, quantity] of merged) {
      const idx = requireProduct(next, productId);
      const updated = addQuantity(next[idx], location.id, quantity, locations);
      next[idx] = updated;
      items.push({
        productId,
        sku: updated.sku,
        name: updated.name,
        quantity,
      });
      writeMovement({
        id: `${receiptId}-${productId}`,
        type: 'receipt',
        productId,
        sku: updated.sku,
        name: updated.name,
        locationId: location.id,
        locationName: location.name,
        quantityDelta: quantity,
        quantityAfter: quantityAt(updated, location.id),
        reason: cleanedNote,
        sourceType: 'receipt',
        sourceId: receiptId,
        seq: seq++,
        operatorName: operator,
        createdAt,
      });
    }

    setProducts(next);
    const receipt: InventoryReceipt = {
      id: receiptId,
      locationId: location.id,
      locationName: location.name,
      supplier: cleanedSupplier,
      note: cleanedNote,
      operatorName: operator,
      createdAt,
      items,
      totalQuantity: items.reduce((sum, item) => sum + item.quantity, 0),
    };
    const receipts = readJson<InventoryReceipt[]>(RECEIPTS_STORAGE_KEY, []);
    localStorage.setItem(RECEIPTS_STORAGE_KEY, JSON.stringify([receipt, ...receipts]));
    return receipt;
  }

  async searchInventoryLogs(query: InventoryLogQuery = {}): Promise<InventoryLogPage> {
    await simulateDelay();
    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? 20;

    let storeLocIds: Set<string> | null = null;
    const storeName = query.storeName?.trim() ?? '';
    if (storeName) {
      const store = getStoredStores().find((row) => row.name === storeName);
      if (!store) throw new BusinessError('STORE_NOT_FOUND', '找不到門市');
      storeLocIds = new Set(
        [
          store.inventoryLocationId,
          store.returnedInventoryLocationId,
          store.preorderInventoryLocationId,
        ].filter((id): id is string => Boolean(id))
      );
    }

    const filterLocId = query.locationId?.trim() ? resolveLocationId(query.locationId.trim()) : '';
    const filterProdId = query.productId?.trim() ?? '';
    const kw = query.keyword?.trim().toLowerCase() ?? '';
    const startMs = query.startDate ? Date.parse(query.startDate) : NaN;
    const endMs = query.endDate ? Date.parse(query.endDate) : NaN;

    const allMovements = readJson<InventoryMovement[]>(MOVEMENTS_STORAGE_KEY, []);
    const locations = readLocations();
    const productsMap = new Map(getProducts().map((p) => [p.id, p]));
    const receiptsMap = new Map(readJson<InventoryReceipt[]>(RECEIPTS_STORAGE_KEY, []).map((r) => [r.id, r]));
    const ordersMap = new Map(getOrders().map((o) => [o.id, o]));

    const inferSourceType = (mov: InventoryMovement): InventoryLogSourceType => {
      if (mov.sourceType) return mov.sourceType;
      if (mov.type === 'receipt' || mov.sourceId.startsWith('rcp-') || mov.sourceId.startsWith('rcv-')) return 'receipt';
      if (mov.type === 'transfer_out' || mov.type === 'transfer_in' || mov.sourceId.startsWith('trf-')) return 'transfer';
      if (mov.type === 'sale' || mov.type === 'return_restock' || mov.sourceId.startsWith('so-') || mov.sourceId.startsWith('ord-')) {
        return 'checkout_order';
      }
      return 'adjustment';
    };

    const grouped = new Map<string, { sourceType: InventoryLogSourceType; sourceId: string; movs: InventoryMovement[] }>();
    for (const mov of allMovements) {
      const sourceType = inferSourceType(mov);
      const key = `${sourceType}:${mov.sourceId}`;
      const existing = grouped.get(key);
      if (existing) {
        existing.movs.push(mov);
      } else {
        grouped.set(key, { sourceType, sourceId: mov.sourceId, movs: [mov] });
      }
    }

    const logs: InventoryLog[] = [];
    for (const { sourceType, sourceId, movs } of grouped.values()) {
      const category: InventoryLogCategory =
        sourceType === 'receipt'
          ? 'receipt'
          : sourceType === 'checkout_order'
            ? 'checkout'
            : sourceType === 'import'
              ? 'import'
              : 'adjustment';

      if (query.category && query.category !== 'all' && category !== query.category) continue;
      if ((!query.category || query.category === 'all') && query.includeCheckout === false && category === 'checkout') continue;
      if (storeLocIds && !movs.some((m) => storeLocIds!.has(resolveLocationId(m.locationId)))) continue;
      if (filterLocId && !movs.some((m) => resolveLocationId(m.locationId) === filterLocId)) continue;
      if (filterProdId && !movs.some((m) => m.productId === filterProdId)) continue;

      const sortedMovs = [...movs].sort((a, b) => (a.seq ?? 0) - (b.seq ?? 0) || a.createdAt.localeCompare(b.createdAt));
      const receipt = sourceType === 'receipt' ? receiptsMap.get(sourceId) : undefined;
      const order = sourceType === 'checkout_order' ? ordersMap.get(sourceId) : undefined;
      const createdAt = receipt?.createdAt ?? order?.createdAt ?? sortedMovs[0].createdAt;
      const createdMs = Date.parse(createdAt);

      if (!Number.isNaN(startMs) && createdMs < startMs) continue;
      if (!Number.isNaN(endMs) && createdMs >= endMs) continue;
      // 營業日固定台北（含起訖兩天）。
      if (query.startBusinessDate || query.endBusinessDate) {
        const day = taipeiDate(createdAt);
        if (query.startBusinessDate && day < query.startBusinessDate) continue;
        if (query.endBusinessDate && day > query.endBusinessDate) continue;
      }

      const byProduct = new Map<string, Map<string, InventoryMovement[]>>();
      for (const m of sortedMovs) {
        const locId = resolveLocationId(m.locationId);
        let prodLocs = byProduct.get(m.productId);
        if (!prodLocs) {
          prodLocs = new Map();
          byProduct.set(m.productId, prodLocs);
        }
        const arr = prodLocs.get(locId) ?? [];
        arr.push(m);
        prodLocs.set(locId, arr);
      }

      const items: InventoryItemAdjustment[] = [];
      for (const [productId, prodLocs] of byProduct) {
        const product = productsMap.get(productId);
        const firstMov = prodLocs.values().next().value![0];
        const changes: InventoryLocationChange[] = [];
        for (const [locId, locMovs] of prodLocs) {
          const first = locMovs[0];
          const last = locMovs[locMovs.length - 1];
          const oldQty = first.quantityAfter - first.quantityDelta;
          const newQty = last.quantityAfter;
          const diff = locMovs.reduce((sum, x) => sum + x.quantityDelta, 0);
          const locationName = resolveLocationDisplayName(locId, locations, last.locationName);
          changes.push({ location: locId, locationName, oldQty, newQty, diff });
        }

        let summaryText = '';
        if (changes.length === 2 && changes[0].diff + changes[1].diff === 0 && changes[0].diff !== 0) {
          const fromLoc = changes.find((c) => c.diff < 0);
          const toLoc = changes.find((c) => c.diff > 0);
          summaryText =
            fromLoc && toLoc
              ? `${fromLoc.locationName} ➔ ${toLoc.locationName} 調撥 ${toLoc.diff} 台`
              : changes.map((c) => `${c.locationName} ${c.oldQty} → ${c.newQty}`).join('、');
        } else if (changes.length === 1) {
          const c = changes[0];
          summaryText = `${c.locationName} ${c.oldQty} → ${c.newQty} (${c.diff > 0 ? `+${c.diff}` : c.diff})`;
        } else {
          summaryText = changes.map((c) => `${c.locationName} ${c.oldQty} → ${c.newQty}`).join('、');
        }

        items.push({
          productId,
          sku: product?.sku ?? firstMov.sku ?? '',
          barcode: product?.barcode,
          name: product?.name ?? firstMov.name ?? '',
          brand: product?.brand ?? '',
          changes,
          summaryText,
        });
      }

      const movReasons = Array.from(new Set(sortedMovs.map((m) => m.reason?.trim()).filter(Boolean))) as string[];
      const movNote = movReasons.length > 0 ? movReasons.join('、') : null;
      const note = (receipt?.note?.trim() || order?.note?.trim() || movNote) ?? null;
      const supplier = receipt?.supplier?.trim() || null;
      const orderNumber = order?.orderNumber ?? null;
      const branchName = order?.branchName ?? null;
      const operator = sortedMovs[0].operatorName;

      if (kw) {
        const haystacks = [
          sourceId,
          operator,
          note ?? '',
          supplier ?? '',
          orderNumber ?? '',
          branchName ?? '',
          ...items.flatMap((it) => [
            it.sku,
            normalizeSku(it.sku),
            it.barcode ?? '',
            it.name,
            it.brand,
            ...it.changes.map((c) => c.locationName),
          ]),
        ];
        const normKw = normalizeSku(kw);
        const hit = haystacks.some(
          (text) => text.toLowerCase().includes(kw) || (normKw.length > 0 && text.toUpperCase().includes(normKw))
        );
        if (!hit) continue;
      }

      logs.push({
        id: sourceId,
        category,
        sourceType,
        createdAt,
        operatorName: operator,
        totalQtyChange: sortedMovs.reduce((sum, m) => sum + m.quantityDelta, 0),
        note,
        orderNumber,
        branchName,
        supplier,
        items,
      });
    }

    logs.sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id));
    const start = (page - 1) * pageSize;
    return {
      items: logs.slice(start, start + pageSize),
      page,
      pageSize,
      total: logs.length,
    };
  }
}
