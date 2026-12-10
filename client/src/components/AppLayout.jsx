import React, { useEffect, useRef, useState } from 'react';
import { Outlet, useLocation } from 'react-router-dom';
import Sidebar from './Sidebar.jsx';
import { MobileNavigationContext, MobileNavigationButton, usePhoneLayout } from './MobileNavigation.jsx';
import { useT } from '../i18n/index.jsx';
import { cn } from '@/lib/utils';

export default function AppLayout() {
  const phone = usePhoneLayout();
  const { t } = useT();
  const [desktopCollapsed, setDesktopCollapsed] = useState(false);
  const [phoneOpen, setPhoneOpen] = useState(false);
  const sidebar = useRef(null);
  const opener = useRef(null);
  const location = useLocation();
  const sidebarCollapsed = phone ? !phoneOpen : desktopCollapsed;
  const drawerOpen = phone && phoneOpen;

  function closePhone() {
    setPhoneOpen(false);
    requestAnimationFrame(() => opener.current?.isConnected && opener.current.focus());
  }
  useEffect(() => { setPhoneOpen(false); }, [location.key, phone]);
  useEffect(() => {
    if (!drawerOpen) return;
    sidebar.current?.querySelector('button')?.focus();
    function onKeyDown(event) {
      if (event.defaultPrevented) return;
      if (event.key === 'Escape') {
        event.preventDefault();
        closePhone();
      } else if (event.key === 'Tab' && sidebar.current?.contains(document.activeElement)) {
        const nodes = [...sidebar.current.querySelectorAll('a[href], button:not([disabled])')]
          .filter(element => element.tabIndex >= 0 && element.getClientRects().length);
        const first = nodes[0];
        const last = nodes.at(-1);
        if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
        if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
      }
    }
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [drawerOpen]);

  const isDiscovery = location.pathname === '/';
  const isConversation = location.pathname === '/conversations' || location.pathname.startsWith('/c/') || location.pathname.startsWith('/g/');
  const isWide = location.pathname === '/admin/graph';
  const hasOwnMobileHeader = isDiscovery || isConversation || ['/explorer', '/groups'].includes(location.pathname) || location.pathname.startsWith('/profile');

  return (
    <MobileNavigationContext.Provider value={{ open: drawerOpen, show: node => { opener.current = node; setPhoneOpen(true); } }}>
      <div className="app-viewport flex h-screen min-h-screen overflow-hidden bg-[var(--background)]">
        <aside id="app-sidebar" ref={sidebar} role={phone ? 'dialog' : undefined} aria-modal={drawerOpen ? true : undefined} aria-label={phone ? t('nav.navigation') : undefined}
          inert={phone && !drawerOpen ? '' : undefined} aria-hidden={phone && !drawerOpen ? true : undefined}
          className={cn('app-sidebar flex h-full shrink-0 flex-col border-r border-[var(--sidebar-border)] bg-[var(--sidebar)] max-[700px]:fixed max-[700px]:inset-y-0 max-[700px]:left-0 max-[700px]:z-50',
            sidebarCollapsed && 'is-collapsed', 'max-[700px]:shadow-[var(--shadow-overlay)]')}>
          <Sidebar collapsed={sidebarCollapsed} onNavigate={() => { if (phone) closePhone(); }}
            onToggle={() => phone ? closePhone() : setDesktopCollapsed(value => !value)} />
        </aside>
        {phone && <button type="button" className={cn('mobile-nav-scrim', drawerOpen && 'is-open')} tabIndex={-1} aria-hidden={!drawerOpen} aria-label={t('nav.closeNavigation')} onClick={closePhone} />}
        <div inert={drawerOpen ? '' : undefined} className="flex min-h-0 min-w-0 flex-1 flex-col">
          {!hasOwnMobileHeader && <div className="mobile-nav-fallback"><MobileNavigationButton /></div>}
          <main className={cn('app-main min-h-0 flex-1 bg-[var(--background)] px-5 sm:px-8',
            isConversation ? 'overflow-hidden px-0 py-0 sm:px-0' : isDiscovery ? 'overflow-auto px-0 py-0 sm:px-0' : 'workspace-standard overflow-auto pb-6 pt-4')}>
            <div className={cn('mx-auto w-full max-w-[960px]', (isDiscovery || isConversation) && 'max-w-none', isWide && 'max-w-[1600px]')}>
              <Outlet />
            </div>
          </main>
        </div>
      </div>
    </MobileNavigationContext.Provider>
  );
}
