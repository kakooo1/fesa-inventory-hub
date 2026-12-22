import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { formatDistanceToNow } from 'date-fns';
import { es } from 'date-fns/locale';
import { Clock, PackageCheck, PackageOpen, CheckCircle2, LogOut, ArrowLeft } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/contexts/AuthContext';
import { cn } from '@/lib/utils';

interface BoardRow {
  id: string;
  folio: number | null;
  stage: 'por_aprobar' | 'preparar' | 'lista' | 'entregada';
  requester: string;
  task_number: string | null;
  created_at: string;
  needed_by: string | null;
  items: string;
}

const COLUMNS: { stage: BoardRow['stage']; title: string; hint: string; Icon: typeof Clock; head: string; card: string }[] = [
  { stage: 'por_aprobar', title: 'Por aprobar', hint: 'Esperando al jefe', Icon: Clock, head: 'bg-amber-500 text-white', card: 'border-amber-300 bg-amber-50' },
  { stage: 'preparar', title: 'Se está preparando', hint: 'Aprobadas, bodega las junta', Icon: PackageOpen, head: 'bg-blue-600 text-white', card: 'border-blue-300 bg-blue-50' },
  { stage: 'lista', title: 'Lista para retirar', hint: 'Pasa a bodega', Icon: PackageCheck, head: 'bg-green-600 text-white', card: 'border-green-400 bg-green-50' },
  { stage: 'entregada', title: 'Entregadas hoy', hint: 'Ya retiradas', Icon: CheckCircle2, head: 'bg-slate-600 text-white', card: 'border-slate-300 bg-slate-50' },
];

/** Pantalla para la TV: solo muestra el estado de las solicitudes y se actualiza sola. */
export default function Pantalla() {
  const { userProfile, signOut } = useAuth();
  const [now, setNow] = useState(new Date());
  useEffect(() => { const t = setInterval(() => setNow(new Date()), 1000); return () => clearInterval(t); }, []);

  const { data: rows = [], isError, dataUpdatedAt } = useQuery({
    queryKey: ['board-requests'],
    queryFn: async () => {
      const { data, error } = await (supabase as any).rpc('board_requests');
      if (error) throw error;
      return (data || []) as BoardRow[];
    },
    refetchInterval: 15000,
    refetchIntervalInBackground: true,
  });

  const isScreen = userProfile?.role === 'pantalla';

  return (
    <div className="min-h-screen bg-slate-100 p-4 lg:p-6 flex flex-col">
      <header className="flex items-center justify-between gap-4 mb-4">
        <div>
          <h1 className="text-3xl lg:text-5xl font-bold tracking-tight">Estado de solicitudes</h1>
          <p className="text-muted-foreground text-sm lg:text-lg">Se actualiza sola cada pocos segundos</p>
        </div>
        <div className="text-right">
          <p className="text-4xl lg:text-6xl font-bold tabular-nums">{now.toLocaleTimeString('es-CL', { hour: '2-digit', minute: '2-digit' })}</p>
          <p className="text-sm lg:text-lg text-muted-foreground capitalize">{now.toLocaleDateString('es-CL', { weekday: 'long', day: 'numeric', month: 'long' })}</p>
        </div>
      </header>

      {isError && (
        <div className="mb-3 rounded-lg bg-red-100 border border-red-300 text-red-800 px-4 py-2 text-lg">
          No se pudo actualizar. Se vuelve a intentar solo; si sigue así, revisa la conexión a internet.
        </div>
      )}

      <div className="grid gap-4 grid-cols-1 md:grid-cols-2 xl:grid-cols-4 flex-1">
        {COLUMNS.map(col => {
          const list = rows.filter(r => r.stage === col.stage);
          return (
            <section key={col.stage} className="rounded-2xl bg-white shadow-sm border flex flex-col overflow-hidden">
              <div className={cn('px-4 py-3 flex items-center justify-between', col.head)}>
                <div className="flex items-center gap-3">
                  <col.Icon className="h-7 w-7" />
                  <div>
                    <h2 className="text-2xl font-bold leading-tight">{col.title}</h2>
                    <p className="text-sm opacity-90">{col.hint}</p>
                  </div>
                </div>
                <span className="text-5xl font-extrabold tabular-nums">{list.length}</span>
              </div>
              <div className="p-3 space-y-3 overflow-y-auto">
                {list.length === 0 && <p className="text-center text-muted-foreground py-8 text-lg">Ninguna</p>}
                {list.map(r => (
                  <article key={r.id} className={cn('rounded-xl border-2 p-3', col.card)}>
                    <div className="flex items-baseline justify-between gap-2">
                      <p className="text-3xl font-extrabold">N° {r.folio ?? '—'}</p>
                      <p className="text-sm text-muted-foreground">{formatDistanceToNow(new Date(r.created_at), { addSuffix: true, locale: es })}</p>
                    </div>
                    <p className="text-xl font-semibold leading-snug">{r.requester}</p>
                    {r.task_number && <p className="text-base text-muted-foreground">Tarea {r.task_number}</p>}
                    <p className="text-base mt-1 leading-snug break-words line-clamp-4">{r.items}</p>
                  </article>
                ))}
              </div>
            </section>
          );
        })}
      </div>

      <footer className="mt-3 flex items-center justify-between text-xs text-muted-foreground">
        <span>{dataUpdatedAt ? `Actualizado ${new Date(dataUpdatedAt).toLocaleTimeString('es-CL')}` : 'Cargando…'}</span>
        {isScreen ? (
          <button onClick={() => signOut()} className="inline-flex items-center gap-1 opacity-50 hover:opacity-100"><LogOut className="h-3 w-3" /> Salir</button>
        ) : (
          <Link to="/" className="inline-flex items-center gap-1 hover:underline"><ArrowLeft className="h-3 w-3" /> Volver al sistema</Link>
        )}
      </footer>
    </div>
  );
}
