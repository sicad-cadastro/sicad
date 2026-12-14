const DATAJUD_BASE_URL = 'https://api-publica.datajud.cnj.jus.br';
const TRIBUNAIS = new Set([
  'tst', 'tse', 'stj', 'stm',
  'trf1', 'trf2', 'trf3', 'trf4', 'trf5', 'trf6',
  'tjac', 'tjal', 'tjam', 'tjap', 'tjba', 'tjce', 'tjdft', 'tjes', 'tjgo',
  'tjma', 'tjmg', 'tjms', 'tjmt', 'tjpa', 'tjpb', 'tjpe', 'tjpi', 'tjpr',
  'tjrj', 'tjrn', 'tjro', 'tjrr', 'tjrs', 'tjsc', 'tjse', 'tjsp', 'tjto',
  ...Array.from({ length: 24 }, (_, i) => `trt${i + 1}`),
  'tre-ac', 'tre-al', 'tre-am', 'tre-ap', 'tre-ba', 'tre-ce', 'tre-dft',
  'tre-es', 'tre-go', 'tre-ma', 'tre-mg', 'tre-ms', 'tre-mt', 'tre-pa',
  'tre-pb', 'tre-pe', 'tre-pi', 'tre-pr', 'tre-rj', 'tre-rn', 'tre-ro',
  'tre-rr', 'tre-rs', 'tre-sc', 'tre-se', 'tre-sp', 'tre-to',
  'tjmmg', 'tjmrs', 'tjmsp'
]);

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'authorization, apikey, x-client-info, content-type',
  'Content-Type': 'application/json; charset=utf-8'
};

const SOURCE_FIELDS = [
  'numeroProcesso', 'tribunal', 'classe', 'assuntos', 'dataAjuizamento',
  'movimentos', 'grau', 'orgaoJulgador'
];

export function normalizeNumeroCnj(value) {
  if (typeof value !== 'string' || !/^[\d.\-\s]+$/.test(value.trim())) return null;
  const digits = value.replace(/\D/g, '');
  if (digits.length !== 20) return null;
  const base = digits.slice(0, 7) + digits.slice(9) + '00';
  const checkDigit = 98n - (BigInt(base) % 97n);
  if (Number(digits.slice(7, 9)) !== Number(checkDigit)) return null;
  return digits;
}

function jsonResponse(status, payload) {
  return new Response(JSON.stringify(payload), { status, headers: CORS_HEADERS });
}

function officialMetadata(source) {
  const movements = Array.isArray(source.movimentos) ? source.movimentos : [];
  return {
    numeroProcesso: typeof source.numeroProcesso === 'string' ? source.numeroProcesso : null,
    tribunal: typeof source.tribunal === 'string' ? source.tribunal : null,
    classe: typeof source.classe?.nome === 'string' ? source.classe.nome : null,
    assuntos: Array.isArray(source.assuntos)
      ? source.assuntos.filter(item => item && typeof item.nome === 'string')
        .map(item => ({ codigo: item.codigo ?? null, nome: item.nome }))
      : [],
    dataAjuizamento: typeof source.dataAjuizamento === 'string' ? source.dataAjuizamento : null,
    grau: typeof source.grau === 'string' ? source.grau : null,
    orgaoJulgador: typeof source.orgaoJulgador?.nome === 'string' ? source.orgaoJulgador.nome : null,
    movimentacoes: movements
      .filter(item => item && typeof item.nome === 'string')
      .map(item => ({
        codigo: item.codigo ?? null,
        nome: item.nome,
        dataHora: typeof item.dataHora === 'string' ? item.dataHora : null
      }))
      .sort((a, b) => {
        const dataA = Date.parse(a.dataHora || '');
        const dataB = Date.parse(b.dataHora || '');
        if (!Number.isFinite(dataA)) return Number.isFinite(dataB) ? 1 : 0;
        if (!Number.isFinite(dataB)) return -1;
        return dataB - dataA;
      })
      .slice(0, 10)
  };
}

function requiredEnv(env, key) {
  return typeof env[key] === 'string' ? env[key].trim() : '';
}

function supabaseHeaders(apiKey, bearer) {
  return {
    apikey: apiKey,
    Authorization: `Bearer ${bearer}`,
    'Content-Type': 'application/json'
  };
}

async function updateAudit(fetchImpl, url, serviceKey, auditId, status, extra = {}) {
  const response = await fetchImpl(
    `${url}/rest/v1/sicad_audit?id=eq.${encodeURIComponent(auditId)}`,
    {
      method: 'PATCH',
      headers: { ...supabaseHeaders(serviceKey, serviceKey), Prefer: 'return=minimal' },
      body: JSON.stringify({ detalhes: { status, ...extra } })
    }
  );
  if (!response.ok) throw new Error(`audit update ${response.status}`);
}

