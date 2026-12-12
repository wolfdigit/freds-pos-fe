import { describe, expect, it } from 'vitest';
import { buildReportDemoOrders } from '@/services/mock/reportDemoOrders';
import { buildPointsRedemption } from './hooks/useDailyReport';
import {
  buildPointsRedemptionCsv,
  buildPointsRedemptionDetailCsv,
  collectPointsRedemptionDetailRows,
  pointsRedemptionDetailFilename,
  pointsRedemptionExportFilename,
} from './pointsRedemptionExport';

function taipeiYmd(iso: string): string {
  return new Date(new Date(iso).getTime() + 8 * 3600 * 1000).toISOString().slice(0, 10);
}

describe('pointsRedemptionExport', () => {
  it('names daily and monthly files like the other report exports', () => {
    expect(pointsRedemptionExportFilename('day', '2026-12-11')).toBe('點數兌換日報表_2026-12-11.csv');
    expect(pointsRedemptionExportFilename('month', '2026-12')).toBe('點數兌換月報表_2026-12.csv');
    expect(pointsRedemptionDetailFilename('day', '2026-12-05')).toBe('點數兌換明細_2026-12-05.csv');
    expect(pointsRedemptionDetailFilename('month', '2026-12')).toBe('點數兌換明細_2026-12.csv');
  });

  it('lists redemption and return rows separately with 退N and the summary', () => {
    const orders = buildReportDemoOrders(new Date('2026-12-11T12:00:00+08:00'));
    const sameDay = orders.filter((order) => {
      const day = new Date(new Date(order.createdAt).getTime() + 8 * 3600 * 1000).toISOString().slice(0, 10);
      return day === '2026-12-05';
    });
    const report = buildPointsRedemption(sameDay);
    const csv = buildPointsRedemptionCsv(report, {
      periodKind: 'day',
      periodLabel: '2026-12-05',
      storeLabel: '奇可門市',
      paymentLabel: '所有付款方式',
      cashierLabel: '所有收銀員',
    }).replace(/^\uFEFF/, '');

    const lines = csv.trimEnd().split('\n');
    expect(lines.slice(0, 12)).toEqual([
      '報表,點數兌換日報表',
      '日期,2026-12-05',
      '門市,奇可門市',
      '付款方式,所有付款方式',
      '收銀員,所有收銀員',
      '兌換件數,2',
      '兌換折扣,720',
      '退貨件數,退1',
      '退貨折扣,-360',
      '淨件數,1',
      '淨折扣,360',
      '',
    ]);
    expect(lines[12]).toBe('品名,貨號,數量,折扣金額');
    expect(lines[13]).toContain('MGT01100-L,2,720');
    expect(lines[14]).toContain('MGT01100-L,退1,-360');
    expect(lines.some((line) => line.includes('營業額'))).toBe(false);
    expect(lines.some((line) => line.includes('訂單數'))).toBe(false);
  });

  it('writes a monthly header and keeps filter labels when only one store is selected', () => {
    const report = buildPointsRedemption(
      buildReportDemoOrders(new Date('2026-12-11T12:00:00+08:00')).filter((order) => {
        const day = new Date(new Date(order.createdAt).getTime() + 8 * 3600 * 1000).toISOString().slice(0, 7);
        return day === '2026-12' && order.branchId === '線上網購';
      }),
    );
    const csv = buildPointsRedemptionCsv(report, {
      periodKind: 'month',
      periodLabel: '2026-12',
      storeLabel: '線上網購',
      paymentLabel: 'LINE Pay',
      cashierLabel: 'Martin',
    }).replace(/^\uFEFF/, '');
    const lines = csv.trimEnd().split('\n');
    expect(lines[0]).toBe('報表,點數兌換月報表');
    expect(lines[1]).toBe('月份,2026-12');
    expect(lines[2]).toBe('門市,線上網購');
    expect(lines[3]).toBe('付款方式,LINE Pay');
    expect(lines[4]).toBe('收銀員,Martin');
    expect(lines.some((line) => line.includes('18-56801CL16'))).toBe(true);
    expect(lines.some((line) => line.includes('MGT00895-R'))).toBe(false);
  });

  it('builds a detail CSV with one points line per order, using orderNumber and 退N', () => {
    const orders = buildReportDemoOrders(new Date('2026-12-11T12:00:00+08:00')).filter(
      (order) => taipeiYmd(order.createdAt) === '2026-12-05',
    );
    const rows = collectPointsRedemptionDetailRows(orders);
    expect(rows).toEqual([
      expect.objectContaining({
        orderNumber: expect.stringMatching(/POINTS-PAIR$/i),
        kind: '兌換',
        sku: 'MGT01100-L',
        quantityLabel: '2',
        originalPrice: 370,
        pointsDiscount: 720,
        storeName: '奇可門市',
        paymentLabel: '信用卡付款',
        cashierName: 'Fay',
      }),
      expect.objectContaining({
        orderNumber: expect.stringMatching(/POINTS-PAIR-RETURN$/i),
        kind: '退貨',
        sku: 'MGT01100-L',
        quantityLabel: '退1',
        originalPrice: 370,
        pointsDiscount: -360,
        storeName: '奇可門市',
        paymentLabel: '現金支付',
        cashierName: 'Martin',
      }),
    ]);
    expect(rows.every((row) => !row.orderNumber.toLowerCase().startsWith('so-demo-'))).toBe(true);

    const csv = buildPointsRedemptionDetailCsv(orders, {
      periodKind: 'day',
      periodLabel: '2026-12-05',
      storeLabel: '所有門市',
      paymentLabel: '所有付款方式',
      cashierLabel: '所有收銀員',
    }).replace(/^\uFEFF/, '');
    const lines = csv.trimEnd().split('\n');
    expect(lines[0]).toBe('報表,點數兌換明細（日）');
    expect(lines[6]).toBe('日期時間,訂單編號,門市,付款方式,收銀員,類型,品名,貨號,數量,原價,點數折抵金額');
    expect(lines[7]).toContain(',兌換,');
    expect(lines[7]).toContain('MGT01100-L,2,370,720');
    expect(lines[8]).toContain(',退貨,');
    expect(lines[8]).toContain('MGT01100-L,退1,370,-360');
    expect(lines.some((line) => line.includes('營業額'))).toBe(false);
    expect(lines.some((line) => /so-demo-/i.test(line))).toBe(false);
  });
});
