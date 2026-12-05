import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { locationService } from '@/services';
import { useAuthStore } from '@/store/authStore';
import { StoreSelectScreen } from './StoreSelectScreen';

vi.mock('@/auth/storePrefetch', () => ({
  loadLoginStores: vi.fn().mockResolvedValue([]),
}));

describe('StoreSelectScreen', () => {
  beforeEach(() => {
    useAuthStore.setState({
      phase: 'needs-store',
      user: { id: 'acct-admin', name: '管理員', email: 'owner@example.com', role: 'admin' },
    });
  });

  it('defaults returned location to 退貨品 when creating the first store', async () => {
    const spy = vi.spyOn(locationService, 'getLocations').mockResolvedValue([
      {
        id: 'loc-company',
        name: '公司總倉',
        displayOrder: 3,
        storeNames: [],
        returnedStoreNames: [],
        preorderStoreNames: [],
        systemRole: 'company',
      },
      {
        id: 'loc-defective',
        name: '退貨品',
        displayOrder: 5,
        storeNames: [],
        returnedStoreNames: [],
        preorderStoreNames: [],
        systemRole: 'defective',
      },
      {
        id: 'loc-preorder',
        name: '預購保留',
        displayOrder: 6,
        storeNames: [],
        returnedStoreNames: [],
        preorderStoreNames: [],
        systemRole: 'preorder',
      },
    ]);

    try {
      render(<StoreSelectScreen />);
      const returnedSelect = (await screen.findByLabelText(/退貨庫存點/)) as HTMLSelectElement;
      await waitFor(() => {
        expect(returnedSelect.value).toBe('loc-defective');
      });
      expect(returnedSelect.selectedOptions[0]?.textContent).toBe('退貨品');
    } finally {
      spy.mockRestore();
    }
  });
});
