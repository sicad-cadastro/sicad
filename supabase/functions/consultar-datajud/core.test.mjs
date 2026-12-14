import assert from 'node:assert/strict';
import test from 'node:test';
import { createDataJudHandler, normalizeNumeroCnj } from './core.mjs';

const ENV = {
  SUPABASE_URL: 'https://sicad.test.supabase.co',
  SUPABASE_ANON_KEY: 'test-anon',
  SUPABASE_SERVICE_ROLE_KEY: 'test-service-role',
  DATAJUD_API_KEY: 'test-datajud-key'
};
const PROCESS_NUMBER = '00008323520184013202';
const AUTH_USER = { id: 'user-123', email: 'agent@test.local' };
const PROFILE = [{ role: 'inteligencia', ativo: true }];

function fakeFetch({ hits = [], dataJudStatus = 200, profile = PROFILE, timedOut = false } = {}) {
  const calls = [];
  const fetchImpl = async (input, init = {}) => {
    const url = String(input);
    calls.push({ url, init });
    if (url.endsWith('/auth/v1/user')) return Response.json(AUTH_USER);
    if (url.includes('/rest/v1/sicad_perfis')) return Response.json(profile);
    if (url.endsWith('/rest/v1/sicad_audit')) return Response.json([{ id: 'audit-123' }], { status: 201 });
    if (url.includes('/rest/v1/sicad_audit?id=')) return new Response(null, { status: 204 });
    if (url.includes('api-publica.datajud.cnj.jus.br')) {
      if (dataJudStatus !== 200) return Response.json({ error: 'unavailable' }, { status: dataJudStatus });
      return Response.json({ timed_out: timedOut, hits: { total: { value: hits.length }, hits } });
    }
    throw new Error(`Unexpected request: ${url}`);
  };
  return { fetchImpl, calls };
}

