import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { toast } from 'sonner';

/** "N° 12" de una solicitud (o "#abcd1234" si es antigua). */
async function reqLabel(id: string): Promise<string> {
  const { data } = await supabase.from('material_requests').select('folio' as never).eq('id', id).maybeSingle();
  const f = (data as { folio?: number | null } | null)?.folio;
  return f != null ? `N° ${f}` : `#${id.slice(0, 8)}`;
}

export interface InventoryItem {
  id: string;
  name: string;
  category: 'material' | 'tool' | 'equipment' | 'clothing' | 'epp';
  quantity: number;
  available_quantity: number;
  unit: string;
  min_stock: number;
  location: string;
  description: string | null;
  subcategory?: string | null;
  returnable?: boolean;
  created_at: string;
  updated_at: string;
}

export interface Loan {
  id: string;
  item_id: string;
  quantity: number;
  borrowed_by: string;
  borrower_name?: string;
  borrowed_at: string;
  expected_return: string;
  returned_at: string | null;
  returned_quantity?: number | null;
  notes: string | null;
  created_by: string | null;
  item?: InventoryItem;
}

export interface Vehicle {
  id: string;
  plate: string;
  brand: string;
  model: string;
  year: number;
  current_km: number;
  vehicle_type?: 'vehicle' | 'alzahombre' | 'yale' | 'otro';
  meter_unit?: 'km' | 'hrs';
  status: 'ok' | 'maintenance' | 'inactive';
  assigned_to: string | null;
  last_maintenance: string | null;
  next_maintenance_km: number | null;
  technical_review_date: string | null;
  created_at: string;
  updated_at: string;
}

export interface Maintenance {
  id: string;
  vehicle_id: string;
  type: string;
  description: string;
  km_at_maintenance: number;
  date: string;
  cost: number;
  performed_by: string;
  created_by: string | null;
  next_maintenance_km?: number;
}

export interface Profile {
  id: string;
  user_id: string;
  name: string;
  email: string;
  username?: string | null;
  notify_email?: string | null;
  notify_email_enabled?: boolean | null;
  active: boolean;
  created_at: string;
  updated_at: string;
}

export interface UserRole {
  id: string;
  user_id: string;
  role: 'admin' | 'supervisor' | 'technician' | 'bodeguero' | 'secretaria' | 'pantalla';
}


// ============ ALERTAS (helpers) ============
type AppRole = 'admin' | 'supervisor' | 'technician' | 'bodeguero' | 'secretaria' | 'pantalla';
interface AlertInput {
  title: string;
  description: string;
  type?: 'material_request' | 'vehicle_report' | 'loan' | 'leave' | 'fuel';
  requestId?: string | null;
  leaveRequestId?: string | null;
  createdBy?: string | null;
}

/** Alerta para todos los usuarios de un rol. Nunca interrumpe el flujo si falla. */
export async function notifyRole(role: AppRole, a: AlertInput) {
  const { error } = await supabase.from('notifications').insert({
    recipient_role: role,
    title: a.title,
    message: a.description,
    description: a.description,
    notification_type: a.type ?? 'material_request',
    material_request_id: a.requestId ?? null,
    leave_request_id: a.leaveRequestId ?? null,
    created_by: a.createdBy ?? null,
  } as never);
  if (error) console.error('No se pudo crear la alerta:', error.message);
}

/** Alerta solo para una persona (la ve únicamente ella). */
export async function notifyUser(userId: string, a: AlertInput) {
  const { data: r } = await supabase.from('user_roles').select('role').eq('user_id', userId).maybeSingle();
  if (!r?.role) return;
  const { error } = await supabase.from('notifications').insert({
    recipient_role: r.role,
    recipient_id: userId,
    title: a.title,
    message: a.description,
    description: a.description,
    notification_type: a.type ?? 'material_request',
    material_request_id: a.requestId ?? null,
    leave_request_id: a.leaveRequestId ?? null,
    created_by: a.createdBy ?? null,
  } as never);
  if (error) console.error('No se pudo crear la alerta:', error.message);
}

async function getProfileName(userId: string) {
  const { data } = await supabase.from('profiles').select('name').eq('user_id', userId).maybeSingle();
  return data?.name || 'Un usuario';
}

/** Genera alertas de préstamos vencidos (una sola vez por préstamo). */
export async function checkOverdueLoans() {
  const { error } = await supabase.rpc('notify_overdue_loans' as never);
  if (error) console.error('No se pudieron revisar préstamos vencidos:', error.message);
}

// ============ INVENTORY ITEMS ============
export function useInventoryItems(category?: 'material' | 'tool' | 'equipment' | 'clothing' | 'epp') {
  return useQuery({
    queryKey: ['inventory-items', category],
    queryFn: async () => {
      let query = supabase.from('inventory_items').select('*').order('name');
      if (category) {
        query = query.eq('category', category);
      }
      const { data, error } = await query;
      if (error) throw error;
      return data as InventoryItem[];
    },
    staleTime: 1000 * 60 * 5, // 5 minutos
    gcTime: 1000 * 60 * 10, // 10 minutos (antes era cacheTime)
  });
}

