# 02 - 領域模型與模型車 Mock 資料集規範

> **目標**：規範 Fred's POS 專用的 TypeScript 領域模型（符合 DDD Aggregate / Entity）以及專門為模型車實體門市量身定制的逼真示範資料集。

---

## 1. 領域模型 TypeScript 型別定義 (`src/types/`)

### 1.1 商品實體 (`src/types/product.ts`)

```typescript
export type ModelScale = '1:18' | '1:43' | '1:64' | '1:24' | '1:12' | '配件周邊';

export type StockLocation = 'store' | 'warehouse' | 'company' | 'other';

export type ProductStatus = 'active' | 'deleted';

export interface LocationStock {
  location: StockLocation;
  locationName: string; // '門市現貨' | '後方倉庫' | '公司調度' | '其他'
  quantity: number;
}

export interface Product {
  id: string;
  sku: string;               // 貨號 (例如: AA-79121, SP-S7682)
  normalizedSku: string;     // 去 dash 貨號 (例如: AA79121，用於比對)
  barcode: string;           // 國際條碼 (例如: 4534530079121)
  brand: string;             // 品牌/廠牌 (例如: AutoArt, Spark, Inno64, TLV)
  name: string;              // 品名/車型 (例如: Nissan Skyline GT-R R34 V-Spec II)
  scale: ModelScale;         // 比例
  material?: string;         // 材質 (合金 Diecast / 樹脂 Resin)
  color?: string;            // 塗裝顏色 (例如: Bayside Blue)
  imageUrl?: string;         // 商品縮圖 (庫存表與 Autocomplete 卡片顯示；無圖時顯示比例徽章佔位)
  listPrice: number;         // 門市定價
  vipPrice?: number;         // 會員專屬優惠價
  stocks: LocationStock[];   // 各地點庫存明細
  totalStock: number;        // 現貨總庫存
  note?: string;             // 備註說明
  status: ProductStatus;     // 軟刪除狀態。active 在架上；deleted 已隱藏，列不刪除
}

export interface ProductSearchParams {
  keyword?: string;          // 關鍵字 (貨號/條碼/品名)
  scale?: ModelScale | 'ALL';
  brand?: string | 'ALL';
  inStockOnly?: boolean;     // 僅顯示有現貨
}
```

### 1.2 庫存調撥型別 (`src/types/inventory.ts`)

```typescript
import { StockLocation } from './product';

/** 跨據點庫存調撥請求 */
export interface InventoryTransferRequest {
  productId: string;
  fromLocation: StockLocation;
  toLocation: StockLocation;
  quantity: number;
  reason?: string;           // 調撥原因備註
  operatorId?: string;       // 操作店員 ID
}

/** 手動調整庫存請求 */
export interface StockAdjustRequest {
  productId: string;
  location: StockLocation;
  newQuantity: number;
  reason: string;
}

export interface StockLocationChange {
  location: StockLocation;
  locationName: string;
  oldQty: number;
  newQty: number;
  diff: number;
}

export interface StockItemAdjustment {
  productId: string;
  sku: string;
  name: string;
  brand: string;
  changes: StockLocationChange[];
  summaryText: string;
}

export interface BatchStockAdjustRequest {
  adjustments: StockItemAdjustment[];
  operatorName: string;
  timestamp: string;
  note?: string;
}

export interface StockAdjustmentLog {
  id: string;
  timestamp: string;
  operatorName: string;
  items: StockItemAdjustment[];
  totalQtyChange: number;
  note?: string;
}
```


### 1.3 結帳單實體 (`src/types/checkout.ts`)

