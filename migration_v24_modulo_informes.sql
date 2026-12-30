-- ═══════════════════════════════════════════════════════════════════════
-- SICAD — MIGRATION V24 · MÓDULO INFORMES (2026-12-30)
--
-- O que faz:
--   • Qualquer usuário ATIVO do SICAD registra informes (com fotos).
--   • Quem registra NÃO lê informes, análises nem relatórios — nem os próprios.
--   • Gestão, análise, relatórios e mapa: só ADMIN e agentes INTELIGÊNCIA
--     com a permissão "informes_ver" concedida em int_acessos (tela Acessos).
--   • Toda gravação passa por funções do banco (RPC) que conferem a
--     permissão no servidor e registram o histórico. Não há INSERT/UPDATE/
--     DELETE direto nas tabelas para o usuário.
--   • Exclusão definitiva bloqueada por trigger. Descarte = anonimização
--     auditada, só ADMIN, conforme prazo configurado em inf_retencao.
--   • Fotos e documentos no bucket PRIVADO inf-anexos (imagens e PDF,
--     até 15 MB). Quem envia não consegue baixar.
--
-- Depende de: current_user_role(), is_admin() (v2/v5), int_acessos (v14).
-- Rodar INTEIRO no SQL Editor do Supabase. Conferir a última linha:
-- "FIM DA MIGRATION V24". Se faltar algo no colar, nada é aplicado
-- (o script roda numa transação só).
-- ═══════════════════════════════════════════════════════════════════════

BEGIN;

-- ── 0. Pré-requisitos ───────────────────────────────────────────────────
DO $$
BEGIN
  IF to_regprocedure('public.current_user_role()') IS NULL THEN
    RAISE EXCEPTION 'Falta a função current_user_role() (migration v5).';
  END IF;
  IF to_regclass('public.int_acessos') IS NULL THEN
    RAISE EXCEPTION 'Falta a tabela int_acessos (migration v14 do módulo Inteligência).';
  END IF;
  IF to_regclass('public.inf_informes') IS NOT NULL THEN
    RAISE NOTICE 'inf_informes já existe — a migration vai apenas atualizar funções e regras.';
  END IF;
END $$;

-- ── 1. Sequências de numeração ──────────────────────────────────────────
CREATE SEQUENCE IF NOT EXISTS public.inf_protocolo_seq;
CREATE SEQUENCE IF NOT EXISTS public.inf_relatorio_seq;

-- ── 2. Tabelas ──────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.inf_informes (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  protocolo        text NOT NULL UNIQUE,
  descricao        text NOT NULL,
  endereco         text,
  quadra           text,
  conjunto         text,
  lote             text,
  rua              text,
  ponto_referencia text,
  lat              double precision CHECK (lat IS NULL OR lat BETWEEN -90 AND 90),
  lng              double precision CHECK (lng IS NULL OR lng BETWEEN -180 AND 180),
  fato_data        date,
  fato_hora        time,
  complementares   text,
  autor_id         uuid NOT NULL,
  autor_nome       text NOT NULL,
  autor_role       text,
  registrado_em    timestamptz NOT NULL DEFAULT now(),
  status           text NOT NULL DEFAULT 'novo'
                   CHECK (status IN ('novo','pendente','em_analise','aguardando_complementacao','concluido','arquivado')),
  prioridade       text CHECK (prioridade IN ('baixa','media','alta','urgente')),
  categoria        text,
  responsavel_id   uuid,
  responsavel_nome text,
  atualizado_em    timestamptz,
  atualizado_por_nome text,
  arquivado_em     timestamptz,
  arquivado_motivo text,
  descartado_em    timestamptz,
  descartado_ato   text,
  CONSTRAINT inf_informes_coords_ck CHECK ((lat IS NULL) = (lng IS NULL))
);

CREATE TABLE IF NOT EXISTS public.inf_individuos (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  informe_id         uuid NOT NULL REFERENCES public.inf_informes(id),
  nome               text,
  apelido            text,
  outras_ident       text,
  sicad_pessoa_id    text,
  vinculado_por_nome text,
  vinculado_em       timestamptz,
  incluido_por       text NOT NULL DEFAULT 'autor' CHECK (incluido_por IN ('autor','agente')),
  criado_em          timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.inf_relatorios (
  id                     uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  numero                 text NOT NULL UNIQUE,
  informe_id             uuid NOT NULL REFERENCES public.inf_informes(id),
  status                 text NOT NULL DEFAULT 'rascunho' CHECK (status IN ('rascunho','finalizado')),
  assunto                text,
  origem_informacao      text,
  descricao_fatos        text,
  informacoes_levantadas text,
  individuos             text,
  localizacao            text,
  coordenadas            jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(coordenadas) = 'array'),
  pessoas_sicad          jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(pessoas_sicad) = 'array'),
  fotos_informe          jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(fotos_informe) = 'array'),
  analise                text,
  observacoes            text,
  conclusao              text,
  elaborado_por          uuid NOT NULL,
  elaborado_por_nome     text NOT NULL,
  criado_em              timestamptz NOT NULL DEFAULT now(),
  atualizado_em          timestamptz,
  atualizado_por_nome    text,
  finalizado_em          timestamptz,
  finalizado_por_nome    text
);

CREATE TABLE IF NOT EXISTS public.inf_anexos (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  informe_id       uuid NOT NULL REFERENCES public.inf_informes(id),
  relatorio_id     uuid REFERENCES public.inf_relatorios(id),
  origem           text NOT NULL CHECK (origem IN ('envio','analise','relatorio')),
  storage_path     text NOT NULL UNIQUE,
  nome_arquivo     text NOT NULL,
  mime             text NOT NULL,
  tamanho          bigint NOT NULL,
  sha256           text,
  legenda          text,
  enviado_por      uuid NOT NULL,
  enviado_por_nome text NOT NULL,
  enviado_em       timestamptz NOT NULL DEFAULT now(),
  removido_em      timestamptz,
  removido_por_nome text,
  removido_motivo  text
);

-- Observações internas do agente: nunca editadas, nunca visíveis ao autor do informe
CREATE TABLE IF NOT EXISTS public.inf_observacoes (
  id          bigint GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
  informe_id  uuid NOT NULL REFERENCES public.inf_informes(id),
  texto       text NOT NULL,
  autor_id    uuid NOT NULL,
  autor_nome  text NOT NULL,
  criado_em   timestamptz NOT NULL DEFAULT now()
);

-- Vínculos do informe com outras informações (outro informe, pessoa do SICAD,
-- registro do banco central da Inteligência, dossiê, referência externa)
CREATE TABLE IF NOT EXISTS public.inf_relacionados (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  informe_id        uuid NOT NULL REFERENCES public.inf_informes(id),
  tipo              text NOT NULL CHECK (tipo IN ('informe','pessoa_sicad','registro_int','dossie','outro')),
  ref_id            text,
  descricao         text,
  criado_por_nome   text NOT NULL,
  criado_em         timestamptz NOT NULL DEFAULT now(),
  removido_em       timestamptz,
  removido_por_nome text
);

-- Histórico de movimentações (escrito só pelas funções do banco)
CREATE TABLE IF NOT EXISTS public.inf_movimentacoes (
  id           bigint GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
  informe_id   uuid NOT NULL REFERENCES public.inf_informes(id),
  relatorio_id uuid,
  acao         text NOT NULL,
  campo        text,
  antes        text,
  depois       text,
  detalhe      jsonb,
  usuario_id   uuid,
  usuario_nome text,
  em           timestamptz NOT NULL DEFAULT now()
);

