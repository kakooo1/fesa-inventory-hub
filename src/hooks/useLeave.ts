import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { supabase } from '@/integrations/supabase/client';
import { notifyRole, notifyUser } from '@/hooks/useDatabase';
import {
  computeBalance,
  describeLeave,
  fmtDays,
  folioText,
  type LeaveDiscount,
  type LeaveKind,
  type LeaveRequest,
  type WorkerData,
} from '@/components/leave/leaveUtils';

const WORKER_FIELDS = 'user_id, name, username, rut, hire_date, vacation_days_per_year, vacation_adjustment, active';

/** Solicitudes de permiso: el admin ve todas; los demás, solo las suyas (lo filtra la base). */
export function useLeaveRequests() {
  return useQuery({
    queryKey: ['leave-requests'],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('leave_requests' as never)
        .select('*')
        .order('created_at', { ascending: false });
      if (error) throw error;
      return (data || []) as unknown as LeaveRequest[];
    },
  });
}

/** Datos laborales de los trabajadores (RUT, fecha de ingreso, días por año, ajuste). */
export function useWorkers() {
  return useQuery({
    queryKey: ['workers'],
    queryFn: async () => {
      const { data, error } = await supabase.from('profiles').select(WORKER_FIELDS).order('name');
      if (error) throw error;
      return (data || []) as unknown as WorkerData[];
    },
  });
}

export interface NewLeave {
  requesterId: string;
  requesterName: string;
  rut: string;
  kind: LeaveKind;
  permitDate?: string;
  reason?: string;
  hourFrom?: string;
  hourTo?: string;
  discount?: LeaveDiscount | null;
  vacationFrom?: string;
  vacationTo?: string;
  days: number;
  workerSignature: string;
}

export function useCreateLeave() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (n: NewLeave) => {
      // Guardar el RUT en el perfil si cambió (cada uno puede actualizar el suyo)
      await supabase.from('profiles').update({ rut: n.rut } as never).eq('user_id', n.requesterId);

      const { data, error } = await supabase
        .from('leave_requests' as never)
        .insert({
          requester_id: n.requesterId,
          requester_name: n.requesterName,
          requester_rut: n.rut,
          kind: n.kind,
          permit_date: n.kind === 'permiso' ? n.permitDate : null,
          reason: n.reason || null,
          hour_from: n.kind === 'permiso' ? n.hourFrom || null : null,
          hour_to: n.kind === 'permiso' ? n.hourTo || null : null,
          discount: n.kind === 'permiso' ? n.discount || null : null,
          vacation_from: n.kind === 'vacaciones' ? n.vacationFrom : null,
          vacation_to: n.kind === 'vacaciones' ? n.vacationTo : null,
          days: n.days,
          worker_signature: n.workerSignature,
        } as never)
        .select('*')
        .single();
      if (error) throw error;
      const created = data as unknown as LeaveRequest;

      // Alerta al administrador con el saldo del trabajador en ese momento
      const [{ data: worker }, { data: all }] = await Promise.all([
        supabase.from('profiles').select(WORKER_FIELDS).eq('user_id', n.requesterId).maybeSingle(),
        supabase.from('leave_requests' as never).select('*').eq('requester_id' as never, n.requesterId as never),
      ]);
      const bal = computeBalance(worker as unknown as WorkerData, (all || []) as unknown as LeaveRequest[]);
      const saldo = bal.hasHireDate
        ? `Saldo de vacaciones: ${fmtDays(bal.available)}${created.days > 0 ? `, quedaría en ${fmtDays(bal.available - created.days)}` : ''}.`
        : 'Sin fecha de ingreso registrada: no se puede calcular su saldo.';
      await notifyRole('admin', {
        title: `Nuevo permiso N° ${folioText(created.folio)}`,
        description: `${n.requesterName}: ${describeLeave(created)}. ${saldo}`,
        type: 'leave',
        leaveRequestId: created.id,
        createdBy: n.requesterId,
      });
      return created;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['leave-requests'] });
      qc.invalidateQueries({ queryKey: ['workers'] });
      toast.success('Solicitud enviada. El administrador te avisará cuando la revise.');
    },
    onError: (e: Error) => toast.error('No se pudo enviar: ' + e.message),
  });
}

export function useDecideLeave() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (p: {
      request: LeaveRequest;
      approve: boolean;
      adminId: string;
      adminName: string;
      signature: string | null;
      comment?: string;
    }) => {
      const { data, error } = await supabase
        .from('leave_requests' as never)
        .update({
          status: p.approve ? 'approved' : 'rejected',
          decided_by: p.adminId,
          decided_by_name: p.adminName,
          decided_at: new Date().toISOString(),
          admin_signature: p.signature,
          admin_comment: p.comment?.trim() || null,
        } as never)
        .eq('id', p.request.id)
        .select('*')
        .single();
      if (error) throw error;
      if (p.request.requester_id) {
        await notifyUser(p.request.requester_id, {
          title: p.approve ? 'Tu permiso fue aprobado' : 'Tu permiso no fue aprobado',
          description: `${describeLeave(p.request)}.${p.comment?.trim() ? ` Comentario: ${p.comment.trim()}` : ''}`,
          type: 'leave',
          leaveRequestId: p.request.id,
          createdBy: p.adminId,
        });
      }
      return data as unknown as LeaveRequest;
    },
    onSuccess: (_d, p) => {
      qc.invalidateQueries({ queryKey: ['leave-requests'] });
      toast.success(p.approve ? 'Permiso aprobado' : 'Permiso rechazado');
    },
    onError: (e: Error) => toast.error('Error: ' + e.message),
  });
}

export function useCancelLeave() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase
        .from('leave_requests' as never)
        .update({ status: 'cancelled' } as never)
        .eq('id', id);
      if (error) throw error;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['leave-requests'] });
      toast.success('Solicitud anulada');
    },
    onError: (e: Error) => toast.error('Error: ' + e.message),
  });
}

/** Admin: RUT, fecha de ingreso, días por año y ajuste de saldo de un trabajador. */
export function useUpdateWorkerData() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (w: { userId: string; rut: string | null; hireDate: string | null; perYear: number; adjustment: number }) => {
      const { data, error } = await supabase
        .from('profiles')
        .update({
          rut: w.rut,
          hire_date: w.hireDate,
          vacation_days_per_year: w.perYear,
          vacation_adjustment: w.adjustment,
        } as never)
        .eq('user_id', w.userId)
        .select('user_id');
      if (error) throw error;
      if (!data?.length) throw new Error('No tienes permiso para modificar estos datos');
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['workers'] });
      toast.success('Datos del trabajador guardados');
    },
    onError: (e: Error) => toast.error('Error: ' + e.message),
  });
}
