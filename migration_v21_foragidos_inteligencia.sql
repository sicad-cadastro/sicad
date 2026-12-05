-- ═══════════════════════════════════════════════════════════════════════
-- SICAD — Migration V21 · FORAGIDOS dentro da INTELIGÊNCIA
-- Fonte cadastral: sicad_pessoas + sicad_alertas (não cria pessoas duplicadas).
-- Histórico próprio: int_foragidos_informes.
-- ═══════════════════════════════════════════════════════════════════════

CREATE TABLE IF NOT EXISTS public.int_foragidos_informes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  alerta_id uuid NOT NULL REFERENCES public.sicad_alertas(id) ON DELETE CASCADE,
  pessoa_id text REFERENCES public.sicad_pessoas(id) ON DELETE SET NULL,
  titulo text NOT NULL,
  atividade_data date NOT NULL,
  atividade_hora time NOT NULL,
  descricao text NOT NULL,
  endereco text,
  gmaps_link text,
  lat double precision,
  lng double precision,
  veiculos jsonb NOT NULL DEFAULT '[]'::jsonb,
  visual_alvo text NOT NULL CHECK (visual_alvo IN ('SIM','NAO')),
  endereco_pertence_alvo text NOT NULL CHECK (endereco_pertence_alvo IN ('SIM','NAO')),
  continuar_vigilancia text NOT NULL CHECK (continuar_vigilancia IN ('SIM','NAO')),
  observacoes_avaliacao text NOT NULL,
  anexos jsonb NOT NULL DEFAULT '[]'::jsonb,
  responsavel_id uuid DEFAULT auth.uid(),
  responsavel_nome text,
  criado_em timestamptz NOT NULL DEFAULT now(),
  atualizado_em timestamptz,
  removido_em timestamptz,
  removido_por uuid,
  removido_motivo text
);

CREATE INDEX IF NOT EXISTS int_foragidos_informes_alerta_idx
  ON public.int_foragidos_informes(alerta_id, atividade_data DESC, atividade_hora DESC)
  WHERE removido_em IS NULL;
CREATE INDEX IF NOT EXISTS int_foragidos_informes_pessoa_idx
  ON public.int_foragidos_informes(pessoa_id, criado_em DESC)
  WHERE removido_em IS NULL;

ALTER TABLE public.int_foragidos_informes ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS int_foragidos_sel ON public.int_foragidos_informes;
DROP POLICY IF EXISTS int_foragidos_ins ON public.int_foragidos_informes;
DROP POLICY IF EXISTS int_foragidos_upd ON public.int_foragidos_informes;

CREATE POLICY int_foragidos_sel ON public.int_foragidos_informes
  FOR SELECT TO authenticated USING (int_pode('consultar'));
CREATE POLICY int_foragidos_ins ON public.int_foragidos_informes
  FOR INSERT TO authenticated WITH CHECK (int_pode('cadastrar'));
CREATE POLICY int_foragidos_upd ON public.int_foragidos_informes
  FOR UPDATE TO authenticated USING (int_pode('editar')) WITH CHECK (int_pode('editar'));

REVOKE ALL ON public.int_foragidos_informes FROM anon, PUBLIC;
GRANT SELECT, INSERT, UPDATE ON public.int_foragidos_informes TO authenticated;

CREATE OR REPLACE FUNCTION int_foragidos_antes_gravar()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    NEW.responsavel_id := coalesce(auth.uid(), NEW.responsavel_id);
    NEW.responsavel_nome := coalesce(int_meu_nome(), NEW.responsavel_nome);
    NEW.criado_em := now();
    NEW.removido_em := NULL;
    NEW.removido_por := NULL;
  ELSE
    NEW.responsavel_id := OLD.responsavel_id;
    NEW.responsavel_nome := OLD.responsavel_nome;
    NEW.criado_em := OLD.criado_em;
    NEW.alerta_id := OLD.alerta_id;
    NEW.pessoa_id := OLD.pessoa_id;
    NEW.atualizado_em := now();
  END IF;

  IF NEW.titulo IS NULL OR length(trim(NEW.titulo)) = 0 THEN
    RAISE EXCEPTION 'Título do informe obrigatório';
  END IF;
  IF NEW.atividade_data IS NULL OR NEW.atividade_hora IS NULL THEN
    RAISE EXCEPTION 'Data e horário da atividade são obrigatórios';
  END IF;
  IF NEW.descricao IS NULL OR length(trim(NEW.descricao)) = 0 THEN
    RAISE EXCEPTION 'Descrição detalhada obrigatória';
  END IF;
  IF NEW.visual_alvo NOT IN ('SIM','NAO') THEN
    RAISE EXCEPTION 'Responda se houve visual do alvo';
  END IF;
  IF NEW.endereco_pertence_alvo NOT IN ('SIM','NAO') THEN
    RAISE EXCEPTION 'Responda se o endereço pertence ao alvo';
  END IF;
  IF NEW.continuar_vigilancia NOT IN ('SIM','NAO') THEN
    RAISE EXCEPTION 'Responda se deve continuar a vigilância';
  END IF;
  IF NEW.observacoes_avaliacao IS NULL OR length(trim(NEW.observacoes_avaliacao)) = 0 THEN
    RAISE EXCEPTION 'Observações da avaliação são obrigatórias';
  END IF;
  IF NEW.lat IS NULL AND NEW.lng IS NOT NULL OR NEW.lat IS NOT NULL AND NEW.lng IS NULL THEN
    RAISE EXCEPTION 'Informe latitude e longitude juntas';
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS int_foragidos_antes ON public.int_foragidos_informes;
CREATE TRIGGER int_foragidos_antes
  BEFORE INSERT OR UPDATE ON public.int_foragidos_informes
  FOR EACH ROW EXECUTE FUNCTION int_foragidos_antes_gravar();

CREATE OR REPLACE FUNCTION int_foragidos_registrar_historico()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  INSERT INTO public.int_historico(tabela, registro_id, operacao, antes, depois, usuario, usuario_nome)
  VALUES ('int_foragidos_informes', NEW.id,
          CASE WHEN TG_OP = 'INSERT' THEN 'INSERT' ELSE 'UPDATE' END,
          CASE WHEN TG_OP = 'UPDATE' THEN to_jsonb(OLD) ELSE NULL END,
          to_jsonb(NEW),
          auth.uid(), int_meu_nome());
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS int_foragidos_historico ON public.int_foragidos_informes;
CREATE TRIGGER int_foragidos_historico
  AFTER INSERT OR UPDATE ON public.int_foragidos_informes
  FOR EACH ROW EXECUTE FUNCTION int_foragidos_registrar_historico();

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('int-foragidos', 'int-foragidos', false, 20971520,
        ARRAY['image/jpeg','image/png','image/webp','application/pdf'])
ON CONFLICT (id) DO UPDATE
SET public = false, file_size_limit = 20971520,
    allowed_mime_types = ARRAY['image/jpeg','image/png','image/webp','application/pdf'];

DROP POLICY IF EXISTS int_foragidos_files_select ON storage.objects;
DROP POLICY IF EXISTS int_foragidos_files_insert ON storage.objects;
CREATE POLICY int_foragidos_files_select ON storage.objects
  FOR SELECT TO authenticated
  USING (bucket_id = 'int-foragidos' AND int_pode('consultar'));
CREATE POLICY int_foragidos_files_insert ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'int-foragidos' AND int_pode('cadastrar'));

NOTIFY pgrst, 'reload schema';

-- ═══════════════════════════════════════════════════════════════════════
-- FIM DA MIGRATION V21
