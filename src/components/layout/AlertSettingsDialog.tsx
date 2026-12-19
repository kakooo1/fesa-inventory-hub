import { useEffect, useState } from 'react';
import { BellRing, Loader2, Mail, Smartphone } from 'lucide-react';
import { toast } from 'sonner';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/contexts/AuthContext';
import { disablePush, enablePush, getDeviceSubscription, isIOS, isStandalone, pushSupported } from '@/lib/push';

const errMsg = (e: unknown) => (e as { message?: string })?.message || String(e);

export function AlertSettingsDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const { user, session } = useAuth();
  const [email, setEmail] = useState('');
  const [emailOn, setEmailOn] = useState(true);
  const [saving, setSaving] = useState(false);
  const [pushOn, setPushOn] = useState(false);
  const [pushBusy, setPushBusy] = useState(false);
  const [testing, setTesting] = useState(false);

  const supported = pushSupported();
  const needsInstall = isIOS() && !isStandalone();

  useEffect(() => {
    if (!open || !user) return;
    (async () => {
      const { data } = await supabase.from('profiles').select('notify_email, notify_email_enabled').eq('user_id', user.id).maybeSingle();
      const row = data as unknown as { notify_email?: string | null; notify_email_enabled?: boolean | null } | null;
      setEmail(row?.notify_email || '');
      setEmailOn(row?.notify_email_enabled !== false);
      try { setPushOn(!!(await getDeviceSubscription()) && Notification.permission === 'granted'); } catch { setPushOn(false); }
    })();
  }, [open, user]);

  const saveEmail = async () => {
    setSaving(true);
    try {
      const { error } = await supabase.rpc('set_my_notify_prefs' as never, { p_email: email, p_enabled: emailOn } as never);
      if (error) throw error;
      toast.success('Correo guardado');
    } catch (e) {
      toast.error('No se pudo guardar: ' + errMsg(e));
    } finally {
      setSaving(false);
    }
  };

  const togglePush = async (on: boolean) => {
    setPushBusy(true);
    try {
      if (on) {
        const r = await enablePush();
        if (r === 'denied') {
          toast.error('El aparato no dio permiso. Actívalo en los ajustes del navegador para esta página.');
          setPushOn(false);
        } else {
          setPushOn(true);
          toast.success('Avisos activados en este aparato');
        }
      } else {
        await disablePush();
        setPushOn(false);
        toast.success('Avisos desactivados en este aparato');
      }
    } catch (e) {
      toast.error('No se pudo cambiar: ' + errMsg(e));
    } finally {
      setPushBusy(false);
    }
  };

  const sendTest = async () => {
    setTesting(true);
    try {
      const res = await fetch('/api/notify-test', { method: 'POST', headers: { Authorization: `Bearer ${session?.access_token}` } });
      const j = await res.json();
      if (!res.ok) throw new Error(j.error || 'Error');
      const parts: string[] = [];
      parts.push(j.pushSent > 0 ? `aviso al celular enviado (${j.pushSent})` : 'sin aparatos con avisos activados');
      parts.push(j.emails > 0 ? 'correo enviado' : `correo no enviado${j.emailSkipped ? ` (${j.emailSkipped})` : ''}`);
      toast.message('Prueba: ' + parts.join(' · '));
    } catch (e) {
      toast.error('No se pudo enviar la prueba: ' + errMsg(e));
    } finally {
      setTesting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[480px] max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2"><BellRing className="h-5 w-5" /> Mis avisos</DialogTitle>
          <DialogDescription>Elige dónde quieres enterarte cuando algo necesite tu atención.</DialogDescription>
        </DialogHeader>

        <div className="space-y-5">
          <section className="rounded-xl border p-4 space-y-3">
            <p className="font-semibold flex items-center gap-2"><Smartphone className="h-4 w-4" /> En este celular o computador</p>
            {!supported ? (
              <p className="text-sm text-muted-foreground">Este navegador no permite avisos. Prueba con Chrome (Android o computador) o instala la página en iPhone.</p>
            ) : needsInstall ? (
              <p className="text-sm rounded-lg bg-amber-50 border border-amber-200 text-amber-900 px-3 py-2">
                En iPhone primero instala la página: abre fesa-gestion.cl en Safari, toca <b>Compartir</b> y luego <b>Agregar a pantalla de inicio</b>. Después abre FESA desde ese ícono y vuelve aquí.
              </p>
            ) : (
              <div className="flex items-center justify-between gap-3">
                <div>
                  <Label htmlFor="push-sw" className="text-base">Recibir avisos aquí</Label>
                  <p className="text-xs text-muted-foreground">Te suena el aparato aunque la página esté cerrada.</p>
                </div>
                <Switch id="push-sw" checked={pushOn} disabled={pushBusy} onCheckedChange={togglePush} />
              </div>
            )}
          </section>

          <section className="rounded-xl border p-4 space-y-3">
            <p className="font-semibold flex items-center gap-2"><Mail className="h-4 w-4" /> Por correo</p>
            <div className="space-y-1.5">
              <Label htmlFor="notice-email">Mi correo para avisos</Label>
              <Input id="notice-email" type="email" inputMode="email" autoCapitalize="none" placeholder="nombre@correo.cl" value={email} onChange={(e) => setEmail(e.target.value)} className="h-11 text-base" />
            </div>
            <div className="flex items-center justify-between gap-3">
              <Label htmlFor="email-sw">Recibir avisos por correo</Label>
              <Switch id="email-sw" checked={emailOn} onCheckedChange={setEmailOn} />
            </div>
            <Button className="h-11 w-full gap-2" onClick={saveEmail} disabled={saving}>
              {saving && <Loader2 className="h-4 w-4 animate-spin" />} Guardar correo
            </Button>
          </section>

          <Button variant="outline" className="h-11 w-full gap-2" onClick={sendTest} disabled={testing}>
            {testing && <Loader2 className="h-4 w-4 animate-spin" />} Enviarme un aviso de prueba
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
