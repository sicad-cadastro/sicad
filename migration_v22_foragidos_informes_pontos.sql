-- SICAD — Migration V22 · Pontos de referência dos informes de foragidos
-- Complementa a tabela criada na V21. Idempotente.

ALTER TABLE public.int_foragidos_informes
  ADD COLUMN IF NOT EXISTS pontos_referencia text;

NOTIFY pgrst, 'reload schema';
