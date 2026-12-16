import { useState, type ReactNode } from 'react';
import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import clsx from 'clsx';
import {
  Activity, BarChart3, Building2, Gauge, Hourglass, MapPinned, Medal, PackageCheck, Search, Store, Timer, Undo2, UsersRound, Warehouse, CalendarClock, FileImage, FileSpreadsheet, Truck, Globe, KeyRound, LayoutDashboard, LogOut, Map, Menu, MessageCircle, Palette, Settings, ShieldCheck, Users, UserSquare2, X,
} from 'lucide-react';
import { api } from '../lib/api';
import { useI18n } from '../lib/i18n';
import { useMe } from '../lib/hooks';
import { canSee } from '@shared/screens';

interface NavItem {
  to: string;
  icon: ReactNode;
  en: string;
  ar: string;
  admin?: boolean;
  /** Screen id for per-user access (see shared/screens). */
  screen?: string;
}

const NAV: { en: string; ar: string; items: NavItem[] }[] = [
  {
    en: 'Overview',
    ar: 'نظرة عامة',
    items: [
      { to: '/', screen: 'dashboard', icon: <LayoutDashboard />, en: 'Dashboard', ar: 'لوحة التحكم' },
      { to: '/reports', screen: 'reports', icon: <FileImage />, en: 'Reports', ar: 'التقارير' },
      { to: '/designer', screen: 'designer', icon: <Palette />, en: 'Report designer', ar: 'تصميم التقرير' },
      { to: '/delivery-reports', screen: 'deliveryReports', icon: <FileSpreadsheet />, en: 'Delivery reports', ar: 'تقارير شركات الشحن' },
    ],
  },
  {
    en: 'Analytics',
    ar: 'التحليلات',
    items: [
      { to: '/analytics', screen: 'analytics', icon: <Gauge />, en: 'Unified dashboard', ar: 'اللوحة الموحدة' },
      { to: '/analytics/ratings', screen: 'ratings', icon: <Medal />, en: 'Company ratings', ar: 'تقييم شركات الشحن' },
      { to: '/analytics/delivery', screen: 'delivery', icon: <Timer />, en: 'Delivery performance', ar: 'أداء التسليم' },
      { to: '/analytics/pickups', screen: 'pickups', icon: <PackageCheck />, en: 'Pickups & collections', ar: 'الاستلام والتجميع' },
      { to: '/analytics/warehouse', screen: 'warehouse', icon: <Warehouse />, en: 'Warehouse', ar: 'المستودع' },
      { to: '/analytics/returns', screen: 'returns', icon: <Undo2 />, en: 'Failed deliveries & returns', ar: 'التسليم الفاشل والمرتجعات' },
      { to: '/analytics/stuck', screen: 'stuck', icon: <Hourglass />, en: 'Stuck shipments', ar: 'الشحنات المتعطلة' },
      { to: '/analytics/stores', screen: 'stores', icon: <Store />, en: 'Store scorecards', ar: 'بطاقات أداء الفروع' },
      { to: '/analytics/supervisors', screen: 'supervisorsBoard', icon: <UsersRound />, en: 'Supervisors & regions', ar: 'المشرفون والأقاليم' },
      { to: '/analytics/areas', screen: 'areas', icon: <MapPinned />, en: 'Best company per area', ar: 'أفضل شركة لكل منطقة' },
      { to: '/analytics/demand', screen: 'demand', icon: <BarChart3 />, en: 'Demand & operations', ar: 'الطلب والعمليات' },
      { to: '/analytics/shipments', screen: 'shipments', icon: <Search />, en: 'Shipment explorer', ar: 'مستكشف الشحنات' },
    ],
  },
  {
    en: 'Data',
    ar: 'البيانات',
    items: [
      { to: '/branches', screen: 'branches', icon: <Building2 />, en: 'Branches', ar: 'الفروع' },
      { to: '/supervisors', screen: 'supervisors', icon: <UserSquare2 />, en: 'Supervisors', ar: 'المشرفون' },
      { to: '/regions', screen: 'regions', icon: <Map />, en: 'Regions', ar: 'الأقاليم' },
      { to: '/carriers', screen: 'carriers', icon: <Truck />, en: 'Delivery companies', ar: 'شركات الشحن' },
      { to: '/recipients', screen: 'recipients', icon: <MessageCircle />, en: 'Recipients', ar: 'المستلمون' },
    ],
  },
  {
    en: 'System',
    ar: 'النظام',
    items: [
      { to: '/schedule', icon: <CalendarClock />, en: 'Schedule & sequence', ar: 'الجدولة والتسلسل', admin: true },
      { to: '/settings', icon: <Settings />, en: 'Settings', ar: 'الإعدادات', admin: true },
      { to: '/users', icon: <Users />, en: 'Users', ar: 'المستخدمون', admin: true },
      { to: '/activity', screen: 'activity', icon: <Activity />, en: 'Activity log', ar: 'سجل النشاط' },
    ],
  },
];

export function Logo({ variant = 'white', className }: { variant?: 'white' | 'navy' | 'gold'; className?: string }) {
  return <img src={`/brand/logo-${variant}.png`} alt="Cardial" className={className} draggable={false} />;
}