-- Registro de acessos (visualização, abertura de anexo, exportação de PDF)
CREATE TABLE IF NOT EXISTS public.inf_acessos (
  id           bigint GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
  informe_id   uuid,
  relatorio_id uuid,
  acao         text NOT NULL CHECK (acao IN ('visualizar','abrir_anexo','exportar_pdf','listar','mapa')),
  detalhe      jsonb,
  usuario_id   uuid NOT NULL,
  usuario_nome text,
  em           timestamptz NOT NULL DEFAULT now()
);

-- Política de retenção (linha única). Prazo NULL = sem descarte até haver norma.
CREATE TABLE IF NOT EXISTS public.inf_retencao (
  id                   int PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  prazo_arquivado_anos int CHECK (prazo_arquivado_anos IS NULL OR prazo_arquivado_anos BETWEEN 1 AND 100),
  norma_referencia     text,
  atualizado_em        timestamptz,
  atualizado_por_nome  text
);
INSERT INTO public.inf_retencao (id) VALUES (1) ON CONFLICT (id) DO NOTHING;

CREATE INDEX IF NOT EXISTS inf_informes_reg_idx    ON public.inf_informes (registrado_em DESC);
CREATE INDEX IF NOT EXISTS inf_informes_status_idx ON public.inf_informes (status, prioridade);
CREATE INDEX IF NOT EXISTS inf_informes_autor_idx  ON public.inf_informes (autor_id, registrado_em DESC);
CREATE INDEX IF NOT EXISTS inf_individuos_inf_idx  ON public.inf_individuos (informe_id);
CREATE INDEX IF NOT EXISTS inf_individuos_pes_idx  ON public.inf_individuos (sicad_pessoa_id);
CREATE INDEX IF NOT EXISTS inf_anexos_inf_idx      ON public.inf_anexos (informe_id);
CREATE INDEX IF NOT EXISTS inf_relatorios_inf_idx  ON public.inf_relatorios (informe_id);
CREATE INDEX IF NOT EXISTS inf_obs_inf_idx         ON public.inf_observacoes (informe_id, criado_em);
CREATE INDEX IF NOT EXISTS inf_rel_inf_idx         ON public.inf_relacionados (informe_id);
CREATE INDEX IF NOT EXISTS inf_mov_inf_idx         ON public.inf_movimentacoes (informe_id, em DESC);
CREATE INDEX IF NOT EXISTS inf_acessos_idx         ON public.inf_acessos (informe_id, em DESC);

-- ── 3. Permissões ───────────────────────────────────────────────────────
-- ver       → Gestão de informes, detalhe, mapa, anexos (base obrigatória)
-- analisar  → status, prioridade, classificação, responsável, observações,
--             vínculos, anexos de análise, indivíduos
-- relatorio → elaborar / editar / finalizar relatórios de inteligência
-- exportar  → exportar relatório em PDF
CREATE OR REPLACE FUNCTION public.inf_pode(p text) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT CASE
    WHEN p NOT IN ('ver','analisar','relatorio','exportar') THEN false
    WHEN current_user_role() = 'admin' THEN true
    WHEN current_user_role() = 'inteligencia' THEN EXISTS (
      SELECT 1 FROM int_acessos a
       WHERE a.user_id = auth.uid()
         AND 'informes_ver' = ANY (a.perms)
         AND (p = 'ver' OR ('informes_' || p) = ANY (a.perms)))
    ELSE false END;
$$;

-- Registrar informe: qualquer usuário com perfil ATIVO no SICAD
CREATE OR REPLACE FUNCTION public.inf_pode_registrar() RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT current_user_role() IS NOT NULL;
$$;

CREATE OR REPLACE FUNCTION public.inf_meu_nome() RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT coalesce((SELECT nome FROM sicad_perfis WHERE id = auth.uid()),
                  (SELECT email FROM auth.users WHERE id = auth.uid()), 'usuário');
$$;

CREATE OR REPLACE FUNCTION public.inf_meus_direitos() RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT jsonb_build_object(
    'registrar', inf_pode_registrar(),
    'ver',       inf_pode('ver'),
    'analisar',  inf_pode('analisar'),
    'relatorio', inf_pode('relatorio'),
    'exportar',  inf_pode('exportar'));
$$;

-- ── 4. Proteções de integridade ─────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.inf_bloquear_delete() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Exclusão definitiva de registros do módulo Informes é proibida. Use arquivamento ou o descarte previsto na política de retenção.';
END $$;

CREATE OR REPLACE FUNCTION public.inf_bloquear_update() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Registro imutável (histórico / observação / acesso).';
END $$;

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['inf_informes','inf_individuos','inf_relatorios','inf_anexos','inf_observacoes','inf_relacionados','inf_movimentacoes','inf_acessos'] LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS %I ON public.%I', t || '_nodel', t);
    EXECUTE format('CREATE TRIGGER %I BEFORE DELETE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.inf_bloquear_delete()', t || '_nodel', t);
  END LOOP;
  FOREACH t IN ARRAY ARRAY['inf_observacoes','inf_movimentacoes','inf_acessos'] LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS %I ON public.%I', t || '_noupd', t);
    EXECUTE format('CREATE TRIGGER %I BEFORE UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.inf_bloquear_update()', t || '_noupd', t);
  END LOOP;
END $$;

-- Registra uma movimentação (uso interno das funções)
CREATE OR REPLACE FUNCTION public.inf_mov(p_informe uuid, p_relatorio uuid, p_acao text, p_campo text, p_antes text, p_depois text, p_det jsonb)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  INSERT INTO inf_movimentacoes (informe_id, relatorio_id, acao, campo, antes, depois, detalhe, usuario_id, usuario_nome)
  VALUES (p_informe, p_relatorio, p_acao, p_campo, p_antes, p_depois, p_det, auth.uid(), inf_meu_nome());
$$;

-- Texto limpo e com limite (uso interno)
CREATE OR REPLACE FUNCTION public.inf_txt(p jsonb, k text, lim int) RETURNS text
LANGUAGE plpgsql IMMUTABLE AS $$
DECLARE v text;
BEGIN
  v := nullif(btrim(coalesce(p ->> k, '')), '');
  IF v IS NOT NULL AND length(v) > lim THEN
    RAISE EXCEPTION 'Campo "%" excede o limite de % caracteres.', k, lim;
  END IF;
  RETURN v;
END $$;

