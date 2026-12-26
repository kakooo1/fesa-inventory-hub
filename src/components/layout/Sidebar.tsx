import { Link, useLocation } from 'react-router-dom';
import { 
  Package, 
  Wrench, 
  Truck, 
  Users, 
  LayoutDashboard, 
  HandCoins,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  LogOut,
  FileText,
  Bell,
  Download,
  Shirt,
  Shield,
  Menu,
  KeyRound,
  History,
  CalendarDays,
  Fuel,
  PackagePlus,
  Hammer,
  BellRing,
  Undo2
} from 'lucide-react';
import { Sheet, SheetContent, SheetTitle } from '@/components/ui/sheet';
import { useState } from 'react';
import { ChangeMyPasswordDialog } from '@/components/users/PasswordDialogs';
import { AlertSettingsDialog } from './AlertSettingsDialog';
import { cn } from '@/lib/utils';
import { useAuth } from '@/contexts/AuthContext';
import fesaLogo from '@/assets/fesa-logo.png';
import fesaIcon from '@/assets/fesa-icon.png';

const ROLE_LABELS: Record<string, string> = {
  admin: 'Administrador', secretaria: 'Secretaria', supervisor: 'Supervisor', technician: 'Técnico', bodeguero: 'Bodeguero', pantalla: 'Pantalla',
};

const navigation = [
  { name: 'Inicio', href: '/', icon: LayoutDashboard, rolesAllowed: ['admin', 'secretaria', 'technician', 'bodeguero', 'supervisor'] },
  { name: 'Materiales', href: '/materials', icon: Package, rolesAllowed: ['admin', 'secretaria', 'bodeguero', 'supervisor'] },
  { name: 'Herramientas', href: '/tools', icon: Wrench, rolesAllowed: ['admin', 'secretaria', 'bodeguero', 'supervisor'] },
  { name: 'Ropa', href: '/clothing', icon: Shirt, rolesAllowed: ['admin', 'secretaria', 'bodeguero', 'supervisor'] },
  { name: 'EPP', href: '/epp', icon: Shield, rolesAllowed: ['admin', 'secretaria', 'bodeguero', 'supervisor'] },
  { name: 'Préstamo de Herramientas', href: '/loans', icon: HandCoins, rolesAllowed: ['admin', 'secretaria', 'supervisor', 'bodeguero'] },
  { name: 'Pedir materiales', href: '/material-requests?nuevo=material', icon: PackagePlus, rolesAllowed: ['supervisor', 'technician'] },
  { name: 'Pedir herramientas', href: '/material-requests?nuevo=herramienta', icon: Hammer, rolesAllowed: ['supervisor', 'technician'] },
  { name: 'Solicitudes', href: '/material-requests', icon: FileText, rolesAllowed: ['admin', 'secretaria', 'supervisor', 'bodeguero', 'technician'] },
  { name: 'Sobrantes y bombonas', href: '/devoluciones', icon: Undo2, rolesAllowed: ['admin', 'secretaria', 'bodeguero'] },
  { name: 'Vehículos', href: '/vehicles', icon: Truck, rolesAllowed: ['admin', 'secretaria', 'bodeguero', 'supervisor'] },
  { name: 'Petróleo', href: '/fuel', icon: Fuel, rolesAllowed: ['admin', 'secretaria', 'bodeguero'] },
  { name: 'Pedir petróleo', href: '/fuel-request', icon: Fuel, rolesAllowed: ['supervisor', 'technician'] },
  { name: 'Importar Datos', href: '/import-data', icon: Download, rolesAllowed: ['admin', 'secretaria', 'bodeguero'] },
  { name: 'Permisos', href: '/leave', icon: CalendarDays, rolesAllowed: ['admin', 'secretaria', 'supervisor', 'technician', 'bodeguero'] },
  { name: 'Historial', href: '/history', icon: History, rolesAllowed: ['admin', 'secretaria', 'supervisor', 'technician', 'bodeguero'] },
  { name: 'Notificaciones', href: '/notifications', icon: Bell, rolesAllowed: ['admin', 'secretaria', 'supervisor', 'technician', 'bodeguero'] },
  { name: 'Usuarios', href: '/users', icon: Users, adminOnly: true },
];

interface NavContentProps {
  collapsed: boolean;
  onNavigate?: () => void;
}

