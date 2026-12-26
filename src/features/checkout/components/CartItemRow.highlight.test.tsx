import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen } from '@testing-library/react';
import { bindCartToUser } from '@/auth/cartPersistence';
import { setEnableCartAutoMergeSplit, useCartStore } from '@/store/cartStore';
import type { Product } from '@/types/product';
import { CartItemRow } from './CartItemRow';

function makeProduct(id: string, sku: string, name: string): Product {
  return {
    id,
    sku,
    normalizedSku: sku,
    barcode: `47100000000${id}`,
    brand: 'IG-Model',
    name,
    listPrice: 750,
    inventories: [],
    totalInventory: 10,
    loginStoreQuantity: 10,
    loginStoreReturnedQuantity: 0,
  };
}

function Harness() {
  const items = useCartStore((s) => s.items);
  return (
    <div>
      {items.map((item, idx) => (
        <CartItemRow
          key={item.lineId ?? `${item.productId}-${idx}`}
          item={item}
          index={idx + 1}
          onUpdateQuantity={vi.fn()}
          onUpdatePrice={vi.fn()}
          onRemove={vi.fn()}
        />
      ))}
    </div>
  );
}

describe('CartItemRow 數量合併提醒倒數', () => {
  beforeEach(() => {
    setEnableCartAutoMergeSplit(true);
    vi.useFakeTimers();
    localStorage.clear();
    bindCartToUser('acct-qa');
    useCartStore.getState().clearCart();
  });

  afterEach(() => {
    useCartStore.getState().clearCart();
    bindCartToUser(null);
    setEnableCartAutoMergeSplit(false);
    vi.useRealTimers();
  });

  it('clears every merged row highlight after its own 1s window even when multiple items merge concurrently', () => {
    const prodA = makeProduct('1', '3870', 'RWB 993 Black');
    const prodB = makeProduct('2', '2416', 'Canopy Liberty Walk');

    useCartStore.getState().addItem(prodA, 1);
    useCartStore.getState().addItem(prodB, 1);

    render(<Harness />);
    expect(screen.queryAllByText('✨ 數量已合併')).toHaveLength(0);

    // t = 0ms：合併商品 A -> 顯示 A 的提醒
    act(() => {
      useCartStore.getState().addItem(prodA, 1);
    });
    expect(screen.getAllByText('✨ 數量已合併')).toHaveLength(1);

    // t = 400ms（在 A 的 1 秒內）：合併商品 B -> A 與 B 同時顯示提醒，不會把 A 卡死
    act(() => {
      vi.advanceTimersByTime(400);
      useCartStore.getState().addItem(prodB, 1);
    });
    expect(screen.getAllByText('✨ 數量已合併')).toHaveLength(2);

    // t = 1000ms：A 滿 1 秒先自動消失，B 還剩 400ms 繼續顯示
    act(() => {
      vi.advanceTimersByTime(600);
    });
    expect(screen.getAllByText('✨ 數量已合併')).toHaveLength(1);

    // t = 1400ms：B 滿 1 秒也自動消失，不會殘留任何高亮
    act(() => {
      vi.advanceTimersByTime(400);
    });
    expect(screen.queryAllByText('✨ 數量已合併')).toHaveLength(0);
  });

  it('extends the 1s countdown when the same item is merged again within 1 second', () => {
    const prodA = makeProduct('1', '3870', 'RWB 993 Black');
    useCartStore.getState().addItem(prodA, 1);
    render(<Harness />);

    act(() => {
      useCartStore.getState().addItem(prodA, 1);
    });
    expect(screen.getByText('✨ 數量已合併')).toBeInTheDocument();

    // 過 600ms 再刷同商品第 3 台 -> 重新起算 1 秒
    act(() => {
      vi.advanceTimersByTime(600);
      useCartStore.getState().addItem(prodA, 1);
    });
    act(() => {
      vi.advanceTimersByTime(600);
    });
    // 距第二次合併才過 600ms，仍在顯示中
    expect(screen.getByText('✨ 數量已合併')).toBeInTheDocument();

    // 再過 400ms 滿 1 秒 -> 自動消失
    act(() => {
      vi.advanceTimersByTime(400);
    });
    expect(screen.queryByText('✨ 數量已合併')).not.toBeInTheDocument();
  });

  it('scrolls the added or merged row into view', () => {
    const scrollIntoView = vi.fn();
    Element.prototype.scrollIntoView = scrollIntoView;

    const prodA = makeProduct('1', '3870', 'RWB 993 Black');
    const prodB = makeProduct('2', '2416', 'Canopy Liberty Walk');

    render(<Harness />);

    // 新增在最後面 -> 自動捲動至新列
    act(() => {
      useCartStore.getState().addItem(prodA, 1);
    });
    expect(scrollIntoView).toHaveBeenCalledTimes(1);
    expect(scrollIntoView).toHaveBeenLastCalledWith({ behavior: 'smooth', block: 'nearest' });

    act(() => {
      useCartStore.getState().addItem(prodB, 1);
    });
    expect(scrollIntoView).toHaveBeenCalledTimes(2);

    // 合併入既有第一筆項目 -> 再次自動捲動至第一筆
    act(() => {
      useCartStore.getState().addItem(prodA, 1);
    });
    expect(scrollIntoView).toHaveBeenCalledTimes(3);
  });
});

describe('CartItemRow scrollTarget with auto-merge off', () => {
  beforeEach(() => {
    setEnableCartAutoMergeSplit(false);
    localStorage.clear();
    bindCartToUser('acct-qa');
    useCartStore.getState().clearCart();
  });

  afterEach(() => {
    useCartStore.getState().clearCart();
    bindCartToUser(null);
    setEnableCartAutoMergeSplit(false);
  });

  it('scrolls only the newly appended duplicate row via lineId', () => {
    const scrollIntoView = vi.fn();
    Element.prototype.scrollIntoView = scrollIntoView;
    const prodA = makeProduct('1', '3870', 'RWB 993 Black');

    render(<Harness />);

    act(() => {
      useCartStore.getState().addItem(prodA, 1);
    });
    expect(scrollIntoView).toHaveBeenCalledTimes(1);
    const firstLineId = useCartStore.getState().items[0]?.lineId;
    expect(useCartStore.getState().scrollTarget).toBeNull();

    act(() => {
      useCartStore.getState().addItem(prodA, 1);
    });
    expect(scrollIntoView).toHaveBeenCalledTimes(2);
    const secondLineId = useCartStore.getState().items[1]?.lineId;
    expect(secondLineId).toBeTruthy();
    expect(secondLineId).not.toBe(firstLineId);
    // effect 清掉後 scrollTarget 應為 null；中間一次指向第二列
    expect(useCartStore.getState().items).toHaveLength(2);
    expect(useCartStore.getState().scrollTarget).toBeNull();
  });
});
