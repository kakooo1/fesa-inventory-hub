import { AlertCircle } from 'lucide-react';
import { MainLayout } from '@/components/layout/MainLayout';
import { MyRequestsPanel } from '@/components/requests/RequestsPanel';
import { QuickActions } from '@/components/requests/QuickActions';
import { PageHeader } from '@/components/ui/page-header';
import { useAuth } from '@/contexts/AuthContext';

export default function TechnicianDashboard() {
  const { userProfile } = useAuth();

  return (
    <MainLayout>
      <PageHeader
        title={`Hola, ${userProfile?.name?.split(' ')[0] || ''}`}
        description="Este es tu resumen del día"
      />

      <QuickActions />
      <MyRequestsPanel hideActions />

      {/* Ayuda */}
      <div className="bg-blue-50 border border-blue-200 rounded-lg p-6">
        <div className="flex items-start gap-3">
          <AlertCircle className="h-5 w-5 text-blue-600 flex-shrink-0 mt-0.5" />
          <div>
            <h3 className="font-semibold text-blue-900 mb-1">¿Cómo funciona?</h3>
            <ol className="text-base text-blue-900 space-y-1 list-decimal list-inside">
              <li>Pulsa “Pedir materiales” (se gastan) o “Pedir herramientas” (préstamo o cambio), busca lo que necesitas y envía la solicitud.</li>
              <li>Tu jefe la aprueba y el bodeguero la prepara. Te llegará un aviso.</li>
              <li>Cuando diga “¡Lista para retirar!”, pasa a bodega y firma la entrega.</li>
              <li>Si te prestaron herramientas, devuélvelas antes de la fecha indicada.</li>
            </ol>
          </div>
        </div>
      </div>
    </MainLayout>
  );
}
