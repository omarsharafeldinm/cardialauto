import { useEffect, type ReactNode } from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { Toaster } from 'sonner';
import { I18nProvider, useI18n } from './lib/i18n';
import { useAuthStatus, useMe } from './lib/hooks';
import { SCREENS, canSee } from '@shared/screens';
import { Layout } from './components/Layout';
import { Loading } from './components/ui';
import { LoginPage, SetupPage } from './pages/Auth';
import { DashboardPage } from './pages/Dashboard';
import { ReportsPage } from './pages/Reports';
import { DesignerPage } from './pages/Designer';
import { BranchesPage } from './pages/Branches';
import { SupervisorsPage } from './pages/Supervisors';
import { RegionsPage } from './pages/Regions';
import { RecipientsPage } from './pages/Recipients';
import { SchedulePage } from './pages/Schedule';
import { SettingsPage } from './pages/Settings';
import { UsersPage } from './pages/Users';
import { ActivityPage } from './pages/Activity';
import { AccountPage } from './pages/Account';
import { CarriersPage } from './pages/Carriers';
import { CarrierReportsPage } from './pages/CarrierReports';
import { AnalyticsOverviewPage } from './pages/analytics/Overview';
import { RatingsPage } from './pages/analytics/Ratings';
import { DeliveryPage } from './pages/analytics/Delivery';
import { PickupsPage } from './pages/analytics/Pickups';
import { WarehousePage } from './pages/analytics/Warehouse';
import { ReturnsPage } from './pages/analytics/Returns';
import { StuckPage } from './pages/analytics/Stuck';
import { StoresPage } from './pages/analytics/Stores';
import { SupervisorsBoardPage } from './pages/analytics/Supervisors';
import { AreasPage } from './pages/analytics/Areas';
import { DemandPage } from './pages/analytics/Demand';
import { ShipmentsPage } from './pages/analytics/Shipments';

function AdminOnly({ children }: { children: ReactNode }) {
  return useMe().role === 'admin' ? <>{children}</> : <Navigate to="/" replace />;
}

/** Opens a screen only for users the administrator gave it to; others go to their first screen. */
function Screen({ id, children }: { id: string; children: ReactNode }) {
  const me = useMe();
  if (canSee(me, id)) return <>{children}</>;
  const first = SCREENS.find((s) => canSee(me, s.id));
  if (!first || first.path === '/' ) return id === 'dashboard' ? <NoAccess /> : <Navigate to="/" replace />;
  return <Navigate to={first.path} replace />;
}

function NoAccess() {
  const { t } = useI18n();
  return (
    <div className="card mx-auto mt-16 max-w-md p-8 text-center" data-testid="no-access">
      <h1 className="text-lg font-semibold text-navy-900">{t('No screens yet', 'لا توجد شاشات بعد')}</h1>
      <p className="mt-2 text-sm text-slate-500">{t('Your administrator has not given you access to any screen. Please contact them.', 'لم يمنحك المدير صلاحية أي شاشة بعد. يرجى التواصل معه.')}</p>
    </div>
  );
}

function Shell() {
  const { data, isLoading, error } = useAuthStatus();
  const { dir } = useI18n();
  const qc = useQueryClient();

  useEffect(() => {
    const onUnauthorized = () => qc.invalidateQueries({ queryKey: ['auth'] });
    window.addEventListener('cardial:unauthorized', onUnauthorized);
    return () => window.removeEventListener('cardial:unauthorized', onUnauthorized);
  }, [qc]);

  useEffect(() => {
    if (data?.appName) document.title = data.appName;
  }, [data?.appName]);

  let content: ReactNode;
  if (isLoading) content = <Loading />;
  else if (error || !data) content = <div className="p-8 text-center text-red-600">Cannot reach the server.</div>;
  else if (data.needsSetup)
    content = (
      <Routes>
        <Route path="*" element={<SetupPage />} />
      </Routes>
    );
  else if (!data.user)
    content = (
      <Routes>
        <Route path="*" element={<LoginPage />} />
      </Routes>
    );
  else
    content = (
      <Routes>
        <Route path="/login" element={<Navigate to="/" replace />} />
        <Route path="/setup" element={<Navigate to="/" replace />} />
        <Route element={<Layout />}>
          <Route index element={<Screen id="dashboard"><DashboardPage /></Screen>} />
          <Route path="reports" element={<Screen id="reports"><ReportsPage /></Screen>} />
          <Route path="designer" element={<Screen id="designer"><DesignerPage /></Screen>} />
          <Route path="delivery-reports" element={<Screen id="deliveryReports"><CarrierReportsPage /></Screen>} />
          <Route path="analytics" element={<Screen id="analytics"><AnalyticsOverviewPage /></Screen>} />
          <Route path="analytics/ratings" element={<Screen id="ratings"><RatingsPage /></Screen>} />
          <Route path="analytics/delivery" element={<Screen id="delivery"><DeliveryPage /></Screen>} />
          <Route path="analytics/pickups" element={<Screen id="pickups"><PickupsPage /></Screen>} />
          <Route path="analytics/warehouse" element={<Screen id="warehouse"><WarehousePage /></Screen>} />
          <Route path="analytics/returns" element={<Screen id="returns"><ReturnsPage /></Screen>} />
          <Route path="analytics/stuck" element={<Screen id="stuck"><StuckPage /></Screen>} />
          <Route path="analytics/stores" element={<Screen id="stores"><StoresPage /></Screen>} />
          <Route path="analytics/supervisors" element={<Screen id="supervisorsBoard"><SupervisorsBoardPage /></Screen>} />
          <Route path="analytics/areas" element={<Screen id="areas"><AreasPage /></Screen>} />
          <Route path="analytics/demand" element={<Screen id="demand"><DemandPage /></Screen>} />
          <Route path="analytics/shipments" element={<Screen id="shipments"><ShipmentsPage /></Screen>} />
          <Route path="carriers" element={<Screen id="carriers"><CarriersPage /></Screen>} />
          <Route path="branches" element={<Screen id="branches"><BranchesPage /></Screen>} />
          <Route path="supervisors" element={<Screen id="supervisors"><SupervisorsPage /></Screen>} />
          <Route path="regions" element={<Screen id="regions"><RegionsPage /></Screen>} />
          <Route path="recipients" element={<Screen id="recipients"><RecipientsPage /></Screen>} />
          <Route path="schedule" element={<AdminOnly><SchedulePage /></AdminOnly>} />
          <Route path="settings" element={<AdminOnly><SettingsPage /></AdminOnly>} />
          <Route path="users" element={<AdminOnly><UsersPage /></AdminOnly>} />
          <Route path="activity" element={<Screen id="activity"><ActivityPage /></Screen>} />
          <Route path="account" element={<AccountPage />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Route>
      </Routes>
    );

  return (
    <>
      {content}
      <Toaster position={dir === 'rtl' ? 'top-left' : 'top-right'} richColors closeButton dir={dir} />
    </>
  );
}

export function App() {
  return (
    <I18nProvider>
      <Shell />
    </I18nProvider>
  );
}