```typescript
// 與 src/types/checkout.ts 相同的 7 種。結帳彈窗分兩排：
// 門市：cash | bank_transfer_ctbc | bank_transfer_ubot | credit_card_physical | line_pay
// 官網：cod | credit_card_online
// 舊資料的 credit_card / bank_transfer 已由後端 migration 轉成 credit_card_physical / bank_transfer_ctbc，新單不接受舊名稱。
export type PaymentMethodType =
  | 'cash'
  | 'bank_transfer_ctbc'
  | 'bank_transfer_ubot'
  | 'credit_card_physical'
  | 'credit_card_online'
  | 'line_pay'
  | 'cod';

export interface PaymentTender {
  type: PaymentMethodType;
  name: string;            // '現金' | '轉帳(中信)' | '轉帳(聯邦)' | '信用卡' | '官網刷卡' | 'LINE Pay' | '貨到付款'（退款單加「退款」字尾）
  amount: number;          // 支付金額
  transactionRef?: string; // 信用卡末四碼 / 轉帳末五碼
}

export interface InvoiceInfo {
  type: 'none' | 'carrier' | 'tax_id' | 'paper';
  carrierCode?: string;    // 手機載具條碼 (例: /ABC+123)
  taxId?: string;          // 統一編號 (8 碼)
  buyerTitle?: string;     // 發票抬頭 (例: 極速模型工作室)
}

export interface CheckoutOrderItem {
  productId: string;
  sku: string;
  name: string;
  scale: ModelScale;
  originalPrice: number;   // 原牌價
  unitPrice: number;       // 實際成交單價
  isManualPrice: boolean;  // 是否為店員手動改價
  priceDiffReason?: string;
  quantity: number;        // 銷售數量 (負數代表瑕疵退換貨)
  subtotal: number;        // unitPrice * quantity (後端權威計算)
  returnedQuantity?: number; // 累計已退貨數量 (供售後退貨可退上限校驗)
  originalOrderId?: string; // 關聯原銷售單號 (若為退換貨)
  originalOrderItemId?: string;
  preorderPickup?: boolean; // 預購取貨：這一列從門市的預購保留地點扣（只在銷售列）
  restock?: boolean;       // true/省略：回補正常貨；false：進退貨庫存點
  returnReason?: string;
}

export type OrderStatus = 'completed' | 'partially_refunded' | 'refunded';

export interface CheckoutOrder {
  id: string;
  orderNumber: string;     // 結帳單號 (例如: SO-20260830-0088)
  cashierId: string;
  cashierName: string;
  status: OrderStatus;     // 訂單狀態 (完成 / 部分退款 / 全額退款)
  customerId?: string;
  customerName?: string;
  customerPhone?: string;
  items: CheckoutOrderItem[];
  itemsSubtotal: number;
  discountAmount: number;  // 優惠折抵
  shippingFee: number;     // 運費 (若寄送)
  totalAmount: number;     // 應收總額
  payments: PaymentTender[]; // 結帳只選一種付款方式（陣列只有一筆）；可於日報表事後更改，見 paymentChanges
  invoice: InvoiceInfo;
  earnedPoints: number;    // 本次新增點數
  usedPoints: number;      // 本次折抵點數
  note?: string;
  createdAt: string;
}

export interface CreateOrderItemPayload {
  productId: string;
  quantity: number;        // 購買為正數，退換貨為負數
  unitPrice?: number;      // 店員設定之單價 (後端校驗或依改價原因記錄)
  isManualPrice?: boolean;
  priceDiffReason?: string;
  originalOrderId?: string; // 退換貨時必填
  originalOrderItemId?: string; // 退換貨時必填
  preorderPickup?: boolean; // 預購取貨：改扣登入門市的預購保留地點；退貨列不可用
  restock?: boolean;       // 預設 true：加回門市現貨；false：加到退貨庫存點
  returnReason?: string;
}

export interface CreateOrderPayload {
  customerId?: string;
  usedPoints?: number;     // 欲折抵的會員點數
  items: CreateOrderItemPayload[];
  shippingFee: number;
  payments: PaymentTender[];
  invoice: InvoiceInfo;
  note?: string;
}

export interface OrderSearchParams {
  customerId?: string;
  orderNumber?: string;
  productId?: string;
  keyword?: string;
  startDate?: string;
  endDate?: string;
  businessDate?: string; // 台北營業日 YYYY-MM-DD
  status?: OrderStatus | 'all';
}

export interface CheckoutReceipt {
  order: CheckoutOrder;
}
```

