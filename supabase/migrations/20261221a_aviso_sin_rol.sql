-- Los avisos dirigidos a una persona (recipient_id) no necesitan rol destinatario.
-- Sin esto fallaba la entrega y el rechazo de pedidos de petróleo (ya aplicada).
ALTER TABLE public.notifications ALTER COLUMN recipient_role DROP NOT NULL;
