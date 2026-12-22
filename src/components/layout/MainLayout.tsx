import { ReactNode, useEffect, useState } from 'react';
import { Sidebar, MobileNav } from './Sidebar';
import { useAuth } from '@/contexts/AuthContext';
import { checkOverdueLoans } from '@/hooks/useDatabase';
import { cn } from '@/lib/utils';
import { AccessibilityButtons } from './AccessibilityButtons';

interface MainLayoutProps {
  children: ReactNode;
}

// Revisa préstamos vencidos como máximo una vez cada 30 minutos por pestaña
let lastOverdueCheck = 0;

const COLLAPSE_KEY = 'fesa-sidebar-collapsed';

function readCollapsed() {
  try {
    return localStorage.getItem(COLLAPSE_KEY) === '1';
  } catch {
    return false;
  }
}

export function MainLayout({ children }: MainLayoutProps) {
  const { userProfile } = useAuth();
  const [collapsed, setCollapsed] = useState(readCollapsed);
  const [mobileOpen, setMobileOpen] = useState(false);

  useEffect(() => {
    if (!userProfile) return;
    const now = Date.now();
    if (now - lastOverdueCheck < 30 * 60 * 1000) return;
    lastOverdueCheck = now;
    checkOverdueLoans();
  }, [userProfile]);

  const toggleCollapsed = () => {
    setCollapsed(prev => {
      const next = !prev;
      try { localStorage.setItem(COLLAPSE_KEY, next ? '1' : '0'); } catch { /* sin almacenamiento */ }
      return next;
    });
  };

  return (
    <div className="min-h-screen bg-background">
      <Sidebar collapsed={collapsed} onToggle={toggleCollapsed} />
      <MobileNav open={mobileOpen} onOpenChange={setMobileOpen} />
      <main className={cn(
        "pt-14 lg:pt-0 transition-all duration-300",
        collapsed ? "lg:ml-20" : "lg:ml-64"
      )}>
        <div className="p-4 sm:p-6 lg:p-8">
          {children}
        </div>
      </main>
      <AccessibilityButtons />
    </div>
  );
}