### 1.4 客戶會員實體 (`src/types/customer.ts`)

```typescript
export type VipTier = 'regular' | 'silver' | 'gold' | 'platinum';

export interface Customer {
  id: string;
  name: string;
  phone: string;
  email?: string;
  vipTier: VipTier;
  vipTierName: string;     // '一般會員' | '銀卡' | '金卡 (95折)' | '白金黑卡 (9折)'
  rewardPoints: number;    // 點數餘額
  totalSpent: number;      // 累積消費總額
  note?: string;
  createdAt: string;
}
```

---

### 1.5 門市商品清單 (`src/types/system.ts`、`src/types/product.ts`)

```typescript
/** 'all'：販售全部商品（預設，舊門市不變）；'list'：只販售清單內商品 */
export type StoreProductScope = 'all' | 'list';

export interface StoreDto {
  // ...既有欄位
  productScope?: StoreProductScope; // 舊後端沒有這個欄位時視為 'all'（storeProductScope()）
}

export interface StoreProductItem {
  productId: string; sku: string; barcode?: string | null; brand?: string | null;
  name: string; listPrice: number; inList: boolean;
}

export interface StoreProductPage {
  storeName: string; productScope: StoreProductScope;
  listedTotal: number; // 清單內未刪除商品數
  items: StoreProductItem[]; page: number; pageSize: number; total: number;
}

/** 勾選畫面按「存檔」一次送出；同一商品不能同時出現在 add 與 remove。 */
export interface StoreProductBatchRequest { add: string[]; remove: string[]; }

export interface StoreProductChangeResult {
  storeName: string; productScope: StoreProductScope;
  changed: number; added?: number; removed?: number; listedTotal: number;
}

// Product 新增：
//   soldInLoginStore?: boolean | null
//   登入門市是否販售此商品；null 表示沒有登入門市（管理員）或門市販售全部。
//   只有明確 false 才算未販售（舊後端缺欄位時當作有販售）。
// CartProductAvailability 新增 'notInStore'。
```

---

## 2. 模型車專屬 Mock 資料集種子 (`src/services/mock/mockDataSeed.ts`)

為了讓業主審查時有真實門市的操作體驗，預置以下高品質模型車資料：

為了讓業主審查時有真實門市的操作體驗，預置 **18 筆**高品質模型車資料，涵蓋各比例、零庫存、僅倉庫有貨等情境。商品縮圖使用 `imageUrl` 欄位；若無圖片資源，UI 以比例徽章佔位。

### 2.1 商品資料庫 (含 1:18, 1:43, 1:64 等知名廠牌)

