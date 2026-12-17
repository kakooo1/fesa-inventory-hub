import { ReactNode, useEffect } from 'react';
import { Sidebar } from './Sidebar';
import { useAuth } from '@/contexts/AuthContext';
import { checkOverdueLoans } from '@/hooks/useDatabase';

interface MainLayoutProps {
  children: ReactNode;
}

// Revisa préstamos vencidos como máximo una vez cada 30 minutos por pestaña
let lastOverdueCheck = 0;

export function MainLayout({ children }: MainLayoutProps) {
  const { userProfile } = useAuth();

  useEffect(() => {
    if (!userProfile) return;
    const now = Date.now();
    if (now - lastOverdueCheck < 30 * 60 * 1000) return;
    lastOverdueCheck = now;
    checkOverdueLoans();
  }, [userProfile]);

  return (
    <div className="min-h-screen bg-background">
      <Sidebar />
      <main className="ml-20 lg:ml-64 transition-all duration-300">
        <div className="p-6 lg:p-8">
          {children}
        </div>
      </main>
    </div>
  );
}