function Sidebar({ onNavigate }: { onNavigate?: () => void }) {
  const { t, lang, setLang } = useI18n();
  const me = useMe();
  const qc = useQueryClient();
  const navigate = useNavigate();

  async function logout() {
    await api.post('/auth/logout').catch(() => undefined);
    qc.clear();
    // Full reload so no cached data from this session survives sign-out.
    window.location.assign('/');
  }

  return (
    <div className="flex h-full flex-col bg-navy-900 text-navy-100">
      <div className="flex items-center gap-3 px-5 pt-6 pb-5">
        <Logo className="h-9 w-auto" />
        <div className="border-s border-white/15 ps-3 leading-tight">
          <div className="text-[11px] font-semibold tracking-[0.18em] text-gold-400 uppercase">SCM</div>
          <div className="text-[11px] text-navy-300">Automation</div>
        </div>
      </div>
      <nav className="scrollbar-thin flex-1 space-y-6 overflow-y-auto px-3 py-2">
        {NAV.map((group) => {
          const items = group.items.filter((i) => (!i.admin || me.role === 'admin') && (!i.screen || canSee(me, i.screen)));
          if (!items.length) return null;
          return (
            <div key={group.en}>
              <div className="px-3 pb-2 text-[11px] font-semibold tracking-wider text-navy-400 uppercase">{t(group.en, group.ar)}</div>
              <ul className="space-y-0.5">
                {items.map((item) => (
                  <li key={item.to}>
                    <NavLink
                      to={item.to}
                      end={item.to === '/' || item.to === '/analytics'}
                      onClick={onNavigate}
                      className={({ isActive }) =>
                        clsx(
                          'group flex items-center gap-3 rounded-xl px-3 py-2 text-sm font-medium transition [&>svg]:size-[18px]',
                          isActive ? 'bg-white/10 text-white shadow-inner [&>svg]:text-gold-400' : 'text-navy-200 hover:bg-white/5 hover:text-white [&>svg]:text-navy-400',
                        )
                      }
                    >
                      {item.icon}
                      {t(item.en, item.ar)}
                    </NavLink>
                  </li>
                ))}
              </ul>
            </div>
          );
        })}
      </nav>
      <div className="space-y-1 border-t border-white/10 p-3">
        <button type="button" onClick={() => setLang(lang === 'ar' ? 'en' : 'ar')} className="flex w-full items-center gap-3 rounded-xl px-3 py-2 text-sm text-navy-200 hover:bg-white/5 hover:text-white" data-testid="lang-toggle">
          <Globe className="size-[18px] text-navy-400" />
          {lang === 'ar' ? 'English' : 'العربية'}
        </button>
        <NavLink to="/account" onClick={onNavigate} className="flex items-center gap-3 rounded-xl px-3 py-2 hover:bg-white/5">
          <div className="flex size-8 items-center justify-center rounded-full bg-gold-500 text-sm font-bold text-white">{(me.displayName || me.username).slice(0, 1).toUpperCase()}</div>
          <div className="min-w-0 flex-1">
            <div className="truncate text-sm font-medium text-white">{me.displayName || me.username}</div>
            <div className="flex items-center gap-1 text-[11px] text-navy-300">
              {me.role === 'admin' ? <ShieldCheck className="size-3 text-gold-400" /> : <KeyRound className="size-3" />}
              {me.role === 'admin' ? t('Administrator', 'مدير النظام') : t('User', 'مستخدم')}
            </div>
          </div>
        </NavLink>
        <button type="button" onClick={logout} className="flex w-full items-center gap-3 rounded-xl px-3 py-2 text-sm text-navy-200 hover:bg-white/5 hover:text-white" data-testid="logout">
          <LogOut className="size-[18px] text-navy-400 rtl:-scale-x-100" />
          {t('Sign out', 'تسجيل الخروج')}
        </button>
      </div>
    </div>
  );
}

export function Layout() {
  const [open, setOpen] = useState(false);
  const { t } = useI18n();
  return (
    <div className="flex h-full">
      <aside className="hidden w-64 shrink-0 lg:block">
        <div className="fixed inset-y-0 w-64">
          <Sidebar />
        </div>
      </aside>
      {open && (
        <div className="fixed inset-0 z-40 lg:hidden">
          <div className="absolute inset-0 bg-navy-950/60" onClick={() => setOpen(false)} />
          <div className="absolute inset-y-0 start-0 w-72">
            <Sidebar onNavigate={() => setOpen(false)} />
          </div>
          <button type="button" aria-label={t('Close menu', 'إغلاق القائمة')} onClick={() => setOpen(false)} className="absolute top-4 end-4 rounded-full bg-white/10 p-2 text-white">
            <X className="size-5" />
          </button>
        </div>
      )}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex items-center gap-3 border-b border-slate-200 bg-white/90 px-4 py-3 backdrop-blur lg:hidden">
          <button type="button" aria-label={t('Open menu', 'فتح القائمة')} onClick={() => setOpen(true)} className="rounded-lg p-1.5 text-slate-600 hover:bg-slate-100">
            <Menu className="size-5" />
          </button>
          <Logo variant="navy" className="h-7 w-auto" />
        </header>
        <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