```typescript
export const INITIAL_PRODUCTS: Product[] = [
  {
    id: 'prod-001',
    sku: 'AA-79121',
    normalizedSku: 'AA79121',
    barcode: '4534530079121',
    brand: 'AutoArt',
    name: 'Nissan Skyline GT-R (R34) V-Spec II 灣岸藍',
    scale: '1:18',
    material: '全開合金 (Composite Diecast)',
    color: 'Bayside Blue',
    imageUrl: '/images/products/prod-001.webp',
    listPrice: 7200,
    vipPrice: 6840,
    stocks: [
      { location: 'store', locationName: '門市現貨', quantity: 2 },
      { location: 'warehouse', locationName: '後方倉庫', quantity: 5 },
      { location: 'company', locationName: '公司總倉', quantity: 10 },
      { location: 'other', locationName: '調度暫存', quantity: 0 }
    ],
    totalStock: 17,
    status: 'active',
    note: '熱銷神物，門市架上陳列 1 台',
  },
  {
    id: 'prod-002',
    sku: 'SP-S7682',
    normalizedSku: 'SPS7682',
    barcode: '9580006976826',
    brand: 'Spark',
    name: 'Porsche 911 GT3 R #911 Manthey EMA 2024 紐柏林冠軍',
    scale: '1:43',
    material: '樹脂模型 (Resin)',
    color: 'Grello 黃綠塗裝',
    imageUrl: '/images/products/prod-002.webp',
    listPrice: 2850,
    vipPrice: 2700,
    stocks: [
      { location: 'store', locationName: '門市現貨', quantity: 1 },
      { location: 'warehouse', locationName: '後方倉庫', quantity: 2 },
      { location: 'company', locationName: '公司總倉', quantity: 4 },
      { location: 'other', locationName: '調度暫存', quantity: 0 }
    ],
    totalStock: 7,
    status: 'active',
    note: '精緻水貼細節，限量附壓克力展示盒',
  },
  {
    id: 'prod-003',
    sku: 'INNO-64-FD2-W',
    normalizedSku: 'INNO64FD2W',
    barcode: '4897070184421',
    brand: 'Inno64',
    name: 'Honda Civic Type-R (FD2) 冠軍白 碳纖引擎蓋特仕版',
    scale: '1:64',
    material: '合金壓鑄',
    color: 'Championship White',
    imageUrl: '/images/products/prod-003.webp',
    listPrice: 650,
    vipPrice: 620,
    stocks: [
      { location: 'store', locationName: '門市現貨', quantity: 6 },
      { location: 'warehouse', locationName: '後方倉庫', quantity: 12 },
      { location: 'company', locationName: '公司總倉', quantity: 24 },
      { location: 'other', locationName: '調度暫存', quantity: 0 }
    ],
    totalStock: 42,
    status: 'active',
    note: '附備用輪圈與水貼紙',
  },
  {
    id: 'prod-004',
    sku: 'TLV-N234a',
    normalizedSku: 'TLVN234A',
    barcode: '4543736315248',
    brand: 'Tomica Limited Vintage',
    name: 'Mazda RX-7 Type RS (FD3S) 1999 經典雲母藍',
    scale: '1:64',
    material: '合金壓鑄',
    color: 'Innocent Blue Mica',
    imageUrl: '/images/products/prod-004.webp',
    listPrice: 880,
    vipPrice: 830,
    stocks: [
      { location: 'store', locationName: '門市現貨', quantity: 3 },
      { location: 'warehouse', locationName: '後方倉庫', quantity: 0 },
      { location: 'company', locationName: '公司總倉', quantity: 8 },
      { location: 'other', locationName: '調度暫存', quantity: 0 }
    ],
    totalStock: 11,
    status: 'active',
    note: 'TLV 玩家必備款',
  },
  {
    id: 'prod-005',
    sku: 'MC-155021020',
    normalizedSku: 'MC155021020',
    barcode: '4012138166547',
    brand: 'Minichamps',
    name: 'BMW M3 (E30) 1987 競技黑',
    scale: '1:18',
    material: '合金開門版',
    color: 'Diamantschwarz Metallic',
    imageUrl: '/images/products/prod-005.webp',
    listPrice: 5400,
    vipPrice: 5130,
    stocks: [
      { location: 'store', locationName: '門市現貨', quantity: 0 },
      { location: 'warehouse', locationName: '後方倉庫', quantity: 1 },
      { location: 'company', locationName: '公司總倉', quantity: 3 },
      { location: 'other', locationName: '調度暫存', quantity: 0 }
    ],
    totalStock: 4,
    status: 'active',
    note: '門市現貨已售罄，需從倉庫調撥',
  },
  {
    id: 'prod-006',
    sku: 'MGT-00555',
    normalizedSku: 'MGT00555',
    barcode: '4892442005551',
    brand: 'Mini GT',
    name: 'Nissan GT-R NISMO GT3 #23 2024 富士速彈',
    scale: '1:64',
    material: '合金壓鑄',
    color: 'Ultimate Metal Silver',
    imageUrl: '/images/products/prod-006.webp',
    listPrice: 580,
    vipPrice: 550,
    stocks: [
      { location: 'store', locationName: '門市現貨', quantity: 4 },
      { location: 'warehouse', locationName: '後方倉庫', quantity: 8 },
      { location: 'company', locationName: '公司總倉', quantity: 0 },
      { location: 'other', locationName: '調度暫存', quantity: 0 }
    ],
    totalStock: 12,
    status: 'active',
  },
  {
    id: 'prod-007',
    sku: 'IG-2401',
    normalizedSku: 'IG2401',
    barcode: '4580412240101',
    brand: 'Ignition Model',
    name: 'Toyota Supra (A80) Top Secret GT300 1998',
    scale: '1:43',
    material: '樹脂模型 (Resin)',
    color: 'Yellow',
    imageUrl: '/images/products/prod-007.webp',
    listPrice: 3200,
    vipPrice: 3040,
    stocks: [
      { location: 'store', locationName: '門市現貨', quantity: 0 },
      { location: 'warehouse', locationName: '後方倉庫', quantity: 0 },
      { location: 'company', locationName: '公司總倉', quantity: 2 },
      { location: 'other', locationName: '調度暫存', quantity: 0 }
    ],
    totalStock: 2,
    status: 'active',
    note: '僅公司總倉有貨，門市需調撥',
  },
  {
    id: 'prod-008',
    sku: 'KYO-08248S',
    normalizedSku: 'KYO08248S',
    barcode: '4545782082485',
    brand: 'Kyosho',
    name: 'Lamborghini Aventador SVJ 63 Verde Alceo',
    scale: '1:18',
    material: '合金開門版',
    color: 'Verde Alceo',
    imageUrl: '/images/products/prod-008.webp',
    listPrice: 8900,
    vipPrice: 8455,
    stocks: [
      { location: 'store', locationName: '門市現貨', quantity: 1 },
      { location: 'warehouse', locationName: '後方倉庫', quantity: 0 },
      { location: 'company', locationName: '公司總倉', quantity: 0 },
      { location: 'other', locationName: '調度暫存', quantity: 0 }
    ],
    totalStock: 1,
    status: 'active',
  },
  {
    id: 'prod-009',
    sku: 'HOT-9642',
    normalizedSku: 'HOT9642',
    barcode: '887961009642',
    brand: 'Hot Wheels',
    name: 'Mercedes-Benz 300 SL 合金收藏版',
    scale: '1:64',
    material: '合金壓鑄',
    color: 'Silver',
    imageUrl: '/images/products/prod-009.webp',
    listPrice: 350,
    stocks: [
      { location: 'store', locationName: '門市現貨', quantity: 12 },
      { location: 'warehouse', locationName: '後方倉庫', quantity: 24 },
      { location: 'company', locationName: '公司總倉', quantity: 0 },
      { location: 'other', locationName: '調度暫存', quantity: 0 }
    ],
    totalStock: 36,
    status: 'active',
  },
  {
    id: 'prod-010',
    sku: 'AA-73632',
    normalizedSku: 'AA73632',
    barcode: '4534530073632',
    brand: 'AutoArt',
    name: 'Toyota 2000GT 紅色開篷版',
    scale: '1:18',
    material: '全開合金',
    color: 'Red',
    imageUrl: '/images/products/prod-010.webp',
    listPrice: 6800,
    vipPrice: 6460,
    stocks: [
      { location: 'store', locationName: '門市現貨', quantity: 0 },
      { location: 'warehouse', locationName: '後方倉庫', quantity: 0 },
      { location: 'company', locationName: '公司總倉', quantity: 0 },
      { location: 'other', locationName: '調度暫存', quantity: 0 }
    ],
    totalStock: 0,
    status: 'active',
    note: '全店零庫存',
  },
  {
    id: 'prod-011',
    sku: 'SP-S2055',
    normalizedSku: 'SPS2055',
    barcode: '9580006020558',
    brand: 'Spark',
    name: 'Ferrari 499P #51 2023 利曼冠軍',
    scale: '1:43',
    material: '樹脂模型 (Resin)',
    color: 'Rosso Corsa',
    imageUrl: '/images/products/prod-011.webp',
    listPrice: 3100,
    vipPrice: 2945,
    stocks: [
      { location: 'store', locationName: '門市現貨', quantity: 2 },
      { location: 'warehouse', locationName: '後方倉庫', quantity: 3 },
      { location: 'company', locationName: '公司總倉', quantity: 1 },
      { location: 'other', locationName: '調度暫存', quantity: 0 }
    ],
    totalStock: 6,
    status: 'active',
  },
  {
    id: 'prod-012',
    sku: 'TLV-N266a',
    normalizedSku: 'TLVN266A',
    barcode: '4543736315262',
    brand: 'Tomica Limited Vintage',
    name: 'Nissan Silvia (S15) Spec-R Aero 閃電黃',
    scale: '1:64',
    material: '合金壓鑄',
    color: 'Lightning Yellow',
    imageUrl: '/images/products/prod-012.webp',
    listPrice: 920,
    vipPrice: 870,
    stocks: [
      { location: 'store', locationName: '門市現貨', quantity: 5 },
      { location: 'warehouse', locationName: '後方倉庫', quantity: 0 },
      { location: 'company', locationName: '公司總倉', quantity: 3 },
      { location: 'other', locationName: '調度暫存', quantity: 0 }
    ],
    totalStock: 8,
    status: 'active',
  },
  {
    id: 'prod-013',
    sku: 'INNO-64-R35-B',
    normalizedSku: 'INNO64R35B',
    barcode: '4897070184506',
    brand: 'Inno64',
    name: 'Nissan GT-R (R35) 2024 Nismo Stealth Grey',
    scale: '1:64',
    material: '合金壓鑄',
    color: 'Stealth Grey',
    imageUrl: '/images/products/prod-013.webp',
    listPrice: 680,
    vipPrice: 650,
    stocks: [
      { location: 'store', locationName: '門市現貨', quantity: 8 },
      { location: 'warehouse', locationName: '後方倉庫', quantity: 6 },
      { location: 'company', locationName: '公司總倉', quantity: 10 },
      { location: 'other', locationName: '調度暫存', quantity: 0 }
    ],
    totalStock: 24,
    status: 'active',
  },
  {
    id: 'prod-014',
    sku: 'MC-155026090',
    normalizedSku: 'MC155026090',
    barcode: '4012138166090',
    brand: 'Minichamps',
    name: 'Porsche 911 (992) GT3 RS 蜥蜴綠',
    scale: '1:18',
    material: '合金開門版',
    color: 'Lizard Green',
    imageUrl: '/images/products/prod-014.webp',
    listPrice: 7800,
    vipPrice: 7410,
    stocks: [
      { location: 'store', locationName: '門市現貨', quantity: 1 },
      { location: 'warehouse', locationName: '後方倉庫', quantity: 2 },
      { location: 'company', locationName: '公司總倉', quantity: 4 },
      { location: 'other', locationName: '調度暫存', quantity: 0 }
    ],
    totalStock: 7,
    status: 'active',
  },
  {
    id: 'prod-015',
    sku: 'KYO-05551S',
    normalizedSku: 'KYO05551S',
    barcode: '4545782055518',
    brand: 'Kyosho',
    name: 'Honda NSX Type-R Championship White',
    scale: '1:18',
    material: '合金開門版',
    color: 'Championship White',
    imageUrl: '/images/products/prod-015.webp',
    listPrice: 6200,
    vipPrice: 5890,
    stocks: [
      { location: 'store', locationName: '門市現貨', quantity: 0 },
      { location: 'warehouse', locationName: '後方倉庫', quantity: 2 },
      { location: 'company', locationName: '公司總倉', quantity: 1 },
      { location: 'other', locationName: '調度暫存', quantity: 0 }
    ],
    totalStock: 3,
    status: 'active',
    note: '門市缺貨，倉庫有 2 台可調撥',
  },
  {
    id: 'prod-016',
    sku: 'ACC-DISPLAY-01',
    normalizedSku: 'ACCDISPLAY01',
    barcode: '4712345678901',
    brand: 'Fred\'s 周邊',
    name: '1:64 壓克力展示盒 (五入組)',
    scale: '配件周邊',
    material: '壓克力',
    imageUrl: '/images/products/prod-016.webp',
    listPrice: 450,
    stocks: [
      { location: 'store', locationName: '門市現貨', quantity: 20 },
      { location: 'warehouse', locationName: '後方倉庫', quantity: 50 },
      { location: 'company', locationName: '公司總倉', quantity: 0 },
      { location: 'other', locationName: '調度暫存', quantity: 0 }
    ],
    totalStock: 70,
    status: 'active',
  },
  {
    id: 'prod-017',
    sku: 'IG-3201',
    normalizedSku: 'IG3201',
    barcode: '4580412320101',
    brand: 'Ignition Model',
    name: 'Mazda RX-7 (FD3S) RE Amemiya 改裝版',
    scale: '1:43',
    material: '樹脂模型 (Resin)',
    color: 'Gunmetal Grey',
    imageUrl: '/images/products/prod-017.webp',
    listPrice: 3500,
    vipPrice: 3325,
    stocks: [
      { location: 'store', locationName: '門市現貨', quantity: 1 },
      { location: 'warehouse', locationName: '後方倉庫', quantity: 1 },
      { location: 'company', locationName: '公司總倉', quantity: 0 },
      { location: 'other', locationName: '調度暫存', quantity: 0 }
    ],
    totalStock: 2,
    status: 'active',
  },
  {
    id: 'prod-018',
    sku: 'MGT-00888',
    normalizedSku: 'MGT00888',
    barcode: '4892442008881',
    brand: 'Mini GT',
    name: 'Porsche 911 GT3 RS 4.0 Guards Red',
    scale: '1:64',
    material: '合金壓鑄',
    color: 'Guards Red',
    imageUrl: '/images/products/prod-018.webp',
    listPrice: 620,
    vipPrice: 590,
    stocks: [
      { location: 'store', locationName: '門市現貨', quantity: 0 },
      { location: 'warehouse', locationName: '後方倉庫', quantity: 0 },
      { location: 'company', locationName: '公司總倉', quantity: 0 },
      { location: 'other', locationName: '調度暫存', quantity: 0 }
    ],
    totalStock: 0,
    status: 'active',
    note: '已停產',
  }
];
```

