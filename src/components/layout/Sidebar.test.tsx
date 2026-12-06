import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { Sidebar } from './Sidebar';
import { useUiStore } from '@/store/uiStore';

describe('Sidebar reports label', () => {
  it('labels the reports nav item 營運日/月報表', () => {
    useUiStore.setState({ isSidebarCollapsed: false });
    render(<Sidebar />);
    expect(screen.getByRole('button', { name: '營運日/月報表' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '營運日報表' })).toBeNull();
  });
});
