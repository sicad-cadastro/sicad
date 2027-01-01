-- ═══════════════════════════════════════════════════════════════════════
-- SICAD — Migration V25 · RP edita cadastros + Informes vincula cadastrado
-- Data: 2027-01-01
--
-- 1) RP passa a EDITAR cadastros de pessoas (e remover vínculos que lançou).
--    Continua SEM excluir cadastro e sem dedup/limpeza em massa.
-- 2) Informes: quando quem registra escolhe um cadastrado sugerido, o
--    indivíduo já chega vinculado ao cadastro SICAD (sicad_pessoa_id).
--
-- Não altera nenhum usuário nem dado existente. Idempotente.
-- Cole o ARQUIVO INTEIRO (termina em "FIM DA MIGRATION V25") → Run.
-- ═══════════════════════════════════════════════════════════════════════

BEGIN;

-- ── 1. RP edita pessoas ────────────────────────────────────────────────
DROP POLICY IF EXISTS "pessoas_update" ON sicad_pessoas;
CREATE POLICY "pessoas_update" ON sicad_pessoas FOR UPDATE TO authenticated
  USING (sicad_pode_editar() OR coalesce(current_user_role() = 'rp', false))
  WITH CHECK (sicad_pode_editar() OR coalesce(current_user_role() = 'rp', false));

DROP POLICY IF EXISTS sv_upd ON sicad_vinculos;
CREATE POLICY sv_upd ON sicad_vinculos FOR UPDATE TO authenticated
  USING (sicad_pode_editar() OR coalesce(current_user_role() = 'rp', false))
  WITH CHECK (sicad_pode_editar() OR coalesce(current_user_role() = 'rp', false));

-- ── 2. Informes: indivíduo escolhido da lista já vem vinculado ─────────
CREATE OR REPLACE FUNCTION public.inf_registrar_informe(p jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_id uuid; v_prot text; v_desc text; v_lat double precision; v_lng double precision;
  v_data date; v_hora time; v_ind jsonb; v_n int := 0; v_reg timestamptz; v_pes text; v_pes_nome text;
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
    -- pessoa escolhida da sugestão: só vincula se o cadastro existe
    v_pes := inf_txt(v_ind,'sicad_pessoa_id',64); v_pes_nome := NULL;
    IF v_pes IS NOT NULL THEN
      SELECT nome INTO v_pes_nome FROM sicad_pessoas WHERE id::text = v_pes;
      IF NOT FOUND THEN v_pes := NULL; END IF;
    END IF;
    INSERT INTO inf_individuos (informe_id, nome, apelido, outras_ident, incluido_por,
                                sicad_pessoa_id, vinculado_por_nome, vinculado_em)
    VALUES (v_id, inf_txt(v_ind,'nome',200), inf_txt(v_ind,'apelido',120), inf_txt(v_ind,'outras_ident',500), 'autor',
            v_pes, CASE WHEN v_pes IS NULL THEN NULL ELSE inf_meu_nome() END,
            CASE WHEN v_pes IS NULL THEN NULL ELSE now() END);
    v_n := v_n + 1;
  END LOOP;

  PERFORM inf_mov(v_id, NULL, 'registro', NULL, NULL, 'novo', jsonb_build_object('individuos', v_n));
  RETURN jsonb_build_object('id', v_id, 'protocolo', v_prot, 'registrado_em', v_reg);
END $$;

COMMIT;

NOTIFY pgrst, 'reload schema';

-- Conferência: deve listar as duas regras com 'rp'
SELECT tablename, policyname FROM pg_policies
 WHERE policyname IN ('pessoas_update','sv_upd') AND qual ILIKE '%rp%' ORDER BY 1;

-- FIM DA MIGRATION V25