/** Logo, enlaces y usuario. Se usa en el menú fijo (computador) y en el panel (teléfono). */
function NavContent({ collapsed, onNavigate }: NavContentProps) {
  const location = useLocation();
  const { userProfile, signOut } = useAuth();
  const [pwOpen, setPwOpen] = useState(false);
  const [alertsOpen, setAlertsOpen] = useState(false);

  const filteredNav = navigation.filter(item => {
    if (item.adminOnly && userProfile?.role !== 'admin') return false;
    if (item.rolesAllowed && !item.rolesAllowed.includes(userProfile?.role || '')) return false;
    return true;
  });

  const SECONDARY: Record<string, string[]> = {
    technician: ['Historial', 'Notificaciones'],
    supervisor: ['Materiales', 'Herramientas', 'Ropa', 'EPP', 'Préstamo de Herramientas', 'Vehículos', 'Historial', 'Notificaciones'],
  };
  const secondaryNames = SECONDARY[userProfile?.role || ''] || [];
  const mainNav = filteredNav.filter(i => !secondaryNames.includes(i.name));
  const moreNav = filteredNav.filter(i => secondaryNames.includes(i.name));
  const [moreOpen, setMoreOpen] = useState(() => moreNav.some(i => i.href.split('?')[0] === location.pathname));

  const renderItem = (item: (typeof navigation)[number]) => {
          const [itemPath, itemQuery = ''] = item.href.split('?');
          const isActive = location.pathname === itemPath && (itemQuery ? location.search === `?${itemQuery}` : !location.search.includes('nuevo='));
          return (
            <Link
              key={item.name}
              to={item.href}
              onClick={onNavigate}
              title={collapsed ? item.name : undefined}
              className={cn(
                "flex items-center gap-3 px-4 py-3 rounded-lg transition-all duration-200 group",
                collapsed && "justify-center px-0",
                isActive
                  ? "bg-sidebar-primary text-sidebar-primary-foreground shadow-lg"
                  : "hover:bg-sidebar-accent text-sidebar-foreground/80 hover:text-sidebar-foreground"
              )}
            >
              <item.icon className={cn(
                "h-5 w-5 flex-shrink-0 transition-transform group-hover:scale-110",
                isActive && "animate-pulse-glow"
              )} />
              {!collapsed && (
                <span className="font-medium leading-tight">
                  {userProfile?.role === 'supervisor' && item.supervisorLabel ? item.supervisorLabel : userProfile?.role === 'technician' && item.technicianLabel ? item.technicianLabel : item.name}
                </span>
              )}
            </Link>
          );
        };

  return (
    <>
      {/* Logo */}
      <div className="flex items-center justify-center h-20 shrink-0 border-b border-sidebar-border">
        <img
          src={collapsed ? fesaIcon : fesaLogo}
          alt="FESA"
          className={cn(
            "transition-all duration-300",
            collapsed ? "h-10 w-10 object-contain" : "h-10"
          )}
        />
      </div>

      {/* Navigation */}
      <nav className="flex-1 py-6 px-3 space-y-2 overflow-y-auto">
        {mainNav.map(renderItem)}
        {moreNav.length > 0 && (
          <>
            <button
              type="button"
              onClick={() => setMoreOpen(o => !o)}
              aria-expanded={moreOpen}
              title={collapsed ? 'Más opciones' : undefined}
              className={cn(
                "flex items-center gap-3 px-4 py-3 rounded-lg w-full text-sidebar-foreground/80 hover:bg-sidebar-accent hover:text-sidebar-foreground",
                collapsed && "justify-center px-0"
              )}
            >
              <ChevronDown className={cn("h-5 w-5 flex-shrink-0 transition-transform", moreOpen && "rotate-180")} />
              {!collapsed && <span className="font-medium">Más opciones</span>}
            </button>
            {moreOpen && moreNav.map(renderItem)}
          </>
        )}
      </nav>

      {/* User info */}
      {userProfile && (
        <div className={cn(
          "px-3 py-4 shrink-0 border-t border-sidebar-border",
          collapsed ? "text-center" : ""
        )}>
          {!collapsed && (
            <div className="px-4 mb-3">
              <p className="font-semibold text-sm truncate">{userProfile.name}</p>
              <p className="text-xs text-sidebar-foreground/60">
                {userProfile.username ? `${userProfile.username} · ` : ''}
                <span>{ROLE_LABELS[userProfile.role] || userProfile.role}</span>
              </p>
            </div>
          )}
          <button
            onClick={() => setAlertsOpen(true)}
            title={collapsed ? 'Mis avisos' : undefined}
            className={cn(
              "flex items-center gap-3 px-4 py-2 rounded-lg transition-colors w-full mb-1",
              "hover:bg-sidebar-accent text-sidebar-foreground/70 hover:text-sidebar-foreground",
              collapsed && "justify-center"
            )}
          >
            <BellRing className="h-5 w-5" />
            {!collapsed && <span className="text-sm">Mis avisos (correo y celular)</span>}
          </button>
          <button
            onClick={() => setPwOpen(true)}
            title={collapsed ? 'Cambiar mi clave' : undefined}
            className={cn(
              "flex items-center gap-3 px-4 py-2 rounded-lg transition-colors w-full mb-1",
              "hover:bg-sidebar-accent text-sidebar-foreground/70 hover:text-sidebar-foreground",
              collapsed && "justify-center"
            )}
          >
            <KeyRound className="h-5 w-5" />
            {!collapsed && <span className="text-sm">Cambiar mi clave</span>}
          </button>
          <button
            onClick={signOut}
            className={cn(
              "flex items-center gap-3 px-4 py-2 rounded-lg transition-colors w-full",
              "hover:bg-destructive/20 text-sidebar-foreground/70 hover:text-destructive",
              collapsed && "justify-center"
            )}
          >
            <LogOut className="h-5 w-5" />
            {!collapsed && <span className="text-sm">Cerrar sesión</span>}
          </button>
          <ChangeMyPasswordDialog open={pwOpen} onOpenChange={setPwOpen} />
          <AlertSettingsDialog open={alertsOpen} onOpenChange={setAlertsOpen} />
        </div>
      )}
    </>
  );
}

