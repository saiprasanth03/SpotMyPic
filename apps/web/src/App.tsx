import React, { Suspense, lazy } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { STUDIO_PERMISSIONS } from '@spotmypic/permissions';
import { BrandingProvider } from './hooks/useBranding';
import { AuthProvider, useAuth } from './hooks/useAuth';
import { AppShell } from './components/AppShell';

const LoginPage = lazy(() =>
  import('./routes/LoginPage').then((m) => ({ default: m.LoginPage }))
);
const AcceptInvitationPage = lazy(() =>
  import('./routes/AcceptInvitationPage').then((m) => ({ default: m.AcceptInvitationPage }))
);
const MasterAdminDashboard = lazy(() =>
  import('./master-admin/MasterAdminDashboard').then((m) => ({ default: m.MasterAdminDashboard }))
);
const MasterAdminEventsPage = lazy(() =>
  import('./master-admin/MasterAdminEventsPage').then((m) => ({ default: m.MasterAdminEventsPage }))
);
const MasterAdminStoragePage = lazy(() =>
  import('./master-admin/MasterAdminStoragePage').then((m) => ({ default: m.MasterAdminStoragePage }))
);
const StudioDashboard = lazy(() =>
  import('./studio/StudioDashboard').then((m) => ({ default: m.StudioDashboard }))
);
const StudioEventsPage = lazy(() =>
  import('./studio/StudioEventsPage').then((m) => ({ default: m.StudioEventsPage }))
);
const EventDetailsPage = lazy(() =>
  import('./studio/EventDetailsPage').then((m) => ({ default: m.EventDetailsPage }))
);
const StudioTeamPage = lazy(() =>
  import('./studio/StudioTeamPage').then((m) => ({ default: m.StudioTeamPage }))
);
const StudioRolesPage = lazy(() =>
  import('./studio/StudioRolesPage').then((m) => ({ default: m.StudioRolesPage }))
);
const StudioDevicesPage = lazy(() =>
  import('./studio/StudioDevicesPage').then((m) => ({ default: m.StudioDevicesPage }))
);
const DesktopDownloadPage = lazy(() =>
  import('./studio/DesktopDownloadPage').then((m) => ({ default: m.DesktopDownloadPage }))
);
const PublicEventLandingPage = lazy(() =>
  import('./routes/PublicEventLandingPage').then((m) => ({ default: m.PublicEventLandingPage }))
);

const queryClient = new QueryClient();

function ProtectedRoute({
  allowedActorTypes,
  requiredPermission,
  children,
}: {
  allowedActorTypes: ('platform_admin' | 'studio_user')[];
  requiredPermission?: string;
  children: React.ReactNode;
}) {
  const { t } = useTranslation();
  const { actor, loading } = useAuth();

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center text-sm text-slate-500">
        {t('app.loading')}
      </div>
    );
  }
  if (!actor) {
    return <Navigate to="/login" replace />;
  }
  if (!allowedActorTypes.includes(actor.actorType as 'platform_admin' | 'studio_user')) {
    return <Navigate to={actor.actorType === 'platform_admin' ? '/admin' : '/studio'} replace />;
  }
  if (requiredPermission && !actor.permissions.includes(requiredPermission)) {
    return <Navigate to="/studio" replace />;
  }
  return <AppShell>{children}</AppShell>;
}

function HomeRedirect() {
  const { actor, loading } = useAuth();
  if (loading) return null;
  if (!actor) return <Navigate to="/login" replace />;
  return <Navigate to={actor.actorType === 'platform_admin' ? '/admin' : '/studio'} replace />;
}

export function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <BrandingProvider>
        <AuthProvider>
          <BrowserRouter>
            <Suspense
              fallback={
                <div className="flex min-h-screen items-center justify-center text-sm text-slate-500">
                  Loading workspace...
                </div>
              }
            >
              <Routes>
                <Route path="/login" element={<LoginPage />} />
              <Route path="/accept-invitation" element={<AcceptInvitationPage />} />
              <Route path="/e/:token" element={<PublicEventLandingPage />} />
              <Route
                path="/admin/events"
                element={
                  <ProtectedRoute allowedActorTypes={['platform_admin']}>
                    <MasterAdminEventsPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/admin/storage"
                element={
                  <ProtectedRoute allowedActorTypes={['platform_admin']}>
                    <MasterAdminStoragePage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/admin/*"
                element={
                  <ProtectedRoute allowedActorTypes={['platform_admin']}>
                    <MasterAdminDashboard />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/studio"
                element={
                  <ProtectedRoute allowedActorTypes={['studio_user']}>
                    <StudioDashboard />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/studio/events"
                element={
                  <ProtectedRoute
                    allowedActorTypes={['studio_user']}
                    requiredPermission={STUDIO_PERMISSIONS.EVENTS_READ}
                  >
                    <StudioEventsPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/studio/events/:eventId"
                element={
                  <ProtectedRoute
                    allowedActorTypes={['studio_user']}
                    requiredPermission={STUDIO_PERMISSIONS.EVENTS_READ}
                  >
                    <EventDetailsPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/studio/team"
                element={
                  <ProtectedRoute
                    allowedActorTypes={['studio_user']}
                    requiredPermission={STUDIO_PERMISSIONS.TEAM_READ}
                  >
                    <StudioTeamPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/studio/roles"
                element={
                  <ProtectedRoute
                    allowedActorTypes={['studio_user']}
                    requiredPermission={STUDIO_PERMISSIONS.ROLES_READ}
                  >
                    <StudioRolesPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/studio/devices"
                element={
                  <ProtectedRoute
                    allowedActorTypes={['studio_user']}
                    requiredPermission={STUDIO_PERMISSIONS.DEVICES_READ}
                  >
                    <StudioDevicesPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/studio/desktop-app"
                element={
                  <ProtectedRoute
                    allowedActorTypes={['studio_user']}
                    requiredPermission={STUDIO_PERMISSIONS.STUDIO_READ}
                  >
                    <DesktopDownloadPage />
                  </ProtectedRoute>
                }
              />
              <Route path="*" element={<HomeRedirect />} />
              </Routes>
            </Suspense>
          </BrowserRouter>
        </AuthProvider>
      </BrandingProvider>
    </QueryClientProvider>
  );
}
