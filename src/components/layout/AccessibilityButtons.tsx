import { useState } from 'react';
import { useLocation } from 'react-router-dom';
import { CircleHelp, ALargeSmall } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { nextTextSize, readTextSize, saveTextSize, TEXT_SIZES } from '@/lib/textSize';
import { useAuth } from '@/contexts/AuthContext';

interface Help { title: string; steps: string[] }

const HELP: Record<string, Help> = {
  '/': {
    title: 'Pantalla de inicio',
    steps: [
      'Pulsa el botón grande de lo que necesitas: materiales, herramientas o permiso.',
      'Abajo ves en qué va cada cosa que pediste.',
      'Cuando diga “Lista para retirar”, pasa a bodega.',
    ],
  },
  '/material-requests': {
    title: 'Solicitudes',
    steps: [
      'Pulsa “Pedir materiales” o “Pedir herramientas”.',
      'Busca lo que necesitas escribiendo el nombre y elige la cantidad.',
      'Pulsa “Enviar solicitud”. Te avisaremos cuando la aprueben y cuando esté lista.',
    ],
  },
  '/:bodega': {
    title: 'Tu inicio',
    steps: [
      'Arriba, en “Te toca hacer ahora”, sale lo que está pendiente. Pulsa el botón azul de cada línea.',
      'Si dice “¡Todo al día!”, no tienes nada pendiente.',
      'Más abajo están los accesos rápidos para lo demás: sobrantes, petróleo y stock.',
    ],
  },
  '/:jefe': {
    title: 'Tu inicio',
    steps: [
      'En “Te toca hacer ahora” sale lo que espera tu respuesta. Pulsa “Revisar”.',
      'En “Cómo va todo” ves lo que está haciendo bodega.',
    ],
  },
  '/material-requests:bodega': {
    title: 'Pedidos de bodega',
    steps: [
      'Pulsa “1. Preparar”. Junta lo que sale en la tarjeta y pulsa “Ya lo junté”. A la persona le llega un aviso.',
      'Cuando venga a buscarlo, pulsa “2. Entregar” y después “Entregar y firmar”. Firman los dos.',
      'En “3. Entregadas” queda todo guardado, con su comprobante.',
    ],
  },
  '/material-requests:jefe': {
    title: 'Solicitudes',
    steps: [
      'En “Por aprobar” sale lo que pidió cada persona. Si queda poco stock, te avisa en rojo.',
      'Pulsa “Aprobar” o “Rechazar”. Si quieres, déjale un mensaje.',
      'Para cambiar una cantidad antes de aprobar, pulsa “Ver detalle” y “Modificar solicitud”.',
    ],
  },
  '/devoluciones': {
    title: 'Sobrantes y bombonas',
    steps: [
      'Arriba salen los trabajadores que avisaron. Si no avisó, búscalo por nombre o por N° de solicitud.',
      'Pulsa “Recibir sobrante”, cuenta lo que te entrega y anota la cantidad.',
      'Pulsa “Confirmar y subir al stock”. Lo que no volvió queda como usado.',
      'Refrigerante: pulsa “Pesar bombona” y anota el peso con que vuelve. Los kilos usados se calculan solos.',
      'Si algo quedó mal anotado, abre la solicitud y pulsa “Corregir cantidades”.',
    ],
  },
  '/fuel': {
    title: 'Petróleo',
    steps: [
      'Cuando te pidan petróleo, pulsa “Cargar vehículo”, elige el vehículo y anota los litros. Se descuentan solos del estanque.',
      'Si queda poco, pulsa “Solicitar carga”. El administrador la aprueba.',
      'Cuando llegue el camión, pulsa “Ingreso al estanque” y anota los litros que entraron.',
    ],
  },
  '/leave': {
    title: 'Permisos y vacaciones',
    steps: [
      'Pulsa el botón para pedir un permiso o vacaciones.',
      'Elige la fecha y escribe el motivo.',
      'El administrador lo aprueba y te llega un aviso. Tu cuenta de vacaciones se renueva cada año, al cumplir años en la empresa, y no se acumula.',
    ],
  },
};

const GENERIC: Help = {
  title: 'Ayuda',
  steps: [
    'Usa el menú de la izquierda (en el celular, el botón de arriba a la izquierda) para moverte entre secciones.',
    'Si te equivocas en una solicitud pendiente, puedes abrirla y pulsar “Modificar solicitud”.',
    'Si algo no funciona, avisa al administrador.',
  ],
};

/** Botones flotantes: ayuda de la pantalla y tamaño de letra (A+). */
export function AccessibilityButtons() {
  const { pathname } = useLocation();
  const { userProfile } = useAuth();
  const [open, setOpen] = useState(false);
  const [size, setSize] = useState(readTextSize);

  if (!userProfile) return null;
  const kind = userProfile.role === 'bodeguero' ? 'bodega' : userProfile.role === 'admin' || userProfile.role === 'secretaria' ? 'jefe' : '';
  const help = HELP[`${pathname}:${kind}`] || HELP[pathname] || GENERIC;
  const level = (TEXT_SIZES as readonly number[]).indexOf(size) + 1;

  return (
    <>
      <div className="fixed bottom-4 right-4 z-40 flex flex-col gap-3 print:hidden">
        <Button
          type="button"
          variant="secondary"
          className="h-14 w-14 rounded-full p-0 shadow-lg border-2 border-primary/30"
          aria-label={`Cambiar tamaño de letra. Ahora: ${level} de ${TEXT_SIZES.length}`}
          title="Tamaño de letra"
          onClick={() => { const n = nextTextSize(size); setSize(n); saveTextSize(n); }}
        >
          <span className="flex flex-col items-center leading-none">
            <ALargeSmall className="h-6 w-6" />
            <span className="text-[11px] font-bold mt-0.5">A{'+'.repeat(level - 1)}</span>
          </span>
        </Button>
        <Button
          type="button"
          className="h-14 w-14 rounded-full p-0 shadow-lg"
          aria-label="Ayuda"
          title="Ayuda"
          onClick={() => setOpen(true)}
        >
          <CircleHelp className="h-8 w-8" />
        </Button>
      </div>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-[520px]">
          <DialogHeader>
            <DialogTitle>{help.title}</DialogTitle>
            <DialogDescription>Así se hace, paso a paso:</DialogDescription>
          </DialogHeader>
          <ol className="space-y-3">
            {help.steps.map((s, i) => (
              <li key={i} className="flex gap-3 items-start">
                <span className="shrink-0 h-9 w-9 rounded-full bg-primary text-primary-foreground flex items-center justify-center font-bold">{i + 1}</span>
                <span className="text-lg leading-snug pt-0.5">{s}</span>
              </li>
            ))}
          </ol>
          <Button className="w-full mt-2" onClick={() => setOpen(false)}>Entendido</Button>
        </DialogContent>
      </Dialog>
    </>
  );
}