interface SidebarProps {
  collapsed: boolean;
  onToggle: () => void;
}

/** Menú fijo a la izquierda. Solo en pantallas grandes (lg, 1024px o más). */
export function Sidebar({ collapsed, onToggle }: SidebarProps) {
  return (
    <aside className={cn(
      "fixed left-0 top-0 h-screen bg-sidebar text-sidebar-foreground transition-all duration-300 z-50 hidden lg:flex flex-col shadow-2xl",
      collapsed ? "w-20" : "w-64"
    )}>
      <NavContent collapsed={collapsed} />

      {/* Collapse button */}
      <button
        onClick={onToggle}
        aria-label={collapsed ? 'Expandir menú' : 'Contraer menú'}
        className="absolute -right-3 top-24 bg-primary text-primary-foreground rounded-full p-1.5 shadow-lg hover:scale-110 transition-transform"
      >
        {collapsed ? <ChevronRight className="h-4 w-4" /> : <ChevronLeft className="h-4 w-4" />}
      </button>
    </aside>
  );
}

interface MobileNavProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

/** Barra superior con botón de menú. Solo en teléfonos y tablets (menos de 1024px). */
export function MobileNav({ open, onOpenChange }: MobileNavProps) {
  return (
    <>
      <header className="lg:hidden fixed top-0 inset-x-0 z-40 h-14 flex items-center gap-3 px-3 bg-sidebar text-sidebar-foreground shadow-md">
        <button
          onClick={() => onOpenChange(true)}
          aria-label="Abrir menú"
          className="p-2 -ml-1 rounded-lg hover:bg-sidebar-accent"
        >
          <Menu className="h-6 w-6" />
        </button>
        <img src={fesaLogo} alt="FESA" className="h-8" />
      </header>

      <Sheet open={open} onOpenChange={onOpenChange}>
        <SheetContent
          side="left"
          onOpenAutoFocus={(e) => e.preventDefault()}
          className="w-72 max-w-[85vw] p-0 flex flex-col bg-sidebar text-sidebar-foreground border-sidebar-border"
        >
          <SheetTitle className="sr-only">Menú</SheetTitle>
          <NavContent collapsed={false} onNavigate={() => onOpenChange(false)} />
        </SheetContent>
      </Sheet>
    </>
  );
}
