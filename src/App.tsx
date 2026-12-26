import { Toaster } from "@/components/ui/toaster";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, Routes, Route, Navigate } from "react-router-dom";
import { AuthProvider, useAuth } from "@/contexts/AuthContext";
import { useRealtimeProfiles } from "@/hooks/useRealtimeProfiles";
import { ErrorBoundary } from "@/components/ErrorBoundary";
import Dashboard from "./pages/Dashboard";
import SupervisorDashboard from "./pages/SupervisorDashboard";
import TechnicianDashboard from "./pages/TechnicianDashboard";

import Materials from "./pages/Materials";
import Clothing from "./pages/Clothing";
import EPP from "./pages/EPP";
import Tools from "./pages/Tools";
import ImportData from "./pages/ImportData";
import Loans from "./pages/Loans";
import MaterialRequests from "./pages/MaterialRequests";
import Vehicles from "./pages/Vehicles";
import Notifications from "./pages/Notifications";
import HistoryPage from "./pages/History";
import LeavePage from "./pages/Leave";
import FuelPage from "./pages/Fuel";
import FuelRequestPage from "./pages/FuelRequest";
import UsersPage from "./pages/Users";
import Login from "./pages/Login";
import { PdfPreview } from "@/components/PdfPreview";
import Surplus from "./pages/Surplus";
import Pantalla from "./pages/Pantalla";
import NotFound from "./pages/NotFound";
import { Skeleton } from "@/components/ui/skeleton";
import { Button } from "@/components/ui/button";
import { Loader2 } from "lucide-react";

const queryClient = new QueryClient();

function ProtectedRoute({ children, allowedRoles }: { children: React.ReactNode; allowedRoles?: string[] }) {
  const { user, userProfile, loading } = useAuth();
  
  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background">
        <div className="space-y-4 w-64">
          <Skeleton className="h-8 w-full" />
          <Skeleton className="h-4 w-3/4" />
        </div>
      </div>
    );
  }
  
  if (!user) {
    return <Navigate to="/login" replace />;
  }

  // Check role if allowedRoles is specified
  if (allowedRoles && userProfile && !allowedRoles.includes(userProfile.role)) {
    return <Navigate to={userProfile.role === 'pantalla' ? '/pantalla' : '/'} replace />;
  }
  
  return <>{children}</>;
}

/** Espera mientras se sabe quién entró. Nunca muestra un inicio que no es el de ese usuario. */
function LoadingScreen() {
  const { profileFailed, retryProfile, signOut } = useAuth();
  return (
    <div className="min-h-screen flex items-center justify-center bg-background p-6">
      {profileFailed ? (
        <div className="max-w-sm text-center space-y-4" role="alert">
          <p className="text-xl font-bold">No pudimos cargar tu cuenta</p>
          <p className="text-muted-foreground">Revisa tu conexión a internet e intenta de nuevo.</p>
          <div className="flex flex-col gap-2">
            <Button onClick={retryProfile}>Intentar de nuevo</Button>
            <Button variant="outline" onClick={() => signOut()}>Salir</Button>
          </div>
        </div>
      ) : (
        <div className="flex flex-col items-center gap-4" role="status">
          <Loader2 className="h-10 w-10 animate-spin text-primary" aria-hidden="true" />
          <p className="text-lg text-muted-foreground">Cargando…</p>
        </div>
      )}
    </div>
  );
}

