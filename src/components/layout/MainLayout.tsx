import type { ReactNode } from 'react';
import { Header } from './Header';
import { Sidebar } from './Sidebar';
import { ToastContainer } from '@/components/feedback/ToastContainer';

interface MainLayoutProps {
  children: ReactNode;
  /** 子頁自己撐滿主內容區（日報表），不再套一層固定高度外框。其他頁維持 p-6。 */
  flush?: boolean;
}

export function MainLayout({ children, flush = false }: MainLayoutProps) {
  return (
    <div className="flex h-screen flex-col bg-zinc-950">
      <Header />
      <div className="flex flex-1 overflow-hidden">
        <Sidebar />
        <main
          className={flush ? 'flex min-h-0 flex-1 flex-col overflow-y-auto px-4 py-2' : 'flex-1 overflow-y-auto p-6'}
          data-autoload-root
        >
          {children}
        </main>
      </div>
      <ToastContainer />
    </div>
  );
}
