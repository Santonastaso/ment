import React, { useEffect, useState } from 'react';
import { Outlet, useLocation } from 'react-router-dom';
import Sidebar from './Sidebar.jsx';
import { cn } from '@/lib/utils';
import { Menu } from 'lucide-react';
import { Button } from '@/components/ui/button';

export default function AppLayout() {
  const [sidebarCollapsed, setSidebarCollapsed] = useState(() => window.matchMedia('(max-width: 700px)').matches);
  const location = useLocation();

  // The compact rail is only a phone navigation pattern. Keep desktop in its
  // full, labelled state after a resize instead of preserving a stale phone UI.
  useEffect(() => {
    const media = window.matchMedia('(max-width: 700px)');
    const syncSidebar = event => setSidebarCollapsed(event.matches);
    media.addEventListener('change', syncSidebar);
    syncSidebar(media);
    return () => media.removeEventListener('change', syncSidebar);
  }, []);
  const isDiscovery = location.pathname === '/';
  const isConversation = location.pathname === '/conversations' || location.pathname.startsWith('/c/') || location.pathname.startsWith('/g/');
  // The knowledge graph needs room for its panels and the canvas between them.
  const isWide = location.pathname === '/admin/graph';
  const closeNarrowSidebar = () => {
    if (window.matchMedia('(max-width: 700px)').matches) setSidebarCollapsed(true);
  };

  return (
    <div className="flex h-screen min-h-screen overflow-hidden bg-[var(--background)]">
      <aside className={cn(
        'app-sidebar flex h-full shrink-0 flex-col border-r border-[var(--sidebar-border)] bg-[var(--sidebar)] max-[700px]:fixed max-[700px]:inset-y-0 max-[700px]:left-0 max-[700px]:z-50',
        sidebarCollapsed
          ? 'is-collapsed'
          : 'max-[700px]:shadow-[var(--shadow-overlay)]'
      )}>
        <Sidebar collapsed={sidebarCollapsed} onNavigate={closeNarrowSidebar} onToggle={() => setSidebarCollapsed(value => !value)} />
      </aside>
      {!sidebarCollapsed && <button
        type="button"
        className="mobile-nav-scrim"
        aria-label="Close navigation"
        onClick={() => setSidebarCollapsed(true)}
      />}

      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        {sidebarCollapsed && <Button
          type="button"
          variant="outline"
          size="icon-sm"
          className="mobile-nav-trigger"
          onClick={() => setSidebarCollapsed(false)}
          aria-label="Open navigation"
        ><Menu aria-hidden="true" /></Button>}
        <main className={cn('app-main min-h-0 flex-1 bg-[var(--background)] px-5 sm:px-8',
          isConversation ? 'overflow-hidden px-0 py-0 sm:px-0' : isDiscovery ? 'overflow-auto px-0 py-0 sm:px-0' : 'overflow-auto pb-6 pt-4')}>
          <div className={cn('mx-auto w-full max-w-[960px]', (isDiscovery || isConversation) && 'max-w-none', isWide && 'max-w-[1600px]')}>
            <Outlet />
          </div>
        </main>
      </div>
    </div>
  );
}
