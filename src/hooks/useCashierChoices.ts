import { useEffect, useState } from 'react';
import { systemService } from '@/services';
import type { ISystemService } from '@/services/interfaces/ISystemService';
import type { CashierChoice } from '@/types/system';
import { useSessionStore } from '@/store/sessionStore';

/**
 * 報表收銀員按鈕（GET /auth/cashiers）。讀不到時是空陣列，畫面仍有「所有收銀員」。
 * 有顯示名稱時按鈕用名稱，否則用 email。
 */
export function useCashierChoices(service: ISystemService = systemService): { cashiers: CashierChoice[]; loaded: boolean } {
  const storeName = useSessionStore((state) => state.storeName);
  const [cashiers, setCashiers] = useState<CashierChoice[]>([]);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    let cancelled = false;
    service
      .listCashierChoices()
      .then((rows) => {
        if (cancelled) return;
        setCashiers(Array.isArray(rows) ? rows : []);
        setLoaded(true);
      })
      .catch(() => {
        if (cancelled) return;
        setCashiers([]);
        setLoaded(true);
      });
    return () => {
      cancelled = true;
    };
  }, [storeName, service]);

  return { cashiers, loaded };
}