-- ── 5. REGISTRO (qualquer usuário ativo) ────────────────────────────────
CREATE OR REPLACE FUNCTION public.inf_registrar_informe(p jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_id uuid; v_prot text; v_desc text; v_lat double precision; v_lng double precision;
  v_data date; v_hora time; v_ind jsonb; v_n int := 0; v_reg timestamptz;
BEGIN
  IF auth.uid() IS NULL OR NOT inf_pode_registrar() THEN
    RAISE EXCEPTION 'Sem permissão: apenas usuários ativos do SICAD registram informes.';
  END IF;
  IF jsonb_typeof(p) IS DISTINCT FROM 'object' THEN RAISE EXCEPTION 'Dados do informe inválidos.'; END IF;
  -- limite anti-abuso: 30 informes por hora por usuário
  IF (SELECT count(*) FROM inf_informes WHERE autor_id = auth.uid() AND registrado_em > now() - interval '1 hour') >= 30 THEN
    RAISE EXCEPTION 'Limite de 30 informes por hora atingido. Tente novamente mais tarde.';
  END IF;

  v_desc := inf_txt(p, 'descricao', 20000);
  IF v_desc IS NULL OR length(v_desc) < 10 THEN
    RAISE EXCEPTION 'Descreva o informe com pelo menos 10 caracteres.';
  END IF;

  BEGIN
    v_lat := nullif(p ->> 'lat', '')::double precision;
    v_lng := nullif(p ->> 'lng', '')::double precision;
    v_data := nullif(p ->> 'fato_data', '')::date;
    v_hora := nullif(p ->> 'fato_hora', '')::time;
  EXCEPTION WHEN others THEN
    RAISE EXCEPTION 'Data, horário ou coordenadas em formato inválido.';
  END;
  IF (v_lat IS NULL) <> (v_lng IS NULL) THEN RAISE EXCEPTION 'Latitude e longitude devem vir juntas.'; END IF;
  IF v_lat IS NOT NULL AND (v_lat NOT BETWEEN -90 AND 90 OR v_lng NOT BETWEEN -180 AND 180) THEN
    RAISE EXCEPTION 'Coordenadas fora do intervalo válido.';
  END IF;
  IF v_data IS NOT NULL AND v_data > (now() AT TIME ZONE 'America/Sao_Paulo')::date THEN
    RAISE EXCEPTION 'A data do fato não pode estar no futuro.';
  END IF;

  IF p ? 'individuos' AND jsonb_typeof(p -> 'individuos') <> 'array' THEN RAISE EXCEPTION 'Lista de indivíduos inválida.'; END IF;
  IF jsonb_array_length(coalesce(p -> 'individuos', '[]'::jsonb)) > 30 THEN RAISE EXCEPTION 'Máximo de 30 indivíduos por informe.'; END IF;

  v_prot := 'INF-' || to_char(now() AT TIME ZONE 'America/Sao_Paulo', 'YYYY') || '-' || lpad(nextval('inf_protocolo_seq')::text, 6, '0');

  INSERT INTO inf_informes (protocolo, descricao, endereco, quadra, conjunto, lote, rua, ponto_referencia,
                            lat, lng, fato_data, fato_hora, complementares, autor_id, autor_nome, autor_role)
  VALUES (v_prot, v_desc, inf_txt(p,'endereco',500), inf_txt(p,'quadra',60), inf_txt(p,'conjunto',60),
          inf_txt(p,'lote',60), inf_txt(p,'rua',200), inf_txt(p,'ponto_referencia',500),
          v_lat, v_lng, v_data, v_hora, inf_txt(p,'complementares',10000),
          auth.uid(), inf_meu_nome(), current_user_role())
  RETURNING id, registrado_em INTO v_id, v_reg;

  FOR v_ind IN SELECT * FROM jsonb_array_elements(coalesce(p -> 'individuos', '[]'::jsonb)) LOOP
    IF jsonb_typeof(v_ind) <> 'object' THEN CONTINUE; END IF;
    IF inf_txt(v_ind,'nome',200) IS NULL AND inf_txt(v_ind,'apelido',120) IS NULL AND inf_txt(v_ind,'outras_ident',500) IS NULL THEN CONTINUE; END IF;
    INSERT INTO inf_individuos (informe_id, nome, apelido, outras_ident, incluido_por)
    VALUES (v_id, inf_txt(v_ind,'nome',200), inf_txt(v_ind,'apelido',120), inf_txt(v_ind,'outras_ident',500), 'autor');
    v_n := v_n + 1;
  END LOOP;

  PERFORM inf_mov(v_id, NULL, 'registro', NULL, NULL, 'novo', jsonb_build_object('individuos', v_n));
  RETURN jsonb_build_object('id', v_id, 'protocolo', v_prot, 'registrado_em', v_reg);
END $$;

-- Quem enviou vê SÓ o próprio protocolo e a data (nada de status ou análise)
CREATE OR REPLACE FUNCTION public.inf_meus_protocolos() RETURNS TABLE (protocolo text, registrado_em timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT i.protocolo, i.registrado_em FROM inf_informes i
   WHERE i.autor_id = auth.uid() AND inf_pode_registrar()
   ORDER BY i.registrado_em DESC LIMIT 50;
$$;

-- ── 6. ANEXOS ───────────────────────────────────────────────────────────
-- Caminhos no bucket: envio/<informe>/<arquivo> · analise/<informe>/<arquivo>
--                     relatorio/<informe>/<arquivo>
CREATE OR REPLACE FUNCTION public.inf_storage_pode_inserir(p_name text) RETURNS boolean
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE v_pasta text := split_part(p_name, '/', 1); v_inf uuid;
BEGIN
  BEGIN v_inf := split_part(p_name, '/', 2)::uuid; EXCEPTION WHEN others THEN RETURN false; END;
  IF split_part(p_name, '/', 3) = '' OR split_part(p_name, '/', 4) <> '' THEN RETURN false; END IF;
  IF v_pasta = 'envio' THEN
    RETURN inf_pode_registrar() AND EXISTS (
      SELECT 1 FROM inf_informes i WHERE i.id = v_inf AND i.autor_id = auth.uid()
         AND i.registrado_em > now() - interval '2 hours'
         AND (SELECT count(*) FROM inf_anexos a WHERE a.informe_id = i.id AND a.origem = 'envio') < 10);
  ELSIF v_pasta = 'analise' THEN
    RETURN inf_pode('analisar') AND EXISTS (SELECT 1 FROM inf_informes WHERE id = v_inf);
  ELSIF v_pasta = 'relatorio' THEN
    RETURN inf_pode('relatorio') AND EXISTS (SELECT 1 FROM inf_informes WHERE id = v_inf);
  END IF;
  RETURN false;
END $$;

-- Confere o arquivo enviado e grava o anexo (uso interno)
CREATE OR REPLACE FUNCTION public.inf_gravar_anexo(p_informe uuid, p_relatorio uuid, p_origem text, p_path text,
  p_nome text, p_mime text, p_tamanho bigint, p_sha text, p_legenda text) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, storage AS $$
DECLARE v_id uuid; v_max bigint;
BEGIN
  IF p_path IS NULL OR split_part(p_path, '/', 1) <> p_origem OR split_part(p_path, '/', 2) <> p_informe::text THEN
    RAISE EXCEPTION 'Caminho do arquivo inválido.';
  END IF;
  IF p_origem = 'envio' THEN
    IF p_mime NOT IN ('image/jpeg','image/png','image/webp') THEN RAISE EXCEPTION 'No envio do informe só são aceitas fotografias JPG, PNG ou WEBP.'; END IF;
    v_max := 10485760;
  ELSE
    IF p_mime NOT IN ('image/jpeg','image/png','image/webp','application/pdf') THEN RAISE EXCEPTION 'Formato não permitido. Use JPG, PNG, WEBP ou PDF.'; END IF;
    v_max := 15728640;
  END IF;
  IF p_tamanho IS NULL OR p_tamanho <= 0 OR p_tamanho > v_max THEN
    RAISE EXCEPTION 'Arquivo acima do limite de % MB.', v_max / 1048576;
  END IF;
  IF p_sha IS NOT NULL AND p_sha !~ '^[0-9a-f]{64}$' THEN RAISE EXCEPTION 'Assinatura SHA-256 inválida.'; END IF;
  IF NOT EXISTS (SELECT 1 FROM storage.objects o WHERE o.bucket_id = 'inf-anexos' AND o.name = p_path
                  AND coalesce(o.owner_id, o.owner::text) = auth.uid()::text) THEN
    RAISE EXCEPTION 'Arquivo não encontrado no armazenamento protegido.';
  END IF;
  INSERT INTO inf_anexos (informe_id, relatorio_id, origem, storage_path, nome_arquivo, mime, tamanho, sha256, legenda, enviado_por, enviado_por_nome)
  VALUES (p_informe, p_relatorio, p_origem, p_path, left(coalesce(nullif(btrim(p_nome), ''), 'arquivo'), 200), p_mime, p_tamanho, p_sha,
          left(nullif(btrim(coalesce(p_legenda, '')), ''), 500), auth.uid(), inf_meu_nome())
  RETURNING id INTO v_id;
  RETURN v_id;
END $$;

-- Fotos do envio (autor, até 2 h após registrar, máx. 10)
CREATE OR REPLACE FUNCTION public.inf_anexar_envio(p_informe uuid, p_path text, p_nome text, p_mime text, p_tamanho bigint, p_sha text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM inf_informes WHERE id = p_informe AND autor_id = auth.uid() AND registrado_em > now() - interval '2 hours')
     OR NOT inf_pode_registrar() THEN
    RAISE EXCEPTION 'Prazo de envio de fotos encerrado ou informe de outro usuário.';
  END IF;
  IF (SELECT count(*) FROM inf_anexos WHERE informe_id = p_informe AND origem = 'envio') >= 10 THEN
    RAISE EXCEPTION 'Máximo de 10 fotografias por informe.';
  END IF;
  PERFORM inf_gravar_anexo(p_informe, NULL, 'envio', p_path, p_nome, p_mime, p_tamanho, p_sha, NULL);
  PERFORM inf_mov(p_informe, NULL, 'anexo_envio', NULL, NULL, left(p_nome, 200), NULL);
END $$;

-- Anexos do agente (análise) ou do relatório
CREATE OR REPLACE FUNCTION public.inf_anexar(p_informe uuid, p_relatorio uuid, p_origem text, p_path text,
  p_nome text, p_mime text, p_tamanho bigint, p_sha text, p_legenda text) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_id uuid;
BEGIN
  IF p_origem = 'analise' THEN
    IF NOT inf_pode('analisar') THEN RAISE EXCEPTION 'Sem permissão para anexar documentos de análise.'; END IF;
    IF p_relatorio IS NOT NULL THEN RAISE EXCEPTION 'Anexo de análise não leva relatório.'; END IF;
  ELSIF p_origem = 'relatorio' THEN
    IF NOT inf_pode('relatorio') THEN RAISE EXCEPTION 'Sem permissão para anexar ao relatório.'; END IF;
    IF NOT EXISTS (SELECT 1 FROM inf_relatorios WHERE id = p_relatorio AND informe_id = p_informe AND status = 'rascunho') THEN
      RAISE EXCEPTION 'Relatório inexistente ou já finalizado.';
    END IF;
  ELSE
    RAISE EXCEPTION 'Origem de anexo inválida.';
  END IF;
  v_id := inf_gravar_anexo(p_informe, p_relatorio, p_origem, p_path, p_nome, p_mime, p_tamanho, p_sha, p_legenda);
  PERFORM inf_mov(p_informe, p_relatorio, 'anexo_' || p_origem, NULL, NULL, left(p_nome, 200), jsonb_build_object('anexo_id', v_id));
  RETURN v_id;
END $$;

CREATE OR REPLACE FUNCTION public.inf_remover_anexo(p_anexo uuid, p_motivo text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE a inf_anexos;
BEGIN
  SELECT * INTO a FROM inf_anexos WHERE id = p_anexo AND removido_em IS NULL;
  IF NOT FOUND THEN RAISE EXCEPTION 'Anexo não encontrado.'; END IF;
  IF a.origem = 'envio' THEN RAISE EXCEPTION 'Fotografias enviadas com o informe são preservadas e não podem ser removidas.'; END IF;
  IF a.origem = 'analise' AND NOT inf_pode('analisar') THEN RAISE EXCEPTION 'Sem permissão.'; END IF;
  IF a.origem = 'relatorio' THEN
    IF NOT inf_pode('relatorio') THEN RAISE EXCEPTION 'Sem permissão.'; END IF;
    IF EXISTS (SELECT 1 FROM inf_relatorios WHERE id = a.relatorio_id AND status = 'finalizado') THEN
      RAISE EXCEPTION 'Relatório finalizado: anexos não podem ser retirados.';
    END IF;
  END IF;
  IF length(btrim(coalesce(p_motivo, ''))) < 5 THEN RAISE EXCEPTION 'Informe o motivo da retirada.'; END IF;
  UPDATE inf_anexos SET removido_em = now(), removido_por_nome = inf_meu_nome(), removido_motivo = left(btrim(p_motivo), 500) WHERE id = p_anexo;
  PERFORM inf_mov(a.informe_id, a.relatorio_id, 'anexo_retirado', NULL, a.nome_arquivo, NULL, jsonb_build_object('motivo', left(btrim(p_motivo), 500)));
END $$;

-- ── 7. ANÁLISE ──────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.inf_atualizar_analise(p_id uuid, p jsonb) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  i inf_informes; v_status text; v_prio text; v_cat text; v_resp uuid; v_resp_nome text; v_motivo text;
BEGIN
  IF NOT inf_pode('analisar') THEN RAISE EXCEPTION 'Sem permissão para analisar informes.'; END IF;
  SELECT * INTO i FROM inf_informes WHERE id = p_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Informe não encontrado.'; END IF;
  IF i.descartado_em IS NOT NULL THEN RAISE EXCEPTION 'Informe descartado conforme política de retenção.'; END IF;

  v_status := CASE WHEN p ? 'status' THEN nullif(p ->> 'status', '') ELSE i.status END;
  v_prio   := CASE WHEN p ? 'prioridade' THEN nullif(p ->> 'prioridade', '') ELSE i.prioridade END;
  v_cat    := CASE WHEN p ? 'categoria' THEN inf_txt(p, 'categoria', 120) ELSE i.categoria END;
  v_motivo := inf_txt(p, 'motivo', 1000);

  IF v_status IS NULL OR v_status NOT IN ('novo','pendente','em_analise','aguardando_complementacao','concluido','arquivado') THEN
    RAISE EXCEPTION 'Status inválido.';
  END IF;
  IF v_prio IS NOT NULL AND v_prio NOT IN ('baixa','media','alta','urgente') THEN RAISE EXCEPTION 'Prioridade inválida.'; END IF;
  IF v_status = 'arquivado' AND i.status <> 'arquivado' AND length(coalesce(v_motivo, '')) < 10 THEN
    RAISE EXCEPTION 'Para arquivar, descreva o motivo (mínimo 10 caracteres).';
  END IF;

  IF p ? 'responsavel_id' THEN
    IF nullif(p ->> 'responsavel_id', '') IS NULL THEN
      v_resp := NULL; v_resp_nome := NULL;
    ELSE
      BEGIN v_resp := (p ->> 'responsavel_id')::uuid; EXCEPTION WHEN others THEN RAISE EXCEPTION 'Responsável inválido.'; END;
      SELECT s.nome INTO v_resp_nome FROM sicad_perfis s
       WHERE s.id = v_resp AND s.ativo = true
         AND (s.role = 'admin' OR (s.role = 'inteligencia' AND EXISTS (
              SELECT 1 FROM int_acessos a WHERE a.user_id = s.id AND 'informes_ver' = ANY (a.perms))));
      IF v_resp_nome IS NULL THEN RAISE EXCEPTION 'O responsável precisa ser agente com acesso à Gestão de Informes.'; END IF;
    END IF;
  ELSE
    v_resp := i.responsavel_id; v_resp_nome := i.responsavel_nome;
  END IF;

  IF v_status IS DISTINCT FROM i.status THEN PERFORM inf_mov(p_id, NULL, 'status', 'status', i.status, v_status, CASE WHEN v_motivo IS NULL THEN NULL ELSE jsonb_build_object('motivo', v_motivo) END); END IF;
  IF v_prio IS DISTINCT FROM i.prioridade THEN PERFORM inf_mov(p_id, NULL, 'prioridade', 'prioridade', i.prioridade, v_prio, NULL); END IF;
  IF v_cat IS DISTINCT FROM i.categoria THEN PERFORM inf_mov(p_id, NULL, 'classificacao', 'categoria', i.categoria, v_cat, NULL); END IF;
  IF v_resp IS DISTINCT FROM i.responsavel_id THEN PERFORM inf_mov(p_id, NULL, 'responsavel', 'responsavel', i.responsavel_nome, v_resp_nome, NULL); END IF;

  UPDATE inf_informes SET
    status = v_status, prioridade = v_prio, categoria = v_cat,
    responsavel_id = v_resp, responsavel_nome = v_resp_nome,
    arquivado_em = CASE WHEN v_status = 'arquivado' AND i.status <> 'arquivado' THEN now() WHEN v_status <> 'arquivado' THEN NULL ELSE i.arquivado_em END,
    arquivado_motivo = CASE WHEN v_status = 'arquivado' AND i.status <> 'arquivado' THEN v_motivo WHEN v_status <> 'arquivado' THEN NULL ELSE i.arquivado_motivo END,
    atualizado_em = now(), atualizado_por_nome = inf_meu_nome()
  WHERE id = p_id;
END $$;

CREATE OR REPLACE FUNCTION public.inf_add_observacao(p_id uuid, p_texto text) RETURNS bigint
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_id bigint; v_txt text := btrim(coalesce(p_texto, ''));
BEGIN
  IF NOT inf_pode('analisar') THEN RAISE EXCEPTION 'Sem permissão para registrar observações.'; END IF;
  IF NOT EXISTS (SELECT 1 FROM inf_informes WHERE id = p_id AND descartado_em IS NULL) THEN RAISE EXCEPTION 'Informe não encontrado.'; END IF;
  IF length(v_txt) < 3 OR length(v_txt) > 10000 THEN RAISE EXCEPTION 'Observação deve ter entre 3 e 10.000 caracteres.'; END IF;
  INSERT INTO inf_observacoes (informe_id, texto, autor_id, autor_nome) VALUES (p_id, v_txt, auth.uid(), inf_meu_nome()) RETURNING id INTO v_id;
  PERFORM inf_mov(p_id, NULL, 'observacao', NULL, NULL, v_txt, jsonb_build_object('observacao_id', v_id));
  RETURN v_id;
END $$;

-- Agente inclui indivíduo identificado durante a análise
CREATE OR REPLACE FUNCTION public.inf_add_individuo(p_id uuid, p jsonb) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_id uuid;
BEGIN
  IF NOT inf_pode('analisar') THEN RAISE EXCEPTION 'Sem permissão.'; END IF;
  IF NOT EXISTS (SELECT 1 FROM inf_informes WHERE id = p_id AND descartado_em IS NULL) THEN RAISE EXCEPTION 'Informe não encontrado.'; END IF;
  IF inf_txt(p,'nome',200) IS NULL AND inf_txt(p,'apelido',120) IS NULL AND inf_txt(p,'outras_ident',500) IS NULL THEN
    RAISE EXCEPTION 'Informe nome, apelido ou outra identificação.';
  END IF;
  INSERT INTO inf_individuos (informe_id, nome, apelido, outras_ident, incluido_por)
  VALUES (p_id, inf_txt(p,'nome',200), inf_txt(p,'apelido',120), inf_txt(p,'outras_ident',500), 'agente') RETURNING id INTO v_id;
  PERFORM inf_mov(p_id, NULL, 'individuo_incluido', NULL, NULL, coalesce(inf_txt(p,'nome',200), inf_txt(p,'apelido',120), inf_txt(p,'outras_ident',500)), NULL);
  RETURN v_id;
END $$;

-- Vincula (ou desvincula, p_pessoa NULL) um indivíduo citado a uma pessoa do cadastro SICAD
CREATE OR REPLACE FUNCTION public.inf_vincular_individuo(p_individuo uuid, p_pessoa text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE r inf_individuos; v_nome text;
BEGIN
  IF NOT inf_pode('analisar') THEN RAISE EXCEPTION 'Sem permissão para vincular indivíduos.'; END IF;
  SELECT * INTO r FROM inf_individuos WHERE id = p_individuo FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Indivíduo não encontrado.'; END IF;
  IF p_pessoa IS NOT NULL THEN
    SELECT nome INTO v_nome FROM sicad_pessoas WHERE id::text = p_pessoa;
    IF NOT FOUND THEN RAISE EXCEPTION 'Pessoa não encontrada no cadastro SICAD.'; END IF;
  END IF;
  UPDATE inf_individuos SET sicad_pessoa_id = p_pessoa,
         vinculado_por_nome = CASE WHEN p_pessoa IS NULL THEN NULL ELSE inf_meu_nome() END,
         vinculado_em = CASE WHEN p_pessoa IS NULL THEN NULL ELSE now() END
   WHERE id = p_individuo;
  PERFORM inf_mov(r.informe_id, NULL, CASE WHEN p_pessoa IS NULL THEN 'individuo_desvinculado' ELSE 'individuo_vinculado' END,
                  'sicad_pessoa', r.sicad_pessoa_id, p_pessoa,
                  jsonb_build_object('individuo', coalesce(r.nome, r.apelido, r.outras_ident), 'pessoa_sicad', v_nome));
END $$;

CREATE OR REPLACE FUNCTION public.inf_vincular(p_id uuid, p_tipo text, p_ref text, p_desc text) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_id uuid; v_ok boolean := true; v_ref text := nullif(btrim(coalesce(p_ref, '')), '');
BEGIN
  IF NOT inf_pode('analisar') THEN RAISE EXCEPTION 'Sem permissão para vincular informações.'; END IF;
  IF NOT EXISTS (SELECT 1 FROM inf_informes WHERE id = p_id) THEN RAISE EXCEPTION 'Informe não encontrado.'; END IF;
  IF p_tipo = 'informe' THEN
    v_ok := v_ref IS NOT NULL AND v_ref <> p_id::text AND EXISTS (SELECT 1 FROM inf_informes WHERE id::text = v_ref);
  ELSIF p_tipo = 'pessoa_sicad' THEN
    v_ok := v_ref IS NOT NULL AND EXISTS (SELECT 1 FROM sicad_pessoas WHERE id::text = v_ref);
  ELSIF p_tipo = 'registro_int' THEN
    v_ok := v_ref IS NOT NULL AND to_regclass('public.int_entidades') IS NOT NULL AND EXISTS (SELECT 1 FROM int_entidades WHERE id::text = v_ref);
  ELSIF p_tipo = 'dossie' THEN
    v_ok := v_ref IS NOT NULL AND to_regclass('public.int_dossies') IS NOT NULL AND EXISTS (SELECT 1 FROM int_dossies WHERE id::text = v_ref);
  ELSIF p_tipo = 'outro' THEN
    v_ok := length(btrim(coalesce(p_desc, ''))) >= 5;
  ELSE
    RAISE EXCEPTION 'Tipo de vínculo inválido.';
  END IF;
  IF NOT v_ok THEN RAISE EXCEPTION 'Referência do vínculo não encontrada (ou descrição curta demais).'; END IF;
  IF EXISTS (SELECT 1 FROM inf_relacionados WHERE informe_id = p_id AND tipo = p_tipo AND ref_id IS NOT DISTINCT FROM v_ref AND removido_em IS NULL AND p_tipo <> 'outro') THEN
    RAISE EXCEPTION 'Este vínculo já existe.';
  END IF;
  INSERT INTO inf_relacionados (informe_id, tipo, ref_id, descricao, criado_por_nome)
  VALUES (p_id, p_tipo, v_ref, left(nullif(btrim(coalesce(p_desc, '')), ''), 1000), inf_meu_nome()) RETURNING id INTO v_id;
  PERFORM inf_mov(p_id, NULL, 'vinculo', p_tipo, NULL, coalesce(v_ref, left(p_desc, 200)), NULL);
  RETURN v_id;
END $$;

CREATE OR REPLACE FUNCTION public.inf_desvincular(p_vinculo uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE r inf_relacionados;
BEGIN
  IF NOT inf_pode('analisar') THEN RAISE EXCEPTION 'Sem permissão.'; END IF;
  SELECT * INTO r FROM inf_relacionados WHERE id = p_vinculo AND removido_em IS NULL;
  IF NOT FOUND THEN RAISE EXCEPTION 'Vínculo não encontrado.'; END IF;
  UPDATE inf_relacionados SET removido_em = now(), removido_por_nome = inf_meu_nome() WHERE id = p_vinculo;
  PERFORM inf_mov(r.informe_id, NULL, 'vinculo_retirado', r.tipo, coalesce(r.ref_id, r.descricao), NULL, NULL);
END $$;

-- Agentes que podem ser responsáveis (para o seletor)
CREATE OR REPLACE FUNCTION public.inf_agentes() RETURNS TABLE (id uuid, nome text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT s.id, s.nome FROM sicad_perfis s
   WHERE inf_pode('ver') AND s.ativo = true
     AND (s.role = 'admin' OR (s.role = 'inteligencia' AND EXISTS (
          SELECT 1 FROM int_acessos a WHERE a.user_id = s.id AND 'informes_ver' = ANY (a.perms))))
   ORDER BY s.nome;
$$;

-- ── 8. RELATÓRIOS DE INTELIGÊNCIA ───────────────────────────────────────
CREATE OR REPLACE FUNCTION public.inf_salvar_relatorio(p_id uuid, p_informe uuid, p jsonb) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  r inf_relatorios; v_id uuid; v_num text; v_c jsonb; v_lat double precision; v_lng double precision;
  v_coords jsonb := '[]'::jsonb; v_pessoas jsonb := '[]'::jsonb; v_fotos jsonb := '[]'::jsonb; v_x jsonb; v_nome text; v_mud text[] := '{}';
BEGIN
  IF NOT inf_pode('relatorio') THEN RAISE EXCEPTION 'Sem permissão para elaborar relatórios de inteligência.'; END IF;
  IF jsonb_typeof(p) IS DISTINCT FROM 'object' THEN RAISE EXCEPTION 'Dados do relatório inválidos.'; END IF;

  -- coordenadas: [{lat,lng,descricao}] até 50
  IF jsonb_typeof(coalesce(p -> 'coordenadas', '[]'::jsonb)) <> 'array' OR jsonb_array_length(coalesce(p -> 'coordenadas', '[]'::jsonb)) > 50 THEN
    RAISE EXCEPTION 'Lista de coordenadas inválida (máx. 50).';
  END IF;
  FOR v_c IN SELECT * FROM jsonb_array_elements(coalesce(p -> 'coordenadas', '[]'::jsonb)) LOOP
    BEGIN v_lat := (v_c ->> 'lat')::double precision; v_lng := (v_c ->> 'lng')::double precision;
    EXCEPTION WHEN others THEN RAISE EXCEPTION 'Coordenada inválida no relatório.'; END;
    IF v_lat IS NULL OR v_lng IS NULL OR v_lat NOT BETWEEN -90 AND 90 OR v_lng NOT BETWEEN -180 AND 180 THEN RAISE EXCEPTION 'Coordenada fora do intervalo válido.'; END IF;
    v_coords := v_coords || jsonb_build_array(jsonb_build_object('lat', v_lat, 'lng', v_lng, 'descricao', left(coalesce(v_c ->> 'descricao', ''), 300)));
  END LOOP;

  -- pessoas do SICAD vinculadas: guarda só id + nome (minimização de dados)
  IF jsonb_typeof(coalesce(p -> 'pessoas_sicad', '[]'::jsonb)) <> 'array' OR jsonb_array_length(coalesce(p -> 'pessoas_sicad', '[]'::jsonb)) > 50 THEN
    RAISE EXCEPTION 'Lista de pessoas inválida (máx. 50).';
  END IF;
  FOR v_x IN SELECT * FROM jsonb_array_elements(coalesce(p -> 'pessoas_sicad', '[]'::jsonb)) LOOP
    SELECT nome INTO v_nome FROM sicad_pessoas WHERE id::text = (v_x ->> 'id');
    IF NOT FOUND THEN RAISE EXCEPTION 'Pessoa vinculada não encontrada no cadastro SICAD.'; END IF;
    v_pessoas := v_pessoas || jsonb_build_array(jsonb_build_object('id', v_x ->> 'id', 'nome', v_nome));
  END LOOP;

  IF p_id IS NULL THEN
    IF NOT EXISTS (SELECT 1 FROM inf_informes WHERE id = p_informe AND descartado_em IS NULL) THEN RAISE EXCEPTION 'Informe de origem não encontrado.'; END IF;
  ELSE
    SELECT * INTO r FROM inf_relatorios WHERE id = p_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Relatório não encontrado.'; END IF;
    IF r.status = 'finalizado' THEN RAISE EXCEPTION 'Relatório finalizado não pode ser alterado.'; END IF;
    p_informe := r.informe_id;
  END IF;

  -- fotografias do informe incluídas no relatório: precisam ser anexos do mesmo informe
  IF jsonb_typeof(coalesce(p -> 'fotos_informe', '[]'::jsonb)) <> 'array' THEN RAISE EXCEPTION 'Lista de fotografias inválida.'; END IF;
  FOR v_x IN SELECT * FROM jsonb_array_elements(coalesce(p -> 'fotos_informe', '[]'::jsonb)) LOOP
    IF NOT EXISTS (SELECT 1 FROM inf_anexos WHERE id::text = (v_x #>> '{}') AND informe_id = p_informe AND removido_em IS NULL AND mime LIKE 'image/%') THEN
      RAISE EXCEPTION 'Fotografia selecionada não pertence ao informe.';
    END IF;
    v_fotos := v_fotos || jsonb_build_array(v_x #>> '{}');
  END LOOP;

  IF p_id IS NULL THEN
    v_num := 'RELINT-' || to_char(now() AT TIME ZONE 'America/Sao_Paulo', 'YYYY') || '-' || lpad(nextval('inf_relatorio_seq')::text, 4, '0');
    INSERT INTO inf_relatorios (numero, informe_id, assunto, origem_informacao, descricao_fatos, informacoes_levantadas, individuos,
                                localizacao, coordenadas, pessoas_sicad, fotos_informe, analise, observacoes, conclusao, elaborado_por, elaborado_por_nome)
    VALUES (v_num, p_informe, inf_txt(p,'assunto',300), inf_txt(p,'origem_informacao',2000), inf_txt(p,'descricao_fatos',30000),
            inf_txt(p,'informacoes_levantadas',30000), inf_txt(p,'individuos',10000), inf_txt(p,'localizacao',2000),
            v_coords, v_pessoas, v_fotos, inf_txt(p,'analise',30000), inf_txt(p,'observacoes',10000), inf_txt(p,'conclusao',20000),
            auth.uid(), inf_meu_nome())
    RETURNING id INTO v_id;
    PERFORM inf_mov(p_informe, v_id, 'relatorio_criado', NULL, NULL, v_num, NULL);
  ELSE
    v_id := p_id;
    IF r.assunto IS DISTINCT FROM inf_txt(p,'assunto',300) THEN v_mud := array_append(v_mud, 'assunto'); END IF;
    IF r.origem_informacao IS DISTINCT FROM inf_txt(p,'origem_informacao',2000) THEN v_mud := array_append(v_mud, 'origem_informacao'); END IF;
    IF r.descricao_fatos IS DISTINCT FROM inf_txt(p,'descricao_fatos',30000) THEN v_mud := array_append(v_mud, 'descricao_fatos'); END IF;
    IF r.informacoes_levantadas IS DISTINCT FROM inf_txt(p,'informacoes_levantadas',30000) THEN v_mud := array_append(v_mud, 'informacoes_levantadas'); END IF;
    IF r.individuos IS DISTINCT FROM inf_txt(p,'individuos',10000) THEN v_mud := array_append(v_mud, 'individuos'); END IF;
    IF r.localizacao IS DISTINCT FROM inf_txt(p,'localizacao',2000) THEN v_mud := array_append(v_mud, 'localizacao'); END IF;
    IF r.coordenadas IS DISTINCT FROM v_coords THEN v_mud := array_append(v_mud, 'coordenadas'); END IF;
    IF r.pessoas_sicad IS DISTINCT FROM v_pessoas THEN v_mud := array_append(v_mud, 'pessoas_sicad'); END IF;
    IF r.fotos_informe IS DISTINCT FROM v_fotos THEN v_mud := array_append(v_mud, 'fotos_informe'); END IF;
    IF r.analise IS DISTINCT FROM inf_txt(p,'analise',30000) THEN v_mud := array_append(v_mud, 'analise'); END IF;
    IF r.observacoes IS DISTINCT FROM inf_txt(p,'observacoes',10000) THEN v_mud := array_append(v_mud, 'observacoes'); END IF;
    IF r.conclusao IS DISTINCT FROM inf_txt(p,'conclusao',20000) THEN v_mud := array_append(v_mud, 'conclusao'); END IF;
    UPDATE inf_relatorios SET
      assunto = inf_txt(p,'assunto',300), origem_informacao = inf_txt(p,'origem_informacao',2000),
      descricao_fatos = inf_txt(p,'descricao_fatos',30000), informacoes_levantadas = inf_txt(p,'informacoes_levantadas',30000),
      individuos = inf_txt(p,'individuos',10000), localizacao = inf_txt(p,'localizacao',2000),
      coordenadas = v_coords, pessoas_sicad = v_pessoas, fotos_informe = v_fotos,
      analise = inf_txt(p,'analise',30000), observacoes = inf_txt(p,'observacoes',10000), conclusao = inf_txt(p,'conclusao',20000),
      atualizado_em = now(), atualizado_por_nome = inf_meu_nome()
    WHERE id = p_id;
    IF array_length(v_mud, 1) > 0 THEN
      PERFORM inf_mov(p_informe, v_id, 'relatorio_editado', array_to_string(v_mud, ', '), NULL, NULL, jsonb_build_object('campos', to_jsonb(v_mud)));
    END IF;
  END IF;
  RETURN v_id;
END $$;

CREATE OR REPLACE FUNCTION public.inf_finalizar_relatorio(p_id uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE r inf_relatorios;
BEGIN
  IF NOT inf_pode('relatorio') THEN RAISE EXCEPTION 'Sem permissão para finalizar relatórios.'; END IF;
  SELECT * INTO r FROM inf_relatorios WHERE id = p_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Relatório não encontrado.'; END IF;
  IF r.status = 'finalizado' THEN RAISE EXCEPTION 'Relatório já finalizado.'; END IF;
  IF r.assunto IS NULL OR r.descricao_fatos IS NULL OR r.analise IS NULL OR r.conclusao IS NULL THEN
    RAISE EXCEPTION 'Para finalizar, preencha assunto, descrição dos fatos, análise e conclusão.';
  END IF;
  UPDATE inf_relatorios SET status = 'finalizado', finalizado_em = now(), finalizado_por_nome = inf_meu_nome() WHERE id = p_id;
  PERFORM inf_mov(r.informe_id, p_id, 'relatorio_finalizado', 'status', 'rascunho', 'finalizado', jsonb_build_object('numero', r.numero));
END $$;

-- ── 9. REGISTRO DE ACESSOS + CONTROLE DE EXPORTAÇÃO ─────────────────────
-- Chamado ao abrir informe, abrir anexo e ANTES de gerar PDF (sem permissão
-- de exportar, a função recusa e o PDF não é gerado).
CREATE OR REPLACE FUNCTION public.inf_registrar_acesso(p_informe uuid, p_relatorio uuid, p_acao text, p_det jsonb)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE i inf_informes;
BEGIN
  IF NOT inf_pode('ver') THEN RAISE EXCEPTION 'Sem permissão para acessar informes.'; END IF;
  IF p_acao NOT IN ('visualizar','abrir_anexo','exportar_pdf','listar','mapa') THEN RAISE EXCEPTION 'Ação inválida.'; END IF;
  IF p_acao = 'exportar_pdf' THEN
    IF NOT inf_pode('exportar') THEN RAISE EXCEPTION 'Sem permissão para exportar relatórios em PDF.'; END IF;
    IF NOT EXISTS (SELECT 1 FROM inf_relatorios WHERE id = p_relatorio) THEN RAISE EXCEPTION 'Relatório não encontrado.'; END IF;
  END IF;
  INSERT INTO inf_acessos (informe_id, relatorio_id, acao, detalhe, usuario_id, usuario_nome)
  VALUES (p_informe, p_relatorio, p_acao, p_det, auth.uid(), inf_meu_nome());
  IF p_acao = 'exportar_pdf' THEN
    PERFORM inf_mov((SELECT informe_id FROM inf_relatorios WHERE id = p_relatorio), p_relatorio, 'relatorio_exportado', NULL, NULL, NULL, p_det);
  END IF;
  -- 1ª abertura por agente que analisa: NOVO → PENDENTE DE ANÁLISE (recebido)
  IF p_acao = 'visualizar' AND p_informe IS NOT NULL AND inf_pode('analisar') THEN
    SELECT * INTO i FROM inf_informes WHERE id = p_informe FOR UPDATE;
    IF FOUND AND i.status = 'novo' THEN
      UPDATE inf_informes SET status = 'pendente', atualizado_em = now(), atualizado_por_nome = inf_meu_nome() WHERE id = p_informe;
      PERFORM inf_mov(p_informe, NULL, 'recebido', 'status', 'novo', 'pendente', NULL);
    END IF;
  END IF;
END $$;

-- ── 10. RETENÇÃO E DESCARTE (LGPD) ──────────────────────────────────────
CREATE OR REPLACE FUNCTION public.inf_definir_retencao(p_anos int, p_norma text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT is_admin() THEN RAISE EXCEPTION 'Somente o administrador define a política de retenção.'; END IF;
  IF p_anos IS NOT NULL AND (p_anos < 1 OR p_anos > 100) THEN RAISE EXCEPTION 'Prazo deve ficar entre 1 e 100 anos.'; END IF;
  IF p_anos IS NOT NULL AND length(btrim(coalesce(p_norma, ''))) < 5 THEN RAISE EXCEPTION 'Informe a norma que fundamenta o prazo.'; END IF;
  UPDATE inf_retencao SET prazo_arquivado_anos = p_anos, norma_referencia = nullif(btrim(coalesce(p_norma, '')), ''),
         atualizado_em = now(), atualizado_por_nome = inf_meu_nome() WHERE id = 1;
END $$;

-- Informes arquivados há mais tempo que o prazo (candidatos a descarte)
CREATE OR REPLACE FUNCTION public.inf_candidatos_descarte() RETURNS TABLE (id uuid, protocolo text, arquivado_em timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT i.id, i.protocolo, i.arquivado_em FROM inf_informes i, inf_retencao r
   WHERE is_admin() AND r.id = 1 AND r.prazo_arquivado_anos IS NOT NULL
     AND i.status = 'arquivado' AND i.descartado_em IS NULL
     AND i.arquivado_em < now() - make_interval(years => r.prazo_arquivado_anos)
   ORDER BY i.arquivado_em;
$$;

-- Descarte = anonimização auditada. Protocolo, datas e histórico permanecem.
-- Os arquivos do bucket são listados no retorno para remoção pelo painel do Storage.
CREATE OR REPLACE FUNCTION public.inf_descartar_informe(p_id uuid, p_ato text) RETURNS text[]
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_paths text[];
BEGIN
  IF NOT is_admin() THEN RAISE EXCEPTION 'Somente o administrador executa descarte.'; END IF;
  IF length(btrim(coalesce(p_ato, ''))) < 5 THEN RAISE EXCEPTION 'Informe o ato/documento que autoriza o descarte.'; END IF;
  IF NOT EXISTS (SELECT 1 FROM inf_candidatos_descarte() c WHERE c.id = p_id) THEN
    RAISE EXCEPTION 'Informe fora do prazo de descarte (ou política de retenção não definida).';
  END IF;
  SELECT array_agg(storage_path) INTO v_paths FROM inf_anexos WHERE informe_id = p_id;
  UPDATE inf_informes SET descricao = '[conteúdo descartado conforme política de retenção]', endereco = NULL, quadra = NULL, conjunto = NULL,
         lote = NULL, rua = NULL, ponto_referencia = NULL, lat = NULL, lng = NULL, complementares = NULL,
         descartado_em = now(), descartado_ato = left(btrim(p_ato), 500) WHERE id = p_id;
  UPDATE inf_individuos SET nome = NULL, apelido = NULL, outras_ident = '[descartado]', sicad_pessoa_id = NULL WHERE informe_id = p_id;
  UPDATE inf_relatorios SET assunto = '[descartado]', origem_informacao = NULL, descricao_fatos = NULL, informacoes_levantadas = NULL,
         individuos = NULL, localizacao = NULL, coordenadas = '[]', pessoas_sicad = '[]', fotos_informe = '[]',
         analise = NULL, observacoes = NULL, conclusao = NULL WHERE informe_id = p_id;
  UPDATE inf_anexos SET removido_em = coalesce(removido_em, now()), removido_por_nome = inf_meu_nome(),
         removido_motivo = 'Descarte: ' || left(btrim(p_ato), 400), legenda = NULL WHERE informe_id = p_id;
  PERFORM inf_mov(p_id, NULL, 'descarte', NULL, NULL, NULL, jsonb_build_object('ato', left(btrim(p_ato), 500), 'arquivos', coalesce(array_length(v_paths, 1), 0)));
  RETURN coalesce(v_paths, '{}');
END $$;

-- ── 11. GRANTS / RLS ────────────────────────────────────────────────────
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['inf_informes','inf_individuos','inf_relatorios','inf_anexos','inf_observacoes','inf_relacionados','inf_movimentacoes','inf_acessos','inf_retencao'] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('REVOKE ALL ON public.%I FROM PUBLIC, anon, authenticated', t);
    EXECUTE format('GRANT SELECT ON public.%I TO authenticated', t);
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', t || '_sel', t);
    EXECUTE format('CREATE POLICY %I ON public.%I FOR SELECT TO authenticated USING (public.inf_pode(''ver''))', t || '_sel', t);
  END LOOP;
END $$;
REVOKE ALL ON SEQUENCE public.inf_protocolo_seq, public.inf_relatorio_seq FROM PUBLIC, anon, authenticated;

-- As funções internas não ficam expostas na API
REVOKE ALL ON FUNCTION public.inf_mov(uuid,uuid,text,text,text,text,jsonb) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.inf_gravar_anexo(uuid,uuid,text,text,text,text,bigint,text,text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.inf_txt(jsonb,text,int) FROM PUBLIC, anon, authenticated;

DO $$
DECLARE f text;
BEGIN
  FOREACH f IN ARRAY ARRAY[
    'inf_pode(text)', 'inf_pode_registrar()', 'inf_meu_nome()', 'inf_meus_direitos()',
    'inf_registrar_informe(jsonb)', 'inf_meus_protocolos()', 'inf_storage_pode_inserir(text)',
    'inf_anexar_envio(uuid,text,text,text,bigint,text)', 'inf_anexar(uuid,uuid,text,text,text,text,bigint,text,text)',
    'inf_remover_anexo(uuid,text)', 'inf_atualizar_analise(uuid,jsonb)', 'inf_add_observacao(uuid,text)',
    'inf_add_individuo(uuid,jsonb)', 'inf_vincular_individuo(uuid,text)', 'inf_vincular(uuid,text,text,text)',
    'inf_desvincular(uuid)', 'inf_agentes()', 'inf_salvar_relatorio(uuid,uuid,jsonb)', 'inf_finalizar_relatorio(uuid)',
    'inf_registrar_acesso(uuid,uuid,text,jsonb)', 'inf_definir_retencao(int,text)', 'inf_candidatos_descarte()',
    'inf_descartar_informe(uuid,text)'] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION public.%s FROM PUBLIC, anon', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION public.%s TO authenticated', f);
  END LOOP;
END $$;

-- ── 12. STORAGE: bucket privado inf-anexos ──────────────────────────────
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('inf-anexos', 'inf-anexos', false, 15728640, ARRAY['image/jpeg','image/png','image/webp','application/pdf'])
ON CONFLICT (id) DO UPDATE SET public = false, file_size_limit = 15728640,
  allowed_mime_types = ARRAY['image/jpeg','image/png','image/webp','application/pdf'];

DROP POLICY IF EXISTS inf_anexos_obj_sel ON storage.objects;
DROP POLICY IF EXISTS inf_anexos_obj_ins ON storage.objects;
-- Leitura: só quem tem acesso à Gestão de Informes (o autor do envio NÃO lê)
CREATE POLICY inf_anexos_obj_sel ON storage.objects FOR SELECT TO authenticated
  USING (bucket_id = 'inf-anexos' AND public.inf_pode('ver'));
-- Envio: autor (pasta envio/, 2 h) · agente (analise/) · relatório (relatorio/)
CREATE POLICY inf_anexos_obj_ins ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'inf-anexos' AND public.inf_storage_pode_inserir(name));
-- Sem UPDATE/DELETE: arquivo enviado não é sobrescrito nem apagado pela API.

NOTIFY pgrst, 'reload schema';

COMMIT;

-- Conferência (deve listar 9 tabelas inf_*):
SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename LIKE 'inf\_%' ORDER BY 1;

-- FIM DA MIGRATION V24