export function useCreateInventoryItem() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (item: Omit<InventoryItem, 'id' | 'created_at' | 'updated_at'>) => {
      const { data, error } = await supabase
        .from('inventory_items')
        .insert(item)
        .select()
        .single();
      if (error) throw error;
      return data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['inventory-items'] });
      toast.success('Artículo agregado correctamente');
    },
    onError: (error) => {
      toast.error('Error al agregar: ' + error.message);
    },
  });
}

export function useUpdateInventoryItem() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, ...item }: Partial<InventoryItem> & { id: string }) => {
      let before: number | null = null;
      if (item.available_quantity !== undefined) {
        const { data: prev, error: prevError } = await supabase.from('inventory_items').select('available_quantity').eq('id', id).single();
        if (prevError) throw prevError;
        before = Number(prev.available_quantity);
      }
      const { data, error } = await supabase
        .from('inventory_items')
        .update(item)
        .eq('id', id)
        .select()
        .single();
      if (error) throw error;
      const after = Number(data.available_quantity);
      if (before !== null && after !== before) {
        // Deja registro de quién cambió el stock a mano
        await supabase.from('stock_history').insert({
          material_id: id,
          quantity_change: Math.round((after - before) * 1000) / 1000,
          previous_quantity: before,
          new_quantity: after,
          change_type: 'adjustment',
          changed_by: (await supabase.auth.getUser()).data.user?.id ?? null,
          notes: 'Stock corregido a mano',
        } as never);
      }
      return data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['stock-history'] });
      queryClient.invalidateQueries({ queryKey: ['inventory-items'] });
      toast.success('Artículo actualizado');
    },
    onError: (error) => {
      toast.error('Error al actualizar: ' + error.message);
    },
  });
}

export function useDeleteInventoryItem() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      // Check if there are active loans for this item
      const { data: activeLoans } = await supabase
        .from('loans')
        .select('id')
        .eq('item_id', id)
        .is('returned_at', null);

      if (activeLoans && activeLoans.length > 0) {
        throw new Error('No se puede eliminar este artículo porque tiene préstamos activos. Devuelve todos los préstamos primero.');
      }

      // Try to delete
      const { error } = await supabase.from('inventory_items').delete().eq('id', id);
      if (error) {
        // Check if it's a foreign key constraint error
        if (error.message.includes('foreign key constraint')) {
          throw new Error('No se puede eliminar este artículo porque está siendo usado en solicitudes de materiales. Cancela o rechaza las solicitudes primero.');
        }
        throw error;
      }
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['inventory-items'] });
      toast.success('Artículo eliminado');
    },
    onError: (error) => {
      toast.error('Error al eliminar: ' + (error as Error).message);
    },
  });
}

// ============ LOANS ============
/** Préstamos generados por una solicitud (herramientas). */
export function useRequestLoans(requestId: string | null | undefined) {
  return useQuery({
    queryKey: ['loans', 'request', requestId],
    enabled: !!requestId,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('loans')
        .select('*, inventory_items(*)')
        .eq('request_id' as never, requestId as never)
        .order('borrowed_at', { ascending: true });
      if (error) throw error;
      return (data || []).map(loan => ({
        ...loan,
        item: loan.inventory_items as InventoryItem,
      })) as unknown as (Loan & { item: InventoryItem; request_id: string | null })[];
    },
  });
}

export function useLoans() {
  return useQuery({
    queryKey: ['loans'],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('loans')
        .select('*, inventory_items(*)')
        .order('borrowed_at', { ascending: false });
      if (error) throw error;
      return data.map(loan => ({
        ...loan,
        item: loan.inventory_items as InventoryItem,
      })) as (Loan & { item: InventoryItem })[];
    },
  });
}

export function useCreateLoan() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (loan: { item_id: string; quantity: number; borrowed_by: string; expected_return: string; notes?: string }) => {
      // First get the current item
      const { data: item, error: itemError } = await supabase
        .from('inventory_items')
        .select('available_quantity')
        .eq('id', loan.item_id)
        .single();
      
      if (itemError) throw itemError;
      
      // Create the loan
      const { data, error } = await supabase
        .from('loans')
        .insert(loan)
        .select()
        .single();
      if (error) throw error;

      // Update available quantity
      await supabase
        .from('inventory_items')
        .update({ available_quantity: item.available_quantity - loan.quantity })
        .eq('id', loan.item_id);

      return data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['loans'] });
      queryClient.invalidateQueries({ queryKey: ['inventory-items'] });
      toast.success('Préstamo registrado');
    },
    onError: (error) => {
      toast.error('Error al registrar préstamo: ' + error.message);
    },
  });
}