function AppRoutes() {
  const { user, userProfile, loading } = useAuth();

  // Con sesión pero sin perfil todavía no se sabe el rol: esperar antes de mostrar cualquier pantalla
  if (loading || (user && !userProfile)) return <LoadingScreen />;

  return (
    <Routes>
      <Route 
        path="/login" 
        element={user ? <Navigate to="/" replace /> : <Login />} 
      />
      <Route 
        path="/" 
        element={
          user && userProfile?.role === 'pantalla' ? (
            <Navigate to="/pantalla" replace />
          ) : user && userProfile?.role === 'supervisor' ? (
            <SupervisorDashboard />
          ) : user && userProfile?.role === 'technician' ? (
            <TechnicianDashboard />
          ) : (
            <ProtectedRoute allowedRoles={['admin', 'secretaria', 'bodeguero']}>
              <Dashboard />
            </ProtectedRoute>
          )
        } 
      />
      <Route
        path="/pantalla"
        element={
          <ProtectedRoute allowedRoles={['pantalla', 'admin', 'secretaria', 'bodeguero', 'supervisor']}>
            <Pantalla />
          </ProtectedRoute>
        }
      />
      <Route
        path="/devoluciones"
        element={
          <ProtectedRoute allowedRoles={['admin', 'secretaria', 'bodeguero']}>
            <Surplus />
          </ProtectedRoute>
        }
      />
      <Route 
        path="/materials" 
        element={
          <ProtectedRoute allowedRoles={['admin', 'secretaria', 'bodeguero', 'supervisor']}>
            <Materials />
          </ProtectedRoute>
        } 
      />
      <Route 
        path="/clothing" 
        element={
          <ProtectedRoute allowedRoles={['admin', 'secretaria', 'bodeguero', 'supervisor']}>
            <Clothing />
          </ProtectedRoute>
        } 
      />
      <Route 
        path="/epp" 
        element={
          <ProtectedRoute allowedRoles={['admin', 'secretaria', 'bodeguero', 'supervisor']}>
            <EPP />
          </ProtectedRoute>
        } 
      />
      <Route 
        path="/tools" 
        element={
          <ProtectedRoute allowedRoles={['admin', 'secretaria', 'bodeguero', 'supervisor']}>
            <Tools />
          </ProtectedRoute>
        } 
      />
      <Route 
        path="/import-data" 
        element={
          <ProtectedRoute allowedRoles={['admin', 'secretaria', 'bodeguero']}>
            <ImportData />
          </ProtectedRoute>
        } 
      />
      <Route 
        path="/loans" 
        element={
          <ProtectedRoute allowedRoles={['admin', 'secretaria', 'supervisor', 'bodeguero']}>
            <Loans />
          </ProtectedRoute>
        } 
      />
      <Route 
        path="/material-requests" 
        element={
          <ProtectedRoute allowedRoles={['admin', 'secretaria', 'supervisor', 'bodeguero', 'technician']}>
            <MaterialRequests />
          </ProtectedRoute>
        } 
      />
      <Route 
        path="/vehicles" 
        element={
          <ProtectedRoute allowedRoles={['admin', 'secretaria', 'bodeguero', 'supervisor']}>
            <Vehicles />
          </ProtectedRoute>
        } 
      />
      <Route
        path="/fuel"
        element={
          <ProtectedRoute allowedRoles={['admin', 'secretaria', 'bodeguero']}>
            <FuelPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/fuel-request"
        element={
          <ProtectedRoute>
            <FuelRequestPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/leave"
        element={
          <ProtectedRoute>
            <LeavePage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/history"
        element={
          <ProtectedRoute>
            <HistoryPage />
          </ProtectedRoute>
        }
      />
      <Route 
        path="/notifications" 
        element={
          <ProtectedRoute>
            <Notifications />
          </ProtectedRoute>
        } 
      />
      <Route 
        path="/users" 
        element={
          <ProtectedRoute allowedRoles={['admin']}>
            <UsersPage />
          </ProtectedRoute>
        } 
      />
      <Route path="*" element={<NotFound />} />
    </Routes>
  );
}

function AppWithRealtime() {
  // Initialize realtime listeners globally
  useRealtimeProfiles();
  
  return <AppRoutes />;
}

const App = () => (
  <ErrorBoundary>
    <QueryClientProvider client={queryClient}>
      <TooltipProvider>
        <AuthProvider>
          <Toaster />
          <Sonner />
          <BrowserRouter>
            <AppWithRealtime />
            <PdfPreview />
          </BrowserRouter>
        </AuthProvider>
      </TooltipProvider>
    </QueryClientProvider>
  </ErrorBoundary>
);

export default App;
