import { useEffect, useState } from 'react';
import { Eye, EyeOff, KeyRound, Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/contexts/AuthContext';

function PasswordField({
  id, label, value, onChange, autoComplete,
}: { id: string; label: string; value: string; onChange: (v: string) => void; autoComplete: string }) {
  const [show, setShow] = useState(false);
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{label}</Label>
      <div className="relative">
        <Input
          id={id}
          type={show ? 'text' : 'password'}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          autoComplete={autoComplete}
          className="h-11 pr-11 text-base"
        />
        <button
          type="button"
          onClick={() => setShow(s => !s)}
          aria-label={show ? 'Ocultar' : 'Mostrar'}
          className="absolute right-2 top-1/2 -translate-y-1/2 p-1.5 text-muted-foreground hover:text-foreground"
        >
          {show ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
        </button>
      </div>
    </div>
  );
}

function validateNew(pass: string, repeat: string) {
  if (pass.length < 6) return 'La clave nueva debe tener al menos 6 caracteres';
  if (pass !== repeat) return 'Las dos claves nuevas no coinciden';
  return null;
}

/** Cada usuario cambia su propia clave (pide la actual para confirmar que es él). */
export function ChangeMyPasswordDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const { user } = useAuth();
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [repeat, setRepeat] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (open) { setCurrent(''); setNext(''); setRepeat(''); }
  }, [open]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const problem = !current ? 'Escribe tu clave actual' : validateNew(next, repeat);
    if (problem) { toast.error(problem); return; }
    if (!user?.email) { toast.error('No se encontró tu cuenta'); return; }

    setSaving(true);
    try {
      // Confirmar la clave actual
      const { error: checkError } = await supabase.auth.signInWithPassword({ email: user.email, password: current });
      if (checkError) { toast.error('La clave actual no es correcta'); return; }

      const { error } = await supabase.auth.updateUser({ password: next });
      if (error) {
        toast.error(error.message.includes('different') ? 'La clave nueva debe ser distinta a la actual' : error.message);
        return;
      }
      toast.success('Tu clave se cambió. Úsala la próxima vez que ingreses.');
      onOpenChange(false);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !saving && onOpenChange(o)}>
      <DialogContent className="sm:max-w-[420px]">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2"><KeyRound className="h-5 w-5" /> Cambiar mi clave</DialogTitle>
          <DialogDescription>Escribe tu clave actual y luego la nueva dos veces.</DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="space-y-4">
          <PasswordField id="pw-current" label="Clave actual" value={current} onChange={setCurrent} autoComplete="current-password" />
          <PasswordField id="pw-new" label="Clave nueva (mínimo 6 caracteres)" value={next} onChange={setNext} autoComplete="new-password" />
          <PasswordField id="pw-repeat" label="Repite la clave nueva" value={repeat} onChange={setRepeat} autoComplete="new-password" />
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={saving} className="h-11">Cancelar</Button>
            <Button type="submit" disabled={saving} className="h-11 gap-2">
              {saving && <Loader2 className="h-4 w-4 animate-spin" />}
              Guardar clave nueva
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** El administrador asigna una clave nueva a otro usuario (no puede ver la anterior). */
export function AdminSetPasswordDialog({
  target, open, onOpenChange,
}: { target: { user_id: string; name: string; username?: string | null } | null; open: boolean; onOpenChange: (o: boolean) => void }) {
  const [next, setNext] = useState('');
  const [repeat, setRepeat] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (open) { setNext(''); setRepeat(''); }
  }, [open]);

  if (!target) return null;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const problem = validateNew(next, repeat);
    if (problem) { toast.error(problem); return; }

    setSaving(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) { toast.error('Tu sesión expiró. Vuelve a ingresar.'); return; }
      const res = await fetch('/api/admin-set-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session.access_token}` },
        body: JSON.stringify({ user_id: target.user_id, password: next }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) { toast.error(data.error || 'No se pudo cambiar la clave'); return; }
      toast.success(`Clave de ${target.name} actualizada. Entrégasela en persona.`);
      onOpenChange(false);
    } catch {
      toast.error('Sin conexión. Intenta de nuevo.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !saving && onOpenChange(o)}>
      <DialogContent className="sm:max-w-[420px]">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2"><KeyRound className="h-5 w-5" /> Asignar clave nueva</DialogTitle>
          <DialogDescription>
            Para <strong>{target.name}</strong>{target.username ? <> (usuario <strong>{target.username}</strong>)</> : null}.
            Las claves no se pueden ver; aquí defines una nueva y la anterior deja de funcionar.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="space-y-4">
          <PasswordField id="adm-new" label="Clave nueva (mínimo 6 caracteres)" value={next} onChange={setNext} autoComplete="new-password" />
          <PasswordField id="adm-repeat" label="Repite la clave nueva" value={repeat} onChange={setRepeat} autoComplete="new-password" />
          <p className="text-xs text-muted-foreground">Recomiéndale cambiarla después desde “Cambiar mi clave”.</p>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={saving} className="h-11">Cancelar</Button>
            <Button type="submit" disabled={saving} className="h-11 gap-2">
              {saving && <Loader2 className="h-4 w-4 animate-spin" />}
              Asignar clave
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