async function insertAudit(fetchImpl, url, serviceKey, user, profile, numeroProcesso, tribunal, consultadoEm) {
  const response = await fetchImpl(`${url}/rest/v1/sicad_audit`, {
    method: 'POST',
    headers: { ...supabaseHeaders(serviceKey, serviceKey), Prefer: 'return=representation' },
    body: JSON.stringify({
      user_id: user.id,
      user_email: user.email || null,
      user_role: profile.role,
      acao: 'int_consulta_datajud',
      recurso: 'processo',
      recurso_id: numeroProcesso,
      detalhes: { tribunal, consultado_em: consultadoEm, status: 'em_andamento' }
    })
  });
  if (!response.ok) throw new Error(`audit insert ${response.status}`);
  const rows = await response.json();
  if (!Array.isArray(rows) || !rows[0]?.id) throw new Error('audit insert without id');
  return rows[0].id;
}

export function createDataJudHandler({ env, fetchImpl = fetch, clock = () => new Date() }) {
  return async function handleDataJud(request) {
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS_HEADERS });
    if (request.method !== 'POST') return jsonResponse(405, { code: 'method_not_allowed', message: 'Use POST.' });

    const bearer = (request.headers.get('authorization') || '').match(/^Bearer\s+(.+)$/i)?.[1];
    if (!bearer) return jsonResponse(401, { code: 'unauthorized', message: 'Sessão inválida. Entre novamente no SICAD.' });

    const supabaseUrl = requiredEnv(env, 'SUPABASE_URL').replace(/\/+$/, '');
    const anonKey = requiredEnv(env, 'SUPABASE_ANON_KEY');
    const serviceKey = requiredEnv(env, 'SUPABASE_SERVICE_ROLE_KEY');
    if (!supabaseUrl || !anonKey || !serviceKey) {
      return jsonResponse(503, { code: 'backend_not_configured', message: 'O backend DataJud ainda não está configurado no Supabase.' });
    }

    let user;
    let profile;
    try {
      const userResponse = await fetchImpl(`${supabaseUrl}/auth/v1/user`, {
        headers: { apikey: anonKey, Authorization: `Bearer ${bearer}` }
      });
      if (!userResponse.ok) return jsonResponse(401, { code: 'unauthorized', message: 'Sessão inválida. Entre novamente no SICAD.' });
      user = await userResponse.json();
      if (!user?.id) return jsonResponse(401, { code: 'unauthorized', message: 'Sessão inválida. Entre novamente no SICAD.' });

      const profileResponse = await fetchImpl(
        `${supabaseUrl}/rest/v1/sicad_perfis?id=eq.${encodeURIComponent(user.id)}&select=role,ativo`,
        { headers: supabaseHeaders(anonKey, bearer) }
      );
      if (!profileResponse.ok) {
        return jsonResponse(503, { code: 'profile_unavailable', message: 'Não foi possível validar o perfil no SICAD.' });
      }
      const profiles = await profileResponse.json();
      profile = Array.isArray(profiles) ? profiles[0] : null;
    } catch (error) {
      console.error('[DataJud] Falha ao validar sessão/perfil:', error?.name || 'erro');
      return jsonResponse(503, { code: 'auth_unavailable', message: 'Não foi possível validar a sessão no SICAD.' });
    }

    if (!profile?.ativo || !['admin', 'inteligencia'].includes(profile.role)) {
      return jsonResponse(403, { code: 'forbidden', message: 'A Consulta DataJud está disponível somente para os perfis ADMIN e INTELIGÊNCIA.' });
    }

    let body;
    try {
      body = await request.json();
    } catch {
      return jsonResponse(400, { code: 'invalid_json', message: 'Envie os dados da consulta em formato JSON.' });
    }

    const numeroProcesso = normalizeNumeroCnj(body?.numeroProcesso);
    if (!numeroProcesso) {
      return jsonResponse(400, { code: 'invalid_process_number', message: 'Informe um número CNJ válido, com 20 dígitos e dígito verificador correto.' });
    }

    const tribunal = typeof body?.tribunal === 'string' ? body.tribunal.toLowerCase() : '';
    if (!TRIBUNAIS.has(tribunal)) {
      return jsonResponse(400, { code: 'invalid_tribunal', message: 'Selecione um tribunal disponível na lista.' });
    }

    const consultadoEm = clock().toISOString();
    let auditId;
    try {
      auditId = await insertAudit(fetchImpl, supabaseUrl, serviceKey, user, profile, numeroProcesso, tribunal, consultadoEm);
    } catch (error) {
      console.error('[DataJud] Não foi possível registrar a consulta:', error?.message || 'erro');
      return jsonResponse(503, { code: 'audit_unavailable', message: 'A consulta não foi enviada porque o SICAD não conseguiu registrar a auditoria.' });
    }

    const apiKey = requiredEnv(env, 'DATAJUD_API_KEY');
    if (!apiKey) {
      try {
        await updateAudit(fetchImpl, supabaseUrl, serviceKey, auditId, 'falha_configuracao');
      } catch (error) {
        console.error('[DataJud] Falha ao atualizar auditoria:', error?.message || 'erro');
      }
      return jsonResponse(503, { code: 'datajud_not_configured', message: 'A chave oficial do DataJud ainda não foi configurada no backend.' });
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 20000);
    try {
      const upstream = await fetchImpl(`${DATAJUD_BASE_URL}/api_publica_${tribunal}/_search`, {
        method: 'POST',
        headers: { Authorization: `APIKey ${apiKey}`, 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({
          size: 10,
          _source: SOURCE_FIELDS,
          query: { match: { numeroProcesso } }
        }),
        signal: controller.signal
      });
      if (!upstream.ok) {
        try {
          await updateAudit(fetchImpl, supabaseUrl, serviceKey, auditId, 'falha_datajud', { http_status: upstream.status });
        } catch (error) {
          console.error('[DataJud] Falha ao atualizar auditoria:', error?.message || 'erro');
        }
        return jsonResponse(502, { code: 'datajud_unavailable', message: 'O DataJud não está disponível agora. Tente novamente mais tarde.' });
      }

      const payload = await upstream.json();
      if (payload?.timed_out) {
        try {
          await updateAudit(fetchImpl, supabaseUrl, serviceKey, auditId, 'timeout_datajud');
        } catch (error) {
          console.error('[DataJud] Falha ao atualizar auditoria:', error?.message || 'erro');
        }
        return jsonResponse(504, { code: 'datajud_timeout', message: 'A consulta ao DataJud excedeu o tempo limite. Tente novamente.' });
      }

      const hits = payload?.hits?.hits;
      if (!Array.isArray(hits) || hits.some(hit => !hit?._source || typeof hit._source.numeroProcesso !== 'string')) {
        try {
          await updateAudit(fetchImpl, supabaseUrl, serviceKey, auditId, 'resposta_invalida');
        } catch (error) {
          console.error('[DataJud] Falha ao atualizar auditoria:', error?.message || 'erro');
        }
        return jsonResponse(502, { code: 'invalid_datajud_response', message: 'O DataJud retornou uma resposta fora do formato esperado. Tente novamente mais tarde.' });
      }

      const processos = hits.map(hit => officialMetadata(hit._source));
      const total = typeof payload?.hits?.total === 'number'
        ? payload.hits.total
        : Number(payload?.hits?.total?.value ?? processos.length);
      let auditoriaPendente = false;
      try {
        await updateAudit(fetchImpl, supabaseUrl, serviceKey, auditId, processos.length ? 'encontrado' : 'sem_resultado', {
          total_resultados: Number.isFinite(total) ? total : processos.length
        });
      } catch (error) {
        auditoriaPendente = true;
        console.error('[DataJud] Resultado consultado; auditoria ficou pendente de atualização:', error?.message || 'erro');
      }

      return jsonResponse(200, {
        consultadoEm,
        total: Number.isFinite(total) ? total : processos.length,
        processos,
        auditoriaPendente
      });
    } catch (error) {
      const timeout = controller.signal.aborted;
      try {
        await updateAudit(fetchImpl, supabaseUrl, serviceKey, auditId, timeout ? 'timeout_datajud' : 'falha_datajud');
      } catch (auditError) {
        console.error('[DataJud] Falha ao atualizar auditoria:', auditError?.message || 'erro');
      }
      console.error('[DataJud] Falha na consulta:', error?.name || 'erro');
      return timeout
        ? jsonResponse(504, { code: 'datajud_timeout', message: 'A consulta ao DataJud excedeu o tempo limite. Tente novamente.' })
        : jsonResponse(502, { code: 'datajud_unavailable', message: 'Não foi possível conectar ao DataJud. Tente novamente mais tarde.' });
    } finally {
      clearTimeout(timer);
    }
  };
}
