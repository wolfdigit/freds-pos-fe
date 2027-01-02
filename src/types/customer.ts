export type VipTier =
  | 'normal'
  | 'watch'
  | 'blocked';

export interface Customer {
  id: string;
  name: string; // Customer_Name
  phone: string; // Phone
  email: string | null; // Email
  vipTier: VipTier; // Tier
  vipTierName: string;
  totalSpent: number;
  note?: string; // 備註
  createdAt: string;
  createdBy?: string; // 建檔人員 (Auth)
  updatedAt: string;
  updatedBy?: string; // 更新人員 (Auth)
}

export interface CreateCustomerRequest {
  name: string;
  phone: string;
  email?: string | null;
  vipTier?: VipTier;
  note?: string;
  confirmDuplicatePhone?: boolean;
}

export interface UpdateCustomerRequest {
  name?: string;
  phone?: string;
  email?: string | null;
  vipTier?: VipTier;
  note?: string;
  confirmDuplicatePhone?: boolean;
}

export interface CustomerSearchParams {
  keyword?: string;
  vipTier?: VipTier | 'ALL';
  page?: number;
  pageSize?: number;
}

export interface CustomerSearchResponse {
  items: Customer[];
  page: number;
  pageSize: number;
  total: number;
}

export function getVipTierName(tier: VipTier): string {
  switch (tier) {
    case 'watch':
      return '待觀察';
    case 'blocked':
      return '封鎖';
    case 'normal':
    default:
      return '普通';
  }
}

export function getVipTierBadgeColor(
  tier: VipTier | string
): 'emerald' | 'amber' | 'rose' | 'zinc' {
  switch (tier) {
    case 'normal':
      return 'emerald';
    case 'watch':
      return 'amber';
    case 'blocked':
      return 'rose';
    default:
      return 'zinc';
  }
}

export function getVipTierBadgeClassName(tier: VipTier | string): string {
  switch (tier) {
    case 'watch':
      return '[html.light_&]:bg-[#fbbf24] [html.light_&]:text-[#451a03] [html.light_&]:border-[#d97706] [html.light_&]:font-bold [html.light_&]:shadow-sm';
    case 'blocked':
      return '[html.light_&]:bg-[#e11d48] [html.light_&]:text-white [html.light_&]:border-[#be123c] [html.light_&]:font-bold [html.light_&]:shadow-sm';
    default:
      return '';
  }
}