### 2.2 客戶會員資料庫

```typescript
export const INITIAL_CUSTOMERS: Customer[] = [
  {
    id: 'cust-001',
    name: '陳冠宇',
    phone: '0912345678',
    email: 'kuanyu.chen@example.com',
    vipTier: 'gold',
    vipTierName: '金卡會員 (95折)',
    rewardPoints: 350,
    totalSpent: 48600,
    note: '主力收藏 1:18 日系 JDM，自取偏好週五晚間',
    createdAt: '2025-03-12'
  },
  {
    id: 'cust-002',
    name: '林俊宏 (小林)',
    phone: '0988765432',
    email: 'lin.jh@example.com',
    vipTier: 'silver',
    vipTierName: '銀卡會員',
    rewardPoints: 120,
    totalSpent: 16800,
    note: '專收 1:43 利曼與 GT 賽車',
    createdAt: '2025-09-08'
  },
  {
    id: 'cust-003',
    name: '極速模型工作室 (統編戶)',
    phone: '0933112233',
    email: 'service@speedy-models.tw',
    vipTier: 'platinum',
    vipTierName: '白金黑卡 (9折)',
    rewardPoints: 1280,
    totalSpent: 135000,
    note: '固定開統編: 83521409 抬頭: 極速模型工作室',
    createdAt: '2024-11-01'
  }
];
```

