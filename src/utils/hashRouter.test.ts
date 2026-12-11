import { describe, expect, it } from 'vitest';
import { getHashFromState, getStateFromHash } from './hashRouter';

describe('reports hash routes', () => {
  it('maps #/reports to the daily tab and #/reports/monthly to the monthly tab', () => {
    expect(getStateFromHash('#/reports')).toMatchObject({ activeTab: 'reports', reportsSubTab: 'daily' });
    expect(getStateFromHash('#/reports/daily')).toMatchObject({ activeTab: 'reports', reportsSubTab: 'daily' });
    expect(getStateFromHash('#/reports/monthly')).toMatchObject({ activeTab: 'reports', reportsSubTab: 'monthly' });
    expect(getStateFromHash('#/reports/points')).toMatchObject({ activeTab: 'reports', reportsSubTab: 'points' });
    expect(getStateFromHash('#/reports/points/monthly')).toMatchObject({ activeTab: 'reports', reportsSubTab: 'points-monthly' });
    expect(getHashFromState('reports', null, 'products', null, 'daily')).toBe('#/reports');
    expect(getHashFromState('reports', null, 'products', null, 'monthly')).toBe('#/reports/monthly');
    expect(getHashFromState('reports', null, 'products', null, 'points')).toBe('#/reports/points');
    expect(getHashFromState('reports', null, 'products', null, 'points-monthly')).toBe('#/reports/points/monthly');
  });
});