export function useReturnLoan() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, item_id, quantity, returned }: { id: string; item_id: string; quantity: number; returned?: number }) => {
      const back = Math.max(0, Math.min(Number(quantity), returned ?? Number(quantity)));
      // Get the loan to capture who returned it
      const { data: loan } = await supabase
        .from('loans')
        .select('*')
        .eq('id', id)
        .single();

      // Update the loan
      const { error } = await supabase
        .from('loans')
        .update({ returned_at: new Date().toISOString(), returned_quantity: back } as never)
        .eq('id', id);
      if (error) throw error;

      // Get current available quantity
      const { data: item, error: itemError } = await supabase
        .from('inventory_items')
        .select('*')
        .eq('id', item_id)
        .single();
      
      if (itemError) throw itemError;

      const newAvailableQty = Number(item.available_quantity) + back;

      // Restore available quantity
      if (back > 0) {
        await supabase
          .from('inventory_items')
          .update({ available_quantity: newAvailableQty })
          .eq('id', item_id);
      }

      // Create stock history entry for the return
      if (loan && back > 0) {
        await supabase
          .from('stock_history')
          .insert({
            material_id: item_id,
            quantity_change: back,
            previous_quantity: item.available_quantity,
            new_quantity: newAvailableQty,
            change_type: 'return',
            changed_by: (await supabase.auth.getUser()).data.user?.id ?? null,
            notes: `Devolución de préstamo #${id.slice(0, 8)}`,
          } as never);
      }
      if (loan) {

        const who = (loan as { borrower_name?: string | null }).borrower_name || loan.borrowed_by;
        const q = (n: number) => n.toLocaleString('es-CL', { maximumFractionDigits: 3 });
        const msg = back >= Number(quantity)
          ? `${who} devolvió ${q(back)} x "${item.name}"`
          : `${who} devolvió ${q(back)} de ${q(Number(quantity))} x "${item.name}" (${q(Number(quantity) - back)} usado)`;
        await notifyRole('bodeguero', { title: 'Devolución registrada', description: msg, type: 'loan' });
        await notifyRole('admin', { title: 'Devolución registrada', description: msg, type: 'loan' });
      }
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['loans'] });
      queryClient.invalidateQueries({ queryKey: ['inventory-items'] });
      queryClient.invalidateQueries({ queryKey: ['stock-history'] });
      toast.success('Devolución registrada');
    },
    onError: (error) => {
      toast.error('Error: ' + error.message);
    },
  });
}

// ============ VEHICLES ============
export function useVehicles() {
  return useQuery({
    queryKey: ['vehicles'],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('vehicles')
        .select('*')
        .order('plate');
      if (error) throw error;
      return data as Vehicle[];
    },
  });
}

export function useCreateVehicle() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (vehicle: Omit<Vehicle, 'id' | 'created_at' | 'updated_at'>) => {
      const { data, error } = await supabase
        .from('vehicles')
        .insert(vehicle)
        .select()
        .single();
      if (error) throw error;
      return data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['vehicles'] });
      toast.success('Vehículo agregado');
    },
    onError: (error) => {
      toast.error('Error: ' + error.message);
    },
  });
}

export function useUpdateVehicle() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, ...vehicle }: Partial<Vehicle> & { id: string }) => {
      const { data, error } = await supabase
        .from('vehicles')
        .update(vehicle)
        .eq('id', id)
        .select()
        .single();
      if (error) throw error;
      return data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['vehicles'] });
      toast.success('Vehículo actualizado');
    },
    onError: (error) => {
      toast.error('Error: ' + error.message);
    },
  });
}

export function useDeleteVehicle() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.from('vehicles').delete().eq('id', id);
      if (error) throw error;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['vehicles'] });
      toast.success('Vehículo eliminado');
    },
    onError: (error) => {
      toast.error('Error: ' + error.message);
    },
  });
}

// ============ MAINTENANCES ============
export function useMaintenances(vehicleId?: string) {
  return useQuery({
    queryKey: ['maintenances', vehicleId],
    queryFn: async () => {
      let query = supabase.from('maintenances').select('*').order('date', { ascending: false });
      if (vehicleId) {
        query = query.eq('vehicle_id', vehicleId);
      }
      const { data, error } = await query;
      if (error) throw error;
      return data as Maintenance[];
    },
  });
}

export function useCreateMaintenance() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (maintenance: Omit<Maintenance, 'id' | 'created_by'>) => {
      // Separar next_maintenance_km para no enviarlo a la tabla maintenances
      const { next_maintenance_km, ...maintenanceData } = maintenance;
      
      const { data, error } = await supabase
        .from('maintenances')
        .insert(maintenanceData)
        .select()
        .single();
      if (error) throw error;

      // Update vehicle km and last maintenance
      const updateData: any = { 
        current_km: maintenance.km_at_maintenance,
        last_maintenance: maintenance.date,
      };
      
      // Si se proporcionó next_maintenance_km, actualizar también eso
      if (next_maintenance_km !== undefined) {
        updateData.next_maintenance_km = next_maintenance_km;
      }

      await supabase
        .from('vehicles')
        .update(updateData)
        .eq('id', maintenance.vehicle_id);

      return data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['maintenances'] });
      queryClient.invalidateQueries({ queryKey: ['vehicles'] });
      toast.success('Mantención registrada');
    },
    onError: (error) => {
      toast.error('Error: ' + error.message);
    },
  });
}