### 2.3 歷史結帳單種子 (`INITIAL_ORDERS`)

供「客戶會員 → 歷史結帳紀錄」與「補印收據」展示使用，預置 3 筆涵蓋手動改價、信用卡付款＋統編發票等情境：

```typescript
export const INITIAL_ORDERS: CheckoutOrder[] = [
  {
    id: 'so-2001',
    orderNumber: 'SO-20260825-0076',
    cashierId: 'staff-001',
    cashierName: '店長 Fred',
    customerId: 'cust-001',
    customerName: '陳冠宇',
    customerPhone: '0912345678',
    items: [
      {
        productId: 'prod-003',
        sku: 'INNO-64-FD2-W',
        name: 'Honda Civic Type-R (FD2) 冠軍白 碳纖引擎蓋特仕版',
        scale: '1:64',
        originalPrice: 650,
        unitPrice: 600,
        isManualPrice: true,
        priceDiffReason: '熟客折扣',
        quantity: 2,
        subtotal: 1200
      }
    ],
    itemsSubtotal: 1200,
    discountAmount: 100,
    shippingFee: 0,
    totalAmount: 1100,
    payments: [
      { type: 'cash', name: '現金', amount: 1100 }
    ],
    invoice: { type: 'carrier', carrierCode: '/ABC+123' },
    earnedPoints: 11,
    usedPoints: 0,
    createdAt: '2026-08-25T19:32:00Z'
  },
  {
    id: 'so-2002',
    orderNumber: 'SO-20260818-0063',
    cashierId: 'staff-001',
    cashierName: '店長 Fred',
    customerId: 'cust-003',
    customerName: '極速模型工作室 (統編戶)',
    customerPhone: '0933112233',
    items: [
      {
        productId: 'prod-014',
        sku: 'MC-155026090',
        name: 'Porsche 911 (992) GT3 RS 蜥蜴綠',
        scale: '1:18',
        originalPrice: 7800,
        unitPrice: 7500,
        isManualPrice: false,
        quantity: 1,
        subtotal: 7500
      }
    ],
    itemsSubtotal: 7500,
    discountAmount: 0,
    shippingFee: 0,
    totalAmount: 7500,
    payments: [
      { type: 'credit_card_physical', name: '信用卡', amount: 7500, transactionRef: '1234' }
    ],
    invoice: { type: 'tax_id', taxId: '83521409', buyerTitle: '極速模型工作室' },
    earnedPoints: 75,
    usedPoints: 0,
    note: '統編發票',
    createdAt: '2026-08-18T14:15:00Z'
  },
  {
    id: 'so-2003',
    orderNumber: 'SO-20260810-0051',
    cashierId: 'staff-001',
    cashierName: '店長 Fred',
    items: [
      {
        productId: 'prod-001',
        sku: 'AA-79121',
        name: 'Nissan Skyline GT-R (R34) V-Spec II 灣岸藍',
        scale: '1:18',
        originalPrice: 7200,
        unitPrice: 7000,
        isManualPrice: true,
        priceDiffReason: '老闆特批',
        quantity: 1,
        subtotal: 7000
      },
      {
        productId: 'prod-016',
        sku: 'ACC-DISPLAY-01',
        name: '1:64 壓克力展示盒 (五入組)',
        scale: '配件周邊',
        originalPrice: 450,
        unitPrice: 450,
        isManualPrice: false,
        quantity: 1,
        subtotal: 450
      }
    ],
    itemsSubtotal: 7450,
    discountAmount: 0,
    shippingFee: 0,
    totalAmount: 7450,
    payments: [
      { type: 'line_pay', name: 'LINE Pay', amount: 7450 }
    ],
    invoice: { type: 'none' },
    earnedPoints: 74,
    usedPoints: 0,
    createdAt: '2026-08-10T11:20:00Z'
  }
];
```

> `mockDataSeed.ts` 應同時匯出 `INITIAL_PRODUCTS`、`INITIAL_CUSTOMERS`、`INITIAL_ORDERS`，並在 `storageHelper` 初始化時一併寫入 localStorage。
