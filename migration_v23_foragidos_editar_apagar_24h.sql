-- SICAD — Migration V23 · Editar/apagar informes de Foragidos em até 24h
-- Somente o responsável pelo lançamento altera o próprio informe.
-- A exclusão é lógica (removido_em), preservando auditoria e histórico.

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
    IF OLD.criado_em < now() - interval '24 hours' THEN
      RAISE EXCEPTION 'O prazo de 24 horas para editar ou apagar este informe terminou'
        USING ERRCODE = '42501';
    END IF;
    IF auth.uid() IS DISTINCT FROM OLD.responsavel_id AND NOT is_admin() THEN
      RAISE EXCEPTION 'Somente quem lançou este informe pode editar ou apagar'
        USING ERRCODE = '42501';
    END IF;
    NEW.responsavel_id := OLD.responsavel_id;
    NEW.responsavel_nome := OLD.responsavel_nome;
    NEW.criado_em := OLD.criado_em;
    NEW.alerta_id := OLD.alerta_id;
    NEW.pessoa_id := OLD.pessoa_id;
    NEW.atualizado_em := now();

    IF NEW.removido_em IS NOT NULL AND OLD.removido_em IS NULL THEN
      NEW.removido_por := coalesce(auth.uid(), NEW.removido_por);
      IF length(coalesce(trim(NEW.removido_motivo),'')) = 0 THEN
        NEW.removido_motivo := 'Apagado pelo responsável em até 24 horas';
      END IF;
    END IF;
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

NOTIFY pgrst, 'reload schema';
