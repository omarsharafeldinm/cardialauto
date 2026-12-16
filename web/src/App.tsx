import { useEffect, type ReactNode } from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { Toaster } from 'sonner';
import { I18nProvider, useI18n } from './lib/i18n';
import { useAuthStatus, useMe } from './lib/hooks';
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

function AdminOnly({ children }: { children: ReactNode }) {
  return useMe().role === 'admin' ? <>{children}</> : <Navigate to="/" replace />;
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
          <Route index element={<DashboardPage />} />
          <Route path="reports" element={<ReportsPage />} />
          <Route path="designer" element={<DesignerPage />} />
          <Route path="delivery-reports" element={<CarrierReportsPage />} />
          <Route path="carriers" element={<CarriersPage />} />
          <Route path="branches" element={<BranchesPage />} />
          <Route path="supervisors" element={<SupervisorsPage />} />
          <Route path="regions" element={<RegionsPage />} />
          <Route path="recipients" element={<RecipientsPage />} />
          <Route path="schedule" element={<AdminOnly><SchedulePage /></AdminOnly>} />
          <Route path="settings" element={<AdminOnly><SettingsPage /></AdminOnly>} />
          <Route path="users" element={<AdminOnly><UsersPage /></AdminOnly>} />
          <Route path="activity" element={<ActivityPage />} />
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