function request(body = { numeroProcesso: PROCESS_NUMBER, tribunal: 'trf1' }) {
  return new Request('https://edge.test/consultar-datajud', {
    method: 'POST',
    headers: { Authorization: 'Bearer test-user-token', 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  });
}

test('validates and normalizes the CNJ example published by DataJud', () => {
  assert.equal(normalizeNumeroCnj('0000832-35.2018.4.01.3202'), PROCESS_NUMBER);
  assert.equal(normalizeNumeroCnj('00008323520184013203'), null);
  assert.equal(normalizeNumeroCnj('0000832352018401320'), null);
});

test('queries only the official tribunal endpoint, maps documented fields and audits the result', async () => {
  const source = {
    numeroProcesso: PROCESS_NUMBER,
    tribunal: 'TRF1',
    classe: { nome: 'Procedimento do Juizado Especial Cível' },
    assuntos: [{ codigo: 6177, nome: 'Concessão' }],
    dataAjuizamento: '2018-10-29T00:00:00.000Z',
    grau: 'JE',
    orgaoJulgador: { nome: 'JEF Adj - Tefé' },
    movimentos: [
      { codigo: 26, nome: 'Distribuição', dataHora: '2018-10-30T14:06:24.000Z' },
      { codigo: 14732, nome: 'Conversão de Autos Físicos em Eletrônicos', dataHora: '2020-08-05T01:15:18.000Z' }
    ]
  };
  const { fetchImpl, calls } = fakeFetch({ hits: [{ _source: source }] });
  const handler = createDataJudHandler({ env: ENV, fetchImpl, clock: () => new Date('2026-12-14T13:00:00.000Z') });
  const response = await handler(request({ numeroProcesso: '0000832-35.2018.4.01.3202', tribunal: 'trf1' }));
  const result = await response.json();
  const datajudCall = calls.find(call => call.url.includes('api-publica.datajud.cnj.jus.br'));
  const auditCall = calls.find(call => call.url.endsWith('/rest/v1/sicad_audit'));
  const sentBody = JSON.parse(datajudCall.init.body);

  assert.equal(response.status, 200);
  assert.equal(result.processos[0].numeroProcesso, PROCESS_NUMBER);
  assert.equal(result.processos[0].movimentacoes[0].nome, 'Conversão de Autos Físicos em Eletrônicos');
  assert.equal(datajudCall.url, 'https://api-publica.datajud.cnj.jus.br/api_publica_trf1/_search');
  assert.equal(datajudCall.init.headers.Authorization, 'APIKey test-datajud-key');
  assert.deepEqual(sentBody.query.match, { numeroProcesso: PROCESS_NUMBER });
  assert.deepEqual(sentBody._source, ['numeroProcesso', 'tribunal', 'classe', 'assuntos', 'dataAjuizamento', 'movimentos', 'grau', 'orgaoJulgador']);
  assert.equal(JSON.parse(auditCall.init.body).acao, 'int_consulta_datajud');
  assert.equal(JSON.parse(auditCall.init.body).detalhes.consultado_em, result.consultadoEm);
  assert.equal(JSON.stringify(result).includes('test-datajud-key'), false);
});

test('returns an empty result without treating it as an API failure', async () => {
  const { fetchImpl } = fakeFetch();
  const handler = createDataJudHandler({ env: ENV, fetchImpl });
  const response = await handler(request());
  const result = await response.json();
  assert.equal(response.status, 200);
  assert.deepEqual(result.processos, []);
  assert.equal(result.total, 0);
});

test('rejects invalid CNJ numbers and unsupported tribunal aliases before calling DataJud', async () => {
  const invalidNumber = fakeFetch();
  const invalidNumberHandler = createDataJudHandler({ env: ENV, fetchImpl: invalidNumber.fetchImpl });
  const badNumberResponse = await invalidNumberHandler(request({ numeroProcesso: '00008323520184013203', tribunal: 'trf1' }));
  assert.equal(badNumberResponse.status, 400);
  assert.equal(invalidNumber.calls.some(call => call.url.includes('api-publica.datajud.cnj.jus.br')), false);

  const invalidCourt = fakeFetch();
  const invalidCourtHandler = createDataJudHandler({ env: ENV, fetchImpl: invalidCourt.fetchImpl });
  const badCourtResponse = await invalidCourtHandler(request({ numeroProcesso: PROCESS_NUMBER, tribunal: 'https://attacker.example' }));
  assert.equal(badCourtResponse.status, 400);
  assert.equal(invalidCourt.calls.some(call => call.url.includes('api-publica.datajud.cnj.jus.br')), false);
});

test('blocks users outside the authorized SICAD profiles', async () => {
  const { fetchImpl, calls } = fakeFetch({ profile: [{ role: 'rp', ativo: true }] });
  const handler = createDataJudHandler({ env: ENV, fetchImpl });
  const response = await handler(request());
  assert.equal(response.status, 403);
  assert.equal(calls.some(call => call.url.includes('api-publica.datajud.cnj.jus.br')), false);
});

test('surfaces DataJud unavailability and records the failed attempt', async () => {
  const { fetchImpl, calls } = fakeFetch({ dataJudStatus: 503 });
  const handler = createDataJudHandler({ env: ENV, fetchImpl });
  const response = await handler(request());
  const result = await response.json();
  const auditUpdate = calls.find(call => call.init.method === 'PATCH');
  assert.equal(response.status, 502);
  assert.equal(result.code, 'datajud_unavailable');
  assert.equal(JSON.parse(auditUpdate.init.body).detalhes.status, 'falha_datajud');
});

test('surfaces DataJud timeouts and records the timeout', async () => {
  const { fetchImpl, calls } = fakeFetch({ timedOut: true });
  const handler = createDataJudHandler({ env: ENV, fetchImpl });
  const response = await handler(request());
  const result = await response.json();
  const auditUpdate = calls.find(call => call.init.method === 'PATCH');
  assert.equal(response.status, 504);
  assert.equal(result.code, 'datajud_timeout');
  assert.equal(JSON.parse(auditUpdate.init.body).detalhes.status, 'timeout_datajud');
});

test('does not send requests to DataJud when the server-side API key is missing', async () => {
  const { fetchImpl, calls } = fakeFetch();
  const handler = createDataJudHandler({ env: { ...ENV, DATAJUD_API_KEY: '' }, fetchImpl });
  const response = await handler(request());
  const result = await response.json();
  assert.equal(response.status, 503);
  assert.equal(result.code, 'datajud_not_configured');
  assert.equal(calls.some(call => call.url.includes('api-publica.datajud.cnj.jus.br')), false);
});

test('does not disguise an invalid upstream payload as an empty search result', async () => {
  const { fetchImpl: baseFetch } = fakeFetch();
  const fetchImpl = async (input, init) => {
    if (String(input).includes('api-publica.datajud.cnj.jus.br')) return Response.json({ took: 4 });
    return baseFetch(input, init);
  };
  const handler = createDataJudHandler({ env: ENV, fetchImpl });
  const response = await handler(request());
  const result = await response.json();
  assert.equal(response.status, 502);
  assert.equal(result.code, 'invalid_datajud_response');
});