// ============ PROFILES & USERS ============
export function useProfiles() {
  return useQuery({
    queryKey: ['profiles'],
    queryFn: async () => {
      const { data: profiles, error: profilesError } = await supabase
        .from('profiles')
        .select('*')
        .order('name');
      if (profilesError) throw profilesError;

      const { data: roles, error: rolesError } = await supabase
        .from('user_roles')
        .select('*');
      if (rolesError) throw rolesError;

      return profiles.map(profile => {
        const userRole = roles.find(r => r.user_id === profile.user_id);
        return {
          ...profile,
          role: (userRole?.role as 'admin' | 'supervisor' | 'technician' | 'bodeguero' | 'secretaria' | 'pantalla') || 'technician',
        };
      });
    },
  });
}

export function useCurrentUserProfile() {
  return useQuery({
    queryKey: ['current-profile'],
    queryFn: async () => {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) return null;

      const { data: profile, error: profileError } = await supabase
        .from('profiles')
        .select('*')
        .eq('user_id', user.id)
        .maybeSingle();
      
      if (profileError) throw profileError;
      if (!profile) return null;

      const { data: roleData, error: roleError } = await supabase
        .from('user_roles')
        .select('role')
        .eq('user_id', user.id)
        .maybeSingle();

      if (roleError) throw roleError;

      return {
        ...profile,
        role: roleData?.role || 'technician',
      };
    },
  });
}

export function useUpdateProfile() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ userId, name, active, username }: { userId: string; name: string; active: boolean; username?: string }) => {
      const changes: Record<string, unknown> = { name, active };
      if (username !== undefined) changes.username = username.trim().toLowerCase();
      const { data, error } = await supabase
        .from('profiles')
        .update(changes as never)
        .eq('user_id', userId)
        .select('id');
      if (error) {
        if (error.code === '23505') throw new Error('Ese nombre de usuario ya está en uso. Elige otro.');
        throw error;
      }
      if (!data || data.length === 0) throw new Error('No tienes permiso para modificar este usuario');
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['profiles'] });
      queryClient.invalidateQueries({ queryKey: ['current-profile'] });
      toast.success('Perfil actualizado');
    },
    onError: (error) => {
      toast.error('Error: ' + error.message);
    },
  });
}

export function useUpdateUserRole() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ userId, role }: { userId: string; role: 'admin' | 'supervisor' | 'technician' | 'bodeguero' | 'secretaria' | 'pantalla' }) => {
      // Delete existing role(s) for this user
      const { error: deleteError } = await supabase
        .from('user_roles')
        .delete()
        .eq('user_id', userId);
      
      if (deleteError) throw deleteError;

      // Insert new role
      const { error: insertError } = await supabase
        .from('user_roles')
        .insert({ user_id: userId, role });
      
      if (insertError) throw insertError;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['profiles'] });
      queryClient.invalidateQueries({ queryKey: ['current-profile'] });
      toast.success('Rol actualizado');
    },
    onError: (error) => {
      toast.error('Error al actualizar rol: ' + error.message);
    },
  });
}

export function useDeleteUser() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (userId: string) => {
      // Call the database function to delete the user
      // This will handle deleting from auth.users and cascade to profiles and user_roles
      const { error } = await supabase.rpc('delete_user', { user_id: userId });
      
      if (error) throw error;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['profiles'] });
      toast.success('Usuario eliminado correctamente');
    },
    onError: (error: any) => {
      console.error('Error deleting user:', error);
      toast.error('Error al eliminar usuario: ' + (error.message || 'Error desconocido'));
    },
  });
}

