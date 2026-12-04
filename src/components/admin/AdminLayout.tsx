import React, { useState } from 'react';
import {
  Briefcase,
  ClipboardList,
  LayoutDashboard,
  LogOut,
  Menu,
  RefreshCw,
  Settings,
  Users,
  X,
} from 'lucide-react';
import { BRANDING } from '../../config/branding';
import type { AdminUser } from '../../types';

export type AdminTab = 'resumen' | 'postulantes' | 'examenes' | 'vacantes' | 'configuracion';

interface AdminLayoutProps {
  admin: AdminUser;
  activeTab: AdminTab;
  onSelectTab: (tab: AdminTab) => void;
  onRefresh: () => Promise<void>;
  onLogout: () => void;
  pendingReviewsCount: number;
  children: React.ReactNode;
}

const NAV_ITEMS: Array<{ id: AdminTab; label: string; icon: React.ReactNode }> = [
  { id: 'resumen', label: 'Panel General', icon: <LayoutDashboard className="w-4 h-4" /> },
  { id: 'postulantes', label: 'Postulantes y Resultados', icon: <Users className="w-4 h-4" /> },
  { id: 'examenes', label: 'Banco de Exámenes', icon: <ClipboardList className="w-4 h-4" /> },
  { id: 'vacantes', label: 'Vacantes y Puestos', icon: <Briefcase className="w-4 h-4" /> },
  { id: 'configuracion', label: 'Configuración y SQL', icon: <Settings className="w-4 h-4" /> },
];

export const AdminLayout: React.FC<AdminLayoutProps> = ({
  admin,
  activeTab,
  onSelectTab,
  onRefresh,
  onLogout,
  pendingReviewsCount,
  children,
}) => {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  const handleRefresh = async () => {
    setRefreshing(true);
    try {
      await onRefresh();
    } finally {
      setRefreshing(false);
    }
  };

  const renderNavButtons = (closeMobile = false) => (
    <nav className="space-y-0.5">
      <p className="px-3 pb-2 text-[10px] font-semibold uppercase tracking-[0.16em] text-zinc-400">
        Navegación
      </p>
      {NAV_ITEMS.map((item) => {
        const active = activeTab === item.id;
        return (
          <button
            key={item.id}
            type="button"
            onClick={() => {
              onSelectTab(item.id);
              if (closeMobile) setMobileMenuOpen(false);
            }}
            className={`w-full flex items-center justify-between px-3 py-2.5 text-[13px] border-l-2 transition ${
              active
                ? 'border-black bg-zinc-100/90 text-black font-semibold'
                : 'border-transparent text-zinc-600 hover:text-black hover:bg-zinc-50 font-normal'
            }`}
          >
            <span className="flex items-center gap-3">
              <span className={active ? 'text-black' : 'text-zinc-400'}>{item.icon}</span>
              {item.label}
            </span>
            {item.id === 'postulantes' && pendingReviewsCount > 0 && (
              <span className="rounded bg-black text-white px-1.5 py-0.5 text-[10px] font-semibold tabular-nums">
                {pendingReviewsCount}
              </span>
            )}
          </button>
        );
      })}
    </nav>
  );

  return (
    <div className="min-h-screen bg-[#FAFAFA] text-zinc-950 flex">
      {/* Pure White Institutional Sidebar */}
      <aside className="no-print hidden lg:flex lg:flex-col w-64 border-r border-zinc-200 bg-white shrink-0 sticky top-0 h-screen">
        {/* Clean Brand Logo Directly on White (generous size, zero heavy box) */}
        <div className="px-5 py-5 border-b border-zinc-200 flex flex-col items-center text-center">
          <img
            src={BRANDING.mainLogoUrl}
            alt="Logo Corporativo"
            className="h-20 w-auto object-contain"
          />
          <p className="mt-1.5 text-[10px] font-semibold uppercase tracking-[0.18em] text-zinc-500">
            Recursos Humanos
          </p>
        </div>

        {/* Navigation Links */}
        <div className="flex-1 py-5 px-3 overflow-y-auto">{renderNavButtons(false)}</div>

        {/* Clean Institutional Account Footer */}
        <div className="p-4 border-t border-zinc-200 bg-zinc-50/60 space-y-3">
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 rounded border border-zinc-300 bg-white text-black flex items-center justify-center text-xs font-bold uppercase shrink-0">
              {admin.username.slice(0, 2)}
            </div>
            <div className="min-w-0">
              <p className="text-xs font-semibold text-zinc-950 truncate">{admin.full_name}</p>
              <p className="text-[11px] text-zinc-500 truncate">
                {admin.username} · {admin.role}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onLogout}
            className="corp-btn-secondary w-full flex items-center justify-center gap-2 rounded py-2 text-xs font-medium text-zinc-700 hover:text-black"
          >
            <LogOut className="w-3.5 h-3.5" />
            Cerrar sesión
          </button>
        </div>
      </aside>

      {/* Main Content Column */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Minimal White Institutional Topbar */}
        <header className="no-print sticky top-0 z-20 h-16 border-b border-zinc-200 bg-white px-5 sm:px-8 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden corp-btn-secondary p-2 rounded"
            >
              <Menu className="w-4 h-4" />
            </button>
            <div className="flex items-center gap-2.5">
              <img
                src={BRANDING.symbolLogoUrl}
                alt="Símbolo"
                className="lg:hidden h-7 w-7 object-contain"
              />
              <div>
                <h1 className="text-sm sm:text-[15px] font-semibold text-black tracking-tight">
                  {NAV_ITEMS.find((i) => i.id === activeTab)?.label}
                </h1>
                <p className="text-[11px] text-zinc-500 hidden sm:block">
                  Sistema Corporativo de Evaluación y Selección de Personal
                </p>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <span className="hidden md:inline text-[11px] text-zinc-400">
              {new Date().toLocaleDateString('es', {
                weekday: 'long',
                day: 'numeric',
                month: 'long',
                year: 'numeric',
              })}
            </span>
            <button
              type="button"
              onClick={handleRefresh}
              className="corp-btn-secondary inline-flex items-center gap-1.5 rounded px-3 py-1.5 text-xs font-medium"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
              <span className="hidden sm:inline">Actualizar</span>
            </button>
          </div>
        </header>

        <main className="flex-1 p-5 sm:p-8 max-w-[1400px] w-full mx-auto">{children}</main>
      </div>

      {/* Mobile Drawer (Pure White) */}
      {mobileMenuOpen && (
        <div className="no-print fixed inset-0 z-50 lg:hidden flex">
          <div className="fixed inset-0 bg-black/40" onClick={() => setMobileMenuOpen(false)} />
          <div className="relative z-10 w-72 max-w-[85vw] bg-white border-r border-zinc-200 p-5 flex flex-col">
            <div className="flex items-center justify-between pb-4 border-b border-zinc-200">
              <img src={BRANDING.mainLogoUrl} alt="Logo" className="h-14 w-auto object-contain" />
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                className="text-zinc-500 hover:text-black"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="flex-1 py-5">{renderNavButtons(true)}</div>
            <button
              type="button"
              onClick={onLogout}
              className="corp-btn-secondary w-full flex items-center justify-center gap-2 rounded py-2.5 text-xs font-medium"
            >
              <LogOut className="w-4 h-4" />
              Cerrar sesión ({admin.username})
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
