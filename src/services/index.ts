import { isMockService } from './mockMode';
import type { IProductService } from './interfaces/IProductService';
import type { ICheckoutService } from './interfaces/ICheckoutService';
import type { ICustomerService } from './interfaces/ICustomerService';
import type { ILocationService } from './interfaces/ILocationService';
import type { ISystemService } from './interfaces/ISystemService';

import { MockProductService } from './mock/mockProductService';
import { MockCheckoutService } from './mock/mockCheckoutService';
import { MockCustomerService } from './mock/mockCustomerService';
import { MockLocationService } from './mock/mockLocationService';
import { MockSystemService } from './mock/mockSystemService';
import { ensureInitialized, resetDemoData } from './mock/storageHelper';

import { HttpProductService } from './api/httpProductService';
import { HttpCheckoutService } from './api/httpCheckoutService';
import { HttpCustomerService } from './api/httpCustomerService';
import { HttpLocationService } from './api/httpLocationService';
import { HttpSystemService } from './api/httpSystemService';

export { isMockService, canToggleMockMode, toggleMockMode } from './mockMode';

if (isMockService) {
  ensureInitialized();
}

export const productService: IProductService = isMockService
  ? new MockProductService()
  : new HttpProductService();

export const checkoutService: ICheckoutService = isMockService
  ? new MockCheckoutService()
  : new HttpCheckoutService();

export const customerService: ICustomerService = isMockService
  ? new MockCustomerService()
  : new HttpCustomerService();

export const locationService: ILocationService = isMockService
  ? new MockLocationService()
  : new HttpLocationService();

export const systemService: ISystemService = isMockService
  ? new MockSystemService()
  : new HttpSystemService();

export { resetDemoData };
export type { ISystemService };