export function useCreateUser() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ username, email, password, name, role }: { username: string; email?: string; password: string; name: string; role: 'admin' | 'supervisor' | 'technician' | 'bodeguero' | 'secretaria' | 'pantalla' }) => {
      // La creación de usuarios requiere la service role key, que nunca debe ir en el navegador.
      // Se delega a la Cloudflare Pages Function /api/create-user.
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) throw new Error('No estás autenticado');

      const response = await fetch('/api/create-user', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${session.access_token}`,
        },
        body: JSON.stringify({ username, email, password, name, role }),
      });

      const data = await response.json();
      if (!response.ok) {
        throw new Error(data.error || 'Error al crear usuario');
      }

      return data.user;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['profiles'] });
      toast.success('Usuario creado correctamente');
    },
    onError: (error: any) => {
      console.error('Error creating user:', error);
      toast.error('Error al crear usuario: ' + (error.message || 'Error desconocido'));
    },
  });
}

// ============ MATERIAL REQUESTS ============
export interface MaterialRequest {
  id: string;
  requester_id: string;
  status: 'pending' | 'approved' | 'rejected' | 'dispatched' | 'returned' | 'completed';
  request_date: string;
  approved_by: string | null;
  approved_date: string | null;
  ready_for_pickup: boolean;
  ready_for_pickup_date: string | null;
  picked_up: boolean;
  picked_up_date: string | null;
  needed_by: string | null;
  expected_return: string | null;
  task_number?: string | null;
  folio?: number | null;
  picked_up_by?: string | null;
  picked_up_at?: string | null;
  rejected_date?: string | null;
  receiver_name?: string | null;
  receiver_signature?: string | null;
  deliverer_signature?: string | null;
  /** Comentario del jefe o la secretaria, aparte de las notas de quien pide. */
  admin_comment?: string | null;
  admin_comment_by?: string | null;
  admin_comment_at?: string | null;
  notes: string | null;
  created_at: string;
  updated_at: string;
}

export interface MaterialRequestItem {
  id: string;
  request_id: string;
  material_id: string;
  quantity_requested: number;
  quantity_approved: number | null;
  quantity_dispatched: number | null;
  /** Cambio por desgaste: queda a cargo del trabajador, no se devuelve. */
  is_exchange?: boolean;
  old_tool_received?: boolean | null;
  /** Refrigerante: peso de la bombona al salir y al volver, y kilos usados. */
  weight_out?: number | null;
  weight_in?: number | null;
  used_kg?: number | null;
  notes: string | null;
  created_at: string;
  updated_at: string;
  inventory_items?: InventoryItem; // Joined data
}

export interface MaterialRequestWithItems extends MaterialRequest {
  material_request_items?: MaterialRequestItem[];
  requester?: Profile; // Joined data
  approver?: Profile; // Joined data
}

export interface StockHistory {
  id: string;
  material_id: string;
  quantity_change: number;
  previous_quantity: number;
  new_quantity: number;
  operation_type: 'entry' | 'approval' | 'dispatch' | 'adjustment' | 'return';
  related_request_id: string | null;
  performed_by: string;
  notes: string | null;
  created_at: string;
}

// Queries
export function useMaterialRequests(status?: string, requester_id?: string) {
  return useQuery({
    queryKey: ['material-requests', status, requester_id],
    queryFn: async () => {
      let query = supabase
        .from('material_requests')
        .select('*, profiles!requester_id(id, name, email), approved_by_profile:profiles!approved_by(id, name, email), material_request_items(*, inventory_items(*))')
        .order('request_date', { ascending: false });
      
      if (status) {
        query = query.eq('status', status);
      }
      if (requester_id) {
        query = query.eq('requester_id', requester_id);
      }
      
      const { data, error } = await query;
      if (error) throw error;
      
      return data as MaterialRequestWithItems[];
    },
    staleTime: 1000 * 60 * 2, // 2 minutos
    gcTime: 1000 * 60 * 5, // 5 minutos
  });
}

export function useMaterialRequestDetail(requestId: string) {
  return useQuery({
    queryKey: ['material-request', requestId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('material_requests')
        .select('*, profiles!requester_id(id, name, email), approved_by_profile:profiles!approved_by(id, name, email), material_request_items(*, inventory_items(*))')
        .eq('id', requestId)
        .single();
      
      if (error) throw error;
      return data as MaterialRequestWithItems;
    },
  });
}

export function useStockHistory(materialId?: string) {
  return useQuery({
    queryKey: ['stock-history', materialId],
    queryFn: async () => {
      let query = supabase
        .from('stock_history')
        .select('*')
        .order('created_at', { ascending: false });
      
      if (materialId) {
        query = query.eq('material_id', materialId);
      }
      
      const { data, error } = await query;
      if (error) throw error;
      return data as StockHistory[];
    },
  });
}

// Mutations
export function useCreateMaterialRequest() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({
      requester_id,
      items,
      notes,
      needed_by,
      expected_return,
      task_number,
    }: {
      requester_id: string;
      items: Array<{ material_id: string; quantity_requested: number; notes?: string; is_exchange?: boolean }>;
      notes?: string;
      needed_by?: string | null;
      expected_return?: string | null;
      task_number?: string | null;
    }) => {
      // Create the request
      const { data: request, error: requestError } = await supabase
        .from('material_requests')
        .insert({
          requester_id,
          notes,
          status: 'pending',
          needed_by: needed_by || null,
          expected_return: expected_return || null,
          task_number: task_number?.trim() || null,
        } as never)
        .select()
        .single();

      if (requestError) throw requestError;

      // Create the items
      const itemsToInsert = items.map(item => ({
        request_id: request.id,
        material_id: item.material_id,
        quantity_requested: item.quantity_requested,
        notes: item.notes,
        is_exchange: !!item.is_exchange,
      }));

      const { error: itemsError } = await supabase
        .from('material_request_items')
        .insert(itemsToInsert);

      if (itemsError) throw itemsError;

      // Avisar al jefe (aprueba) y al bodeguero (ve lo que viene)
      const requesterName = await getProfileName(requester_id);
      const alert = {
        title: 'Nueva solicitud de materiales',
        description: `${requesterName} pidió ${items.length} producto(s)${notes ? `: ${notes}` : ''}`,
        requestId: request.id,
        createdBy: requester_id,
      };
      await notifyRole('admin', alert);
      await notifyRole('bodeguero', alert);

      return request;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['material-requests'] });
      queryClient.invalidateQueries({ queryKey: ['notifications'] });
      toast.success('Solicitud creada correctamente');
    },
    onError: (error) => {
      toast.error('Error al crear solicitud: ' + error.message);
    },
  });
}

/** Corrige una solicitud que sigue pendiente (productos, cantidades, fechas, tarea, notas). */
export function useEditMaterialRequest() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (p: {
      request_id: string;
      items: Array<{ material_id: string; quantity_requested: number; notes?: string; is_exchange?: boolean }>;
      notes?: string;
      needed_by?: string | null;
      expected_return?: string | null;
      task_number?: string | null;
    }) => {
      const { error } = await (supabase as any).rpc('edit_material_request', {
        p_request_id: p.request_id,
        p_items: p.items.map(i => ({ material_id: i.material_id, quantity_requested: i.quantity_requested, notes: i.notes ?? '', is_exchange: !!i.is_exchange })),
        p_notes: p.notes ?? '',
        p_needed_by: p.needed_by || null,
        p_expected_return: p.expected_return || null,
        p_task_number: p.task_number ?? '',
      });
      if (error) throw error;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['material-requests'] });
      queryClient.invalidateQueries({ queryKey: ['material-request'] });
      queryClient.invalidateQueries({ queryKey: ['notifications'] });
      toast.success('Solicitud modificada');
    },
    onError: (error) => {
      toast.error('No se pudo modificar: ' + error.message);
    },
  });
}

/** Guarda el comentario que va junto con la aprobación o el rechazo. Devuelve el texto para el aviso. */
async function saveRequestComment(requestId: string, comment?: string): Promise<string> {
  const text = comment?.trim();
  if (!text) return '';
  const { error } = await supabase.rpc('comment_material_request' as never, { p_request_id: requestId, p_comment: text, p_notify: false } as never);
  if (error) throw error;
  return ` Comentario: “${text}”`;
}

/** Comentario del jefe en cualquier momento; avisa a quien pidió. */
export function useCommentMaterialRequest() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ requestId, comment }: { requestId: string; comment: string }) => {
      const { error } = await supabase.rpc('comment_material_request' as never, { p_request_id: requestId, p_comment: comment, p_notify: true } as never);
      if (error) throw error;
    },
    onSuccess: (_d, v) => {
      queryClient.invalidateQueries({ queryKey: ['material-requests'] });
      toast.success(v.comment.trim() ? 'Comentario enviado' : 'Comentario borrado');
    },
    onError: (error) => {
      toast.error('No se pudo guardar el comentario: ' + error.message);
    },
  });
}

export function useApproveMaterialRequest() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({
      requestId,
      approvedBy,
      partialApprovals,
      comment,
    }: {
      requestId: string;
      approvedBy: string;
      comment?: string;
      partialApprovals?: Array<{ itemId: string; quantity: number }>;
    }) => {
      const said = await saveRequestComment(requestId, comment);

      // Get request with items including inventory details
      const { data: request, error: requestError } = await supabase
        .from('material_requests')
        .select('*, material_request_items(*, inventory_items(*))')
        .eq('id', requestId)
        .single();

      if (requestError) throw requestError;

      // Update each request item and deduct from stock
      for (const item of request.material_request_items) {
        const approvedQty = partialApprovals?.find(pa => pa.itemId === item.id)?.quantity || item.quantity_requested;

        // Update request item
        await supabase
          .from('material_request_items')
          .update({ quantity_approved: approvedQty })
          .eq('id', item.id);

        // Get current inventory
        const { data: material, error: matError } = await supabase
          .from('inventory_items')
          .select('*')
          .eq('id', item.material_id)
          .single();

        if (matError) throw matError;

        const newAvailableQty = Math.max(0, material.available_quantity - approvedQty);

        // Update inventory
        await supabase
          .from('inventory_items')
          .update({ available_quantity: newAvailableQty })
          .eq('id', item.material_id);

        // Create stock history entry
        await supabase
          .from('stock_history')
          .insert({
            material_id: item.material_id,
            quantity_change: -approvedQty,
            previous_quantity: material.available_quantity,
            new_quantity: newAvailableQty,
            change_type: 'request_approved',
            changed_by: approvedBy,
            notes: `Solicitud ${await reqLabel(requestId)}: ${approvedQty} unidades`,
          } as never);

      }

      // Update request status
      const { data: updatedRequest, error: updateError } = await supabase
        .from('material_requests')
        .update({
          status: 'approved',
          approved_by: approvedBy,
          approved_date: new Date().toISOString(),
        })
        .eq('id', requestId)
        .select()
        .single();

      if (updateError) throw updateError;

      // Avisar al bodeguero (prepara) y a quien pidió (ya está aprobada)
      await notifyRole('bodeguero', {
        title: 'Solicitud aprobada: preparar despacho',
        description: `La solicitud ${await reqLabel(requestId)} fue aprobada. Prepara los materiales para retiro.`,
        requestId,
        createdBy: approvedBy,
      });
      await notifyUser(request.requester_id, {
        title: 'Tu solicitud fue aprobada',
        description: 'El bodeguero está preparando tus materiales. Te avisaremos cuando estén listos para retiro.' + said,
        requestId,
        createdBy: approvedBy,
      });

      return updatedRequest;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['material-requests'] });
      queryClient.invalidateQueries({ queryKey: ['inventory-items'] });
      queryClient.invalidateQueries({ queryKey: ['stock-history'] });
      // Invalidate all notification queries regardless of userRole filter
      queryClient.invalidateQueries({ queryKey: ['notifications'] });
      toast.success('Solicitud aprobada y stock actualizado');
    },
    onError: (error) => {
      toast.error('Error al aprobar solicitud: ' + error.message);
    },
  });
}

export function useRejectMaterialRequest() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ requestId, rejectedBy, comment }: { requestId: string; rejectedBy: string; comment?: string }) => {
      const said = await saveRequestComment(requestId, comment);
      const { data, error } = await supabase
        .from('material_requests')
        .update({
          status: 'rejected',
          rejected_by: rejectedBy,
          rejected_date: new Date().toISOString(),
        })
        .eq('id', requestId)
        .select()
        .single();

      if (error) throw error;
      await notifyUser(data.requester_id, {
        title: 'Tu solicitud fue rechazada',
        description: `La solicitud ${await reqLabel(requestId)} no fue aprobada.${said || ' Consulta con tu jefe.'}`,
        requestId,
        createdBy: rejectedBy,
      });
      return data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['material-requests'] });
      toast.success('Solicitud rechazada');
    },
    onError: (error) => {
      toast.error('Error al rechazar solicitud: ' + error.message);
    },
  });
}

export function useDispatchMaterialRequest() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ requestId, dispatchedBy }: { requestId: string; dispatchedBy: string }) => {
      // Get request with items
      const { data: request, error: requestError } = await supabase
        .from('material_requests')
        .select('*, material_request_items(*)')
        .eq('id', requestId)
        .single();

      if (requestError) throw requestError;

      // Update each request item
      for (const item of request.material_request_items) {
        await supabase
          .from('material_request_items')
          .update({ quantity_dispatched: item.quantity_approved || item.quantity_requested })
          .eq('id', item.id);

        // Create stock history entry
        await supabase
          .from('stock_history')
          .insert({
            material_id: item.material_id,
            quantity_change: 0, // Stock ya fue deducido en aprobación
            previous_quantity: 0,
            new_quantity: 0,
            operation_type: 'dispatch',
            related_request_id: requestId,
            performed_by: dispatchedBy,
            notes: `Despacho de ${item.quantity_approved || item.quantity_requested} unidades`,
          });
      }

      // Update request status
      const { data: updatedRequest, error: updateError } = await supabase
        .from('material_requests')
        .update({ status: 'dispatched' })
        .eq('id', requestId)
        .select()
        .single();

      if (updateError) throw updateError;

      return updatedRequest;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['material-requests'] });
      queryClient.invalidateQueries({ queryKey: ['stock-history'] });
      toast.success('Solicitud despachada correctamente');
    },
    onError: (error) => {
      toast.error('Error al despachar solicitud: ' + error.message);
    },
  });
}

// ============ NOTIFICATIONS ============
export interface Notification {
  id: string;
  recipient_role: 'admin' | 'supervisor' | 'technician' | 'bodeguero' | 'secretaria' | 'pantalla';
  recipient_id: string | null;
  title: string;
  message: string;
  description: string | null;
  notification_type: 'material_request' | 'vehicle_report' | 'loan' | 'leave' | null;
  vehicle_id: string | null;
  material_request_id: string | null;
  created_by: string | null;
  read: boolean;
  read_at: string | null;
  created_at: string;
}

export function useCreateNotification() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (notification: Omit<Notification, 'id' | 'read' | 'created_at'>) => {
      const { data, error } = await supabase
        .from('notifications')
        .insert(notification)
        .select()
        .single();

      if (error) throw error;
      return data as Notification;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['notifications'] });
    },
    onError: (error) => {
      console.error('Error creating notification:', error);
    },
  });
}

export function useGetNotifications(userRole?: string, userId?: string) {
  return useQuery({
    queryKey: ['notifications', userRole],
    queryFn: async () => {
      let query = supabase
        .from('notifications')
        .select('*')
        .order('created_at', { ascending: false });
      
      // Filter by user role if provided
      // Lo dirigido al rol (la secretaria ve también lo del administrador) y lo dirigido a la persona
      if (userRole) {
        const roles = userRole === 'secretaria' ? ['secretaria', 'admin'] : [userRole];
        const parts = [`recipient_role.in.(${roles.join(',')})`];
        if (userId) parts.push(`recipient_id.eq.${userId}`);
        query = query.or(parts.join(','));
      }
      
      const { data, error } = await query;

      if (error) throw error;
      return data as Notification[];
    },
    staleTime: 1000 * 30, // 30 segundos
  });
}

export function useMarkNotificationAsRead() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ notificationId, userId }: { notificationId: string; userId: string }) => {
      const { data, error } = await supabase
        .from('notifications')
        .update({ read: true, read_at: new Date().toISOString() } as never)
        .eq('id', notificationId)
        .select()
        .single();

      if (error) throw error;
      return data as Notification;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['notifications'] });
    },
  });
}

export function useMarkReadyForPickup() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ requestId, markedBy }: { requestId: string; markedBy: string }) => {
      // Get request details to notify requester (supervisor)
      const { data: request, error: requestError } = await supabase
        .from('material_requests')
        .select('requester_id')
        .eq('id', requestId)
        .single();

      if (requestError) throw requestError;

      const { data: updatedRequest, error: updateError } = await supabase
        .from('material_requests')
        .update({
          ready_for_pickup: true,
          marked_ready_by: markedBy,
          marked_ready_at: new Date().toISOString(),
        })
        .eq('id', requestId)
        .select()
        .single();

      if (updateError) throw updateError;

      await notifyUser(request.requester_id, {
        title: 'Tus materiales están listos para retiro',
        description: `Pasa a bodega a retirar la solicitud ${await reqLabel(requestId)}.`,
        requestId,
        createdBy: markedBy,
      });

      return updatedRequest;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['material-requests'] });
      // Invalidate all notification queries regardless of userRole filter
      queryClient.invalidateQueries({ queryKey: ['notifications'] });
      toast.success('Solicitud marcada como lista para retiro');
    },
    onError: (error) => {
      toast.error('Error: ' + error.message);
    },
  });
}

export function useMarkAsPickedUp() {
  const queryClient = useQueryClient();
  return useMutation({
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    mutationFn: async ({ requestId, pickedUpBy, items, expectedReturn }: {
      requestId: string;
      pickedUpBy: string;
      items?: Array<{ id: string; is_exchange: boolean; old_tool_received: boolean; weight_out?: number }>;
      expectedReturn?: string | null;
    }) => {
      // Marca la solicitud como retirada y deja las herramientas como préstamo a nombre de quien pidió
      const { error } = await supabase.rpc('mark_request_picked_up' as never, {
        p_request_id: requestId,
        ...(items ? { p_items: items } : {}),
        ...(expectedReturn ? { p_expected_return: expectedReturn } : {}),
      } as never);
      if (error) throw error;
      return { id: requestId };
    },
    onSuccess: () => {
      // Invalidar todas las queries relacionadas
      queryClient.invalidateQueries({ 
        queryKey: ['material-requests'],
        refetchType: 'all'
      });
      queryClient.invalidateQueries({ 
        queryKey: ['loans'],
        refetchType: 'all'
      });
      queryClient.refetchQueries({
        queryKey: ['material-requests'],
        type: 'active'
      });
      queryClient.refetchQueries({
        queryKey: ['loans'],
        type: 'active'
      });
      toast.success('Entrega registrada');
    },
    onError: (error) => {
      toast.error('Error: ' + error.message);
    },
  });
}

// ============ EQUIPMENT REPAIRS ============
export interface EquipmentRepair {
  id: string;
  equipment_name: string;
  source: string;
  description: string | null;
  status: 'ingresado' | 'en_reparacion' | 'reparado' | 'no_reparable';
  entry_date: string;
  exit_date: string | null;
  estimated_repair_date: string | null;
  technician_assigned_to: string | null;
  notes: string | null;
  parts_replaced: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

export function useEquipmentRepairs() {
  return useQuery({
    queryKey: ['equipment-repairs'],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('equipment_repairs')
        .select('*')
        .order('entry_date', { ascending: false });
      if (error) throw error;
      return data as EquipmentRepair[];
    },
    staleTime: 1000 * 60 * 5,
    gcTime: 1000 * 60 * 10,
  });
}

export function useCreateEquipmentRepair() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (item: Omit<EquipmentRepair, 'id' | 'created_at' | 'updated_at'>) => {
      const { data, error } = await supabase
        .from('equipment_repairs')
        .insert(item)
        .select()
        .single();
      if (error) throw error;
      return data as EquipmentRepair;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['equipment-repairs'] });
      toast.success('Equipo agregado a reparación');
    },
    onError: (error) => {
      toast.error('Error: ' + error.message);
    },
  });
}

export function useUpdateEquipmentRepair() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, ...item }: Partial<EquipmentRepair> & { id: string }) => {
      const { data, error } = await supabase
        .from('equipment_repairs')
        .update(item)
        .eq('id', id)
        .select()
        .single();
      if (error) throw error;
      return data as EquipmentRepair;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['equipment-repairs'] });
      toast.success('Equipo actualizado');
    },
    onError: (error) => {
      toast.error('Error: ' + error.message);
    },
  });
}

export function useDeleteEquipmentRepair() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase
        .from('equipment_repairs')
        .delete()
        .eq('id', id);
      if (error) throw error;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['equipment-repairs'] });
      toast.success('Equipo eliminado');
    },
    onError: (error) => {
      toast.error('Error: ' + error.message);
    },
  });
}
