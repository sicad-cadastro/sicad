/* ═══════════════════════════════════════════════════════════════════════
   SICAD · INTELIGÊNCIA · GESTÃO DE INFORMES
   Carregado sob demanda pelo módulo Inteligência (views "informes" e
   "informesMapa"). Só funciona para ADMIN e agentes com "informes_ver":
   o banco recusa qualquer leitura ou gravação fora disso (migration v24).
   Depende de globais do SICAD: CU, SB, SB_ANON, supabase, esc, toast,
   showOv, hideOv, ICON, logAudit, L, viewPerson, window.jspdf.
   ═══════════════════════════════════════════════════════════════════════ */
(function () {
'use strict';

const BUCKET = 'inf-anexos';
const STATUS = { novo: 'Novo', pendente: 'Pendente de análise', em_analise: 'Em análise', aguardando_complementacao: 'Aguardando complementação', concluido: 'Concluído', arquivado: 'Arquivado' };
const PRIOR = { baixa: 'Baixa', media: 'Média', alta: 'Alta', urgente: 'Urgente' };
const COR_ST = { novo: ['#EFF6FF', '#1D4ED8', '#BFDBFE'], pendente: ['#FFFBEB', '#92400E', '#FDE68A'], em_analise: ['#ECFEFF', '#0E7490', '#A5F3FC'], aguardando_complementacao: ['#F5F3FF', '#6D28D9', '#DDD6FE'], concluido: ['#ECFDF5', '#047857', '#A7F3D0'], arquivado: ['#F1F5F9', '#475569', '#CBD5E1'] };
const COR_PR = { baixa: '#64748B', media: '#D97706', alta: '#EA580C', urgente: '#DC2626' };
const VINC = { informe: 'Outro informe', pessoa_sicad: 'Pessoa do SICAD', registro_int: 'Registro do banco central', dossie: 'Dossiê', outro: 'Outra referência' };
const ACAO = { registro: 'Informe registrado', anexo_envio: 'Foto enviada pelo autor', recebido: 'Recebido pela Inteligência', status: 'Status alterado', prioridade: 'Prioridade alterada', classificacao: 'Classificação alterada', responsavel: 'Responsável definido', observacao: 'Observação interna', individuo_incluido: 'Indivíduo incluído', individuo_vinculado: 'Indivíduo vinculado ao SICAD', individuo_desvinculado: 'Vínculo com SICAD retirado', vinculo: 'Informação vinculada', vinculo_retirado: 'Vínculo retirado', anexo_analise: 'Documento de análise anexado', anexo_relatorio: 'Anexo do relatório', anexo_retirado: 'Anexo retirado', relatorio_criado: 'Relatório criado', relatorio_editado: 'Relatório editado', relatorio_finalizado: 'Relatório finalizado', relatorio_exportado: 'Relatório exportado em PDF', descarte: 'Descarte (retenção)' };
const CAMPOS_REL = { assunto: 'Assunto', origem_informacao: 'Origem', descricao_fatos: 'Descrição dos fatos', informacoes_levantadas: 'Informações levantadas', individuos: 'Indivíduos', localizacao: 'Localização', coordenadas: 'Coordenadas', pessoas_sicad: 'Pessoas SICAD', fotos_informe: 'Fotografias', analise: 'Análise', observacoes: 'Observações', conclusao: 'Conclusão' };
const CENTRO = [-15.6745, -48.2000];
const TIPOS_DOC = ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'];
const MAX_DOC_MB = 15;

const G = {
  dir: null, informes: [], individuos: [], agentes: [], carregado: false, carregando: null,
  sub: 'lista', atual: null, det: null, relId: null, rel: null, relNovo: null,
  filtros: { q: '', protocolo: '', de: '', ate: '', local: '', individuo: '', status: '', prioridade: '' },
  mapaF: { de: '', ate: '', status: '', prioridade: '', calor: false }, root: null
};
let _mapa = null, _mapaDet = null, _mapaRel = null, _ftimer = null, _urls = new Map(), _tela = 0;
// Monta mapa só se a tela ainda for a mesma (evita mapa em elemento substituído por um redesenho)
const depois = fn => { const t = _tela; setTimeout(() => { if (t === _tela) fn(); }, 40); };

const $ = id => document.getElementById(id);
const e = s => esc(s == null ? '' : String(s));
const ic = (n, s) => ICON(n, { size: s || 16 });
const val = id => (($(id) || {}).value || '').trim();
const norm = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
const dt = d => d ? new Date(d).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) : '—';
const dBR = d => d ? new Date(String(d).length === 10 ? d + 'T12:00:00' : d).toLocaleDateString('pt-BR') : '—';
const hojeLocal = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const tam = b => b < 1048576 ? Math.max(1, Math.round(b / 1024)) + ' KB' : (b / 1048576).toFixed(2) + ' MB';
const pode = k => !!(G.dir && G.dir[k]);
const badgeSt = s => { const c = COR_ST[s] || COR_ST.arquivado; return `<span class="int-tag" style="background:${c[0]};color:${c[1]};border-color:${c[2]}">${e(STATUS[s] || s)}</span>`; };
const badgePr = p => p ? `<span class="ig-pr" style="--c:${COR_PR[p]}"><i></i>${e(PRIOR[p])}</span>` : '<span style="color:var(--neutral-400);font-size:12px">Não definida</span>';
const local = i => [i.endereco, i.quadra && 'Qd ' + i.quadra, i.conjunto && 'Cj ' + i.conjunto, i.lote && 'Lt ' + i.lote, i.rua].filter(Boolean).join(' · ');
const nomeInd = p => [p.nome, p.apelido && `"${p.apelido}"`].filter(Boolean).join(' ') || p.outras_ident || 'Sem identificação';
const indsDe = id => G.individuos.filter(p => p.informe_id === id);
const nAnexos = i => (Array.isArray(i.inf_anexos) && i.inf_anexos[0] ? i.inf_anexos[0].count : 0) || 0;

// ── API ─────────────────────────────────────────────────────────────────
async function req(method, path, body) {
  const { data: { session } } = await supabase.auth.getSession();
  const r = await fetch(`${SB}/rest/v1/${path}`, {
    method, headers: { apikey: SB_ANON, Authorization: `Bearer ${session?.access_token || SB_ANON}`, 'Content-Type': 'application/json', Prefer: 'return=representation' },
    body: body ? JSON.stringify(body) : undefined
  });
  const t = await r.text();
  if (!r.ok) { let m = t; try { const j = JSON.parse(t); m = j.message || j.hint || t; } catch (_) {} throw new Error(traduz(m)); }
  try { return JSON.parse(t); } catch (_) { return null; }
}
const rpc = (fn, args) => req('POST', 'rpc/' + fn, args || {});
function traduz(m) {
  if (/Could not find the (table|function)|PGRST20[25]|schema cache/i.test(m)) return 'Módulo Informes ainda não ativado no banco (migration v24).';
  if (/row-level security|permission denied/i.test(m)) return 'Sem permissão para esta operação.';
  return m;
}
const aud = (acao, id, det) => { try { logAudit('int_informe_' + acao, 'inf_informes', id, det); } catch (_) {} };
async function acesso(informe, relatorio, acao, det) { return rpc('inf_registrar_acesso', { p_informe: informe || null, p_relatorio: relatorio || null, p_acao: acao, p_det: det || null }); }

async function urlAssinada(path) {
  const c = _urls.get(path); if (c && c.exp > Date.now()) return c.url;
  const { data, error } = await supabase.storage.from(BUCKET).createSignedUrl(path, 300);
  if (error || !data) throw new Error(error ? error.message : 'Arquivo indisponível');
  _urls.set(path, { url: data.signedUrl, exp: Date.now() + 240000 });
  return data.signedUrl;
}
async function sha256(file) {
  try { const h = await crypto.subtle.digest('SHA-256', await file.arrayBuffer()); return [...new Uint8Array(h)].map(b => b.toString(16).padStart(2, '0')).join(''); } catch (_) { return null; }
}
async function enviarArquivo(origem, informeId, relatorioId, file, legenda) {
  if (!TIPOS_DOC.includes(file.type)) throw new Error(`${file.name}: use JPG, PNG, WEBP ou PDF.`);
  if (file.size > MAX_DOC_MB * 1048576) throw new Error(`${file.name}: acima de ${MAX_DOC_MB} MB.`);
  const ext = ({ 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'application/pdf': 'pdf' })[file.type];
  const path = `${origem}/${informeId}/${crypto.randomUUID()}.${ext}`;
  const up = await supabase.storage.from(BUCKET).upload(path, file, { contentType: file.type, upsert: false });
  if (up.error) throw new Error(`${file.name}: ${traduz(up.error.message)}`);
  return rpc('inf_anexar', { p_informe: informeId, p_relatorio: relatorioId || null, p_origem: origem, p_path: path, p_nome: file.name, p_mime: file.type, p_tamanho: file.size, p_sha: await sha256(file), p_legenda: legenda || null });
}

// ── Camada de integração com o cadastro de pessoas ──────────────────────
// Fonte ativa: cadastro do próprio SICAD (sicad_pessoas). Para uma API oficial
// externa, registre em window.INF_FONTE_EXTERNA = { nome, buscar(q) →
// Promise<[{id, nome, descricao}]>, abrir(id) } — a tela passa a listá-la.
const FONTES = {
  sicad: {
    nome: 'Cadastro SICAD',
    async buscar(q) {
      q = String(q || '').trim(); if (q.length < 3) return [];
      const t = encodeURIComponent(q.replace(/[*,()]/g, ' ').trim());
      const l = await req('GET', `sicad_pessoas_lista?select=id,nome,apelido,mae,bairro,quadra&or=(nome.ilike.*${t}*,apelido.ilike.*${t}*,mae.ilike.*${t}*)&order=nome&limit=12`);
      return (l || []).map(p => ({ id: String(p.id), nome: p.nome || '(sem nome)', descricao: [p.apelido && `Vulgo ${p.apelido}`, p.mae && `Mãe: ${p.mae}`, [p.bairro, p.quadra && 'Qd ' + p.quadra].filter(Boolean).join(' ')].filter(Boolean).join(' · '), fonte: 'sicad' }));
    },
    abrir(id) { if (typeof viewPerson === 'function') { go('consultar'); setTimeout(() => viewPerson(id), 250); } }
  }
};
function fontes() { const f = { ...FONTES }; if (window.INF_FONTE_EXTERNA && typeof window.INF_FONTE_EXTERNA.buscar === 'function') f.externa = window.INF_FONTE_EXTERNA; return f; }
// Possíveis duplicidades: mesmo nome/apelido no SICAD e em outros informes
async function correspondencias(ind, informeId) {
  const termos = [ind.nome, ind.apelido].map(x => String(x || '').trim()).filter(x => x.length >= 3);
  const sicad = []; const vistos = new Set();
  for (const t of termos) {
    try { (await FONTES.sicad.buscar(t)).forEach(p => { if (!vistos.has(p.id)) { vistos.add(p.id); sicad.push(p); } }); } catch (_) {}
  }
  const n1 = norm(ind.nome), a1 = norm(ind.apelido);
  const outros = G.individuos.filter(p => p.informe_id !== informeId && ((n1.length >= 3 && norm(p.nome) === n1) || (a1.length >= 3 && norm(p.apelido) === a1) || (ind.sicad_pessoa_id && p.sicad_pessoa_id === ind.sicad_pessoa_id)));
  return { sicad: sicad.slice(0, 8), outros };
}

// ── CSS ─────────────────────────────────────────────────────────────────
function css() {
  if ($('igCss')) return;
  const s = document.createElement('style'); s.id = 'igCss';
  s.textContent = `
  .ig-filtros{display:grid;grid-template-columns:2fr 1fr 1fr 1fr;gap:8px;margin-bottom:8px}
  .ig-filtros2{display:grid;grid-template-columns:1fr 1fr 1fr 1fr auto;gap:8px;margin-bottom:14px}
  .ig-filtros input,.ig-filtros select,.ig-filtros2 input,.ig-filtros2 select,.ig-in{height:38px;border:1px solid var(--neutral-300);border-radius:8px;padding:0 10px;font:14px var(--font-sans);background:#fff;color:var(--neutral-900);outline:none;width:100%;min-width:0}
  .ig-filtros input:focus,.ig-filtros select:focus,.ig-filtros2 input:focus,.ig-filtros2 select:focus,.ig-in:focus{border-color:var(--brand-navy);box-shadow:0 0 0 3px rgba(30,58,138,.12)}
  .ig-lbl{display:block;font-size:10.5px;font-weight:700;letter-spacing:.06em;text-transform:uppercase;color:var(--neutral-500);margin-bottom:4px}
  @media(max-width:900px){.ig-filtros,.ig-filtros2{grid-template-columns:1fr 1fr}}
  .ig-kpi-on{border-color:var(--brand-navy)!important;box-shadow:0 0 0 2px rgba(30,58,138,.15)}
  .ig-tab tbody tr{cursor:pointer}.ig-tab tbody tr:hover{background:var(--neutral-50)}
  .ig-tab td{vertical-align:top}
  .ig-prot{font-family:var(--font-mono);font-weight:700;color:var(--brand-navy);white-space:nowrap;font-size:12.5px}
  .ig-res{color:var(--neutral-700);max-width:320px;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;font-size:12.5px;line-height:1.45}
  .ig-pr{display:inline-flex;align-items:center;gap:6px;font-size:12px;font-weight:600;color:var(--c);white-space:nowrap}.ig-pr i{width:8px;height:8px;border-radius:50%;background:var(--c)}
  .ig-det{display:grid;grid-template-columns:minmax(0,1fr) 340px;gap:14px;align-items:start}
  @media(max-width:1100px){.ig-det{grid-template-columns:1fr}}
  .ig-h3{font-size:12px;font-weight:700;letter-spacing:.06em;text-transform:uppercase;color:var(--neutral-500);margin-bottom:10px;display:flex;align-items:center;gap:8px}
  .ig-h3 .ig-act{margin-left:auto;text-transform:none;letter-spacing:0}
  .ig-txt{white-space:pre-wrap;font-size:14px;line-height:1.6;color:var(--neutral-800);word-break:break-word}
  .ig-kv{display:grid;grid-template-columns:150px 1fr;gap:6px 12px;font-size:13px}.ig-kv dt{color:var(--neutral-500)}.ig-kv dd{color:var(--neutral-900);word-break:break-word}
  @media(max-width:560px){.ig-kv{grid-template-columns:1fr}.ig-kv dt{margin-top:6px}}
  .ig-ind{border:1px solid var(--neutral-200);border-radius:10px;padding:10px 12px;margin-bottom:8px}
  .ig-ind-top{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
  .ig-ind b{font-size:14px;color:var(--neutral-900)}
  .ig-ind small{color:var(--neutral-500);font-size:12px}
  .ig-match{margin-top:8px;padding:8px 10px;background:var(--warning-soft);border:1px solid #FDE68A;border-radius:8px;font-size:12px;color:#92400E}
  .ig-match button{margin:4px 6px 0 0}
  .ig-link{color:var(--brand-navy);font-weight:600;cursor:pointer;text-decoration:underline;text-underline-offset:2px;background:none;border:0;font:inherit;padding:0}
  .ig-fotos{display:grid;grid-template-columns:repeat(auto-fill,minmax(130px,1fr));gap:8px}
  .ig-foto{position:relative;aspect-ratio:1;border-radius:10px;overflow:hidden;background:var(--neutral-100);border:1px solid var(--neutral-200);cursor:zoom-in}
  .ig-foto img{width:100%;height:100%;object-fit:cover;display:block}
  .ig-foto .ig-sel{position:absolute;top:6px;left:6px;width:22px;height:22px;accent-color:var(--brand-navy)}
  .ig-foto span{position:absolute;left:0;right:0;bottom:0;background:rgba(15,23,42,.7);color:#fff;font-size:10px;padding:3px 6px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
  .ig-mapa{height:300px;border-radius:10px;overflow:hidden;border:1px solid var(--neutral-200);z-index:0}
  .ig-mapa-g{height:calc(100vh - 300px);min-height:420px;border-radius:14px;overflow:hidden;border:1px solid var(--neutral-200);z-index:0}
  .ig-tl{position:relative;padding-left:18px}.ig-tl:before{content:'';position:absolute;left:5px;top:4px;bottom:4px;width:2px;background:var(--neutral-200)}
  .ig-tl-i{position:relative;padding:0 0 12px}.ig-tl-i:before{content:'';position:absolute;left:-17px;top:4px;width:10px;height:10px;border-radius:50%;background:#fff;border:2px solid var(--brand-navy)}
  .ig-tl-i>b{font-size:12.5px;color:var(--neutral-900);display:block}.ig-tl-i span{font-size:11.5px;color:var(--neutral-500)}.ig-tl-i p{font-size:12.5px;color:var(--neutral-700);margin-top:2px;word-break:break-word}
  .ig-obs{border-left:3px solid var(--brand-navy);background:var(--neutral-50);padding:8px 10px;border-radius:0 8px 8px 0;margin-bottom:8px;font-size:13px}
  .ig-obs span{display:block;font-size:11px;color:var(--neutral-500);margin-top:4px}
  .ig-doc{display:flex;align-items:center;gap:10px;padding:8px 10px;border:1px solid var(--neutral-200);border-radius:8px;margin-bottom:6px;font-size:13px}
  .ig-doc .n{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
  .ig-doc small{color:var(--neutral-500)}
  .ig-rel-f .fg{margin-bottom:12px}
  .ig-rel-f textarea{min-height:110px}
  .ig-coord{display:grid;grid-template-columns:1fr 1fr 2fr 36px;gap:6px;margin-bottom:6px}
  .ig-chip{display:inline-flex;align-items:center;gap:6px;padding:4px 6px 4px 10px;border-radius:999px;background:var(--brand-navy-soft);color:var(--brand-navy);font-size:12.5px;font-weight:600;margin:0 6px 6px 0}
  .ig-chip button{border:0;background:transparent;color:inherit;cursor:pointer;display:flex}
  .ig-xs{width:36px;height:38px;border:1px solid var(--neutral-300);border-radius:8px;background:#fff;cursor:pointer;display:flex;align-items:center;justify-content:center;color:var(--neutral-500)}
  .ig-lb{position:fixed;inset:0;background:rgba(15,23,42,.9);z-index:3000;display:flex;align-items:center;justify-content:center;padding:20px;flex-direction:column;gap:10px}
  .ig-lb img{max-width:100%;max-height:85vh;border-radius:8px}
  .ig-lb div{color:#fff;font-size:13px}
  .ig-badge{display:inline-flex;min-width:18px;height:18px;padding:0 5px;border-radius:9px;background:#DC2626;color:#fff;font-size:10.5px;font-weight:700;align-items:center;justify-content:center;margin-left:auto}
  .ig-ro{background:var(--neutral-50);border:1px dashed var(--neutral-300);border-radius:10px;padding:10px 12px;font-size:12.5px;color:var(--neutral-600)}
  .ig-pop b{font-family:var(--font-mono);color:#1E3A8A}.ig-pop p{margin:4px 0;font-size:12px;color:#334155;max-width:240px}.ig-pop img{width:100%;max-height:120px;object-fit:cover;border-radius:6px;margin-top:4px}`;
  document.head.appendChild(s);
}

// ── Carga ───────────────────────────────────────────────────────────────
async function carregar(forcar) {
  if (G.carregando) return G.carregando;
  if (G.carregado && !forcar) return;
  G.carregando = (async () => {
    G.dir = await rpc('inf_meus_direitos');
    if (!G.dir || !G.dir.ver) { G.carregado = true; return; }
    const [inf, ind, ag] = await Promise.all([
      req('GET', 'inf_informes?select=id,protocolo,registrado_em,fato_data,fato_hora,descricao,endereco,quadra,conjunto,lote,rua,ponto_referencia,lat,lng,status,prioridade,categoria,responsavel_id,responsavel_nome,autor_nome,descartado_em,inf_anexos(count)&inf_anexos.removido_em=is.null&order=registrado_em.desc&limit=3000'),
      req('GET', 'inf_individuos?select=id,informe_id,nome,apelido,outras_ident,sicad_pessoa_id,incluido_por&limit=20000'),
      rpc('inf_agentes').catch(() => [])
    ]);
    G.informes = inf || []; G.individuos = ind || []; G.agentes = ag || []; G.carregado = true;
    acesso(null, null, 'listar', { total: G.informes.length }).catch(() => {});
    badgeNav();
  })();
  try { await G.carregando; } finally { G.carregando = null; }
}
function badgeNav() {
  const n = G.informes.filter(i => i.status === 'novo').length;
  document.querySelectorAll('#intNav button').forEach(b => {
    if (/Gestão de informes/.test(b.textContent)) { b.querySelector('.ig-badge')?.remove(); if (n) b.insertAdjacentHTML('beforeend', `<span class="ig-badge" title="Informes novos">${n}</span>`); }
  });
}
async function recarregarInforme(id) {
  const l = await req('GET', `inf_informes?select=*,inf_anexos(count)&inf_anexos.removido_em=is.null&id=eq.${id}`);
  const x = l && l[0]; if (!x) return null;
  const k = G.informes.findIndex(i => i.id === id); if (k >= 0) G.informes[k] = { ...G.informes[k], ...x }; else G.informes.unshift(x);
  return x;
}

// ── Entrada ─────────────────────────────────────────────────────────────
async function abrir(view, root) {
  G.root = root; css();
  if (view === 'mapa') G.sub = 'mapa'; else if (G.sub === 'mapa') G.sub = 'lista';
  root.innerHTML = '<div class="int-vazio">Carregando informes...</div>';
  try { await carregar(); } catch (err) { root.innerHTML = `<div class="int-card"><b>Não foi possível abrir a Gestão de Informes.</b><div style="margin-top:6px;color:var(--neutral-600)">${e(err.message)}</div></div>`; return; }
  if (!pode('ver')) { root.innerHTML = '<div class="int-card"><b>Acesso não habilitado.</b><div style="margin-top:6px;color:var(--neutral-600)">A Gestão de Informes exige a permissão <b>Informes: acessar Gestão</b>, concedida pelo administrador em Inteligência › Acessos.</div></div>'; return; }
  pintar();
}
function pintar() {
  const root = G.root; if (!root || !document.body.contains(root)) return;
  _tela++;
  [_mapa, _mapaDet, _mapaRel].forEach(m => { if (m) try { m.remove(); } catch (_) {} });
  _mapa = _mapaDet = _mapaRel = null;
  if (G.sub === 'detalhe' && G.atual) return viewDetalhe(root);
  if (G.sub === 'relatorio') return viewRelatorio(root);
  if (G.sub === 'mapa') return viewMapa(root);
  return viewLista(root);
}
function ir(sub, id) { G.sub = sub; if (id !== undefined) G.atual = id; pintar(); document.querySelector('#shell .content')?.scrollTo?.(0, 0); window.scrollTo && window.scrollTo(0, 0); }

// ── LISTA ───────────────────────────────────────────────────────────────
function filtrados() {
  const f = G.filtros; const q = norm(f.q), loc = norm(f.local), pi = norm(f.individuo), pr = norm(f.protocolo);
  return G.informes.filter(i => {
    if (f.status && i.status !== f.status) return false;
    if (f.status !== 'arquivado' && !f.status && i.status === 'arquivado' && !q && !pr) { /* arquivados aparecem só quando filtrados ou buscados */ return false; }
    if (f.prioridade === 'prioritarios' ? !['alta', 'urgente'].includes(i.prioridade) : (f.prioridade && i.prioridade !== f.prioridade)) return false;
    const d = (i.registrado_em || '').slice(0, 10);
    if (f.de && d < f.de) return false;
    if (f.ate && d > f.ate) return false;
    if (pr && !norm(i.protocolo).includes(pr)) return false;
    if (loc && !norm([local(i), i.ponto_referencia].join(' ')).includes(loc)) return false;
    const inds = indsDe(i.id);
    if (pi && !inds.some(p => norm([p.nome, p.apelido, p.outras_ident].join(' ')).includes(pi))) return false;
    if (q) {
      const alvo = norm([i.protocolo, i.descricao, local(i), i.ponto_referencia, i.categoria, i.responsavel_nome, i.autor_nome, ...inds.map(p => [p.nome, p.apelido, p.outras_ident].join(' '))].join(' '));
      if (!q.split(/\s+/).every(t => alvo.includes(t))) return false;
    }
    return true;
  });
}
function kpis() {
  const c = s => G.informes.filter(i => i.status === s).length;
  const prio = G.informes.filter(i => ['alta', 'urgente'].includes(i.prioridade) && !['concluido', 'arquivado'].includes(i.status)).length;
  const f = G.filtros;
  const k = (rot, n, on, js, alerta) => `<div class="int-kpi${alerta && n ? ' alerta' : ''}${on ? ' ig-kpi-on' : ''}" onclick="${js}"><b>${n}</b><span>${rot}</span></div>`;
  return `<div class="int-kpis">
    ${k('Total recebidos', G.informes.length, !f.status && !f.prioridade, "INFG.kpi('','')")}
    ${k('Novos', c('novo'), f.status === 'novo', "INFG.kpi('novo','')", true)}
    ${k('Pendentes de análise', c('pendente'), f.status === 'pendente', "INFG.kpi('pendente','')")}
    ${k('Em análise', c('em_analise'), f.status === 'em_analise', "INFG.kpi('em_analise','')")}
    ${k('Concluídos', c('concluido'), f.status === 'concluido', "INFG.kpi('concluido','')")}
    ${k('Prioritários em aberto', prio, f.prioridade === 'prioritarios', "INFG.kpi('','prioritarios')", true)}</div>`;
}
function linhas(l) {
  if (!l.length) return '<tr><td colspan="8" class="int-vazio">Nenhum informe para os filtros escolhidos.</td></tr>';
  return l.slice(0, 500).map(i => `<tr onclick="INFG.abrirInforme('${i.id}')">
    <td><span class="ig-prot">${e(i.protocolo)}</span></td>
    <td style="white-space:nowrap;font-size:12.5px">${dt(i.registrado_em)}</td>
    <td style="font-size:12.5px;max-width:200px">${e(local(i) || (i.lat != null ? 'Ponto no mapa' : '—'))}</td>
    <td><div class="ig-res">${e(i.descricao)}</div></td>
    <td style="text-align:center">${nAnexos(i) ? `<span style="display:inline-flex;align-items:center;gap:4px;font-size:12.5px">${ic('anexo', 13)}${nAnexos(i)}</span>` : '<span style="color:var(--neutral-400)">—</span>'}</td>
    <td>${badgeSt(i.status)}</td><td>${badgePr(i.prioridade)}</td>
    <td style="font-size:12.5px">${e(i.responsavel_nome || '—')}</td></tr>`).join('');
}
function viewLista(root) {
  const f = G.filtros; const l = filtrados();
  root.innerHTML = `<div class="int-head"><div><div class="int-h1">Gestão de informes</div><div class="int-sub">Informes enviados pelos usuários do SICAD · acesso restrito e registrado</div></div>
    <div class="int-acoes"><button class="btn btn-outline btn-sm" onclick="INT.ir('informesMapa')">${ic('mapa', 14)} Mapa de informes</button><button class="btn btn-outline btn-sm" onclick="INFG.atualizar()">${ic('clock', 14)} Atualizar</button></div></div>
    ${kpis()}
    <div class="int-card" style="padding:12px">
      <div class="ig-filtros">
        <div><label class="ig-lbl">Pesquisa geral</label><input id="igQ" placeholder="Texto, nome, apelido, local, categoria..." value="${e(f.q)}" oninput="INFG.filtro('q',this.value)"></div>
        <div><label class="ig-lbl">Protocolo</label><input placeholder="INF-2026-..." value="${e(f.protocolo)}" oninput="INFG.filtro('protocolo',this.value)"></div>
        <div><label class="ig-lbl">Status</label><select onchange="INFG.filtro('status',this.value,1)"><option value="">Todos (exceto arquivados)</option>${Object.entries(STATUS).map(([k, v]) => `<option value="${k}"${f.status === k ? ' selected' : ''}>${v}</option>`).join('')}</select></div>
        <div><label class="ig-lbl">Prioridade</label><select onchange="INFG.filtro('prioridade',this.value,1)"><option value="">Todas</option><option value="prioritarios"${f.prioridade === 'prioritarios' ? ' selected' : ''}>Alta + Urgente</option>${Object.entries(PRIOR).map(([k, v]) => `<option value="${k}"${f.prioridade === k ? ' selected' : ''}>${v}</option>`).join('')}</select></div>
      </div>
      <div class="ig-filtros2">
        <div><label class="ig-lbl">Recebido de</label><input type="date" value="${e(f.de)}" onchange="INFG.filtro('de',this.value,1)"></div>
        <div><label class="ig-lbl">Até</label><input type="date" value="${e(f.ate)}" onchange="INFG.filtro('ate',this.value,1)"></div>
        <div><label class="ig-lbl">Localização</label><input placeholder="Endereço, quadra, rua..." value="${e(f.local)}" oninput="INFG.filtro('local',this.value)"></div>
        <div><label class="ig-lbl">Indivíduo mencionado</label><input placeholder="Nome ou apelido" value="${e(f.individuo)}" oninput="INFG.filtro('individuo',this.value)"></div>
        <div style="display:flex;align-items:flex-end"><button class="btn btn-ghost btn-sm" onclick="INFG.limparFiltros()">Limpar</button></div>
      </div>
      <div style="font-size:12px;color:var(--neutral-500);margin-bottom:8px" id="igCont">${l.length} informe(s)${l.length > 500 ? ' · exibindo os 500 mais recentes' : ''}</div>
      <div style="overflow-x:auto"><table class="int-tab ig-tab"><thead><tr><th>Protocolo</th><th>Recebido</th><th>Localização</th><th>Resumo</th><th>Anexos</th><th>Status</th><th>Prioridade</th><th>Responsável</th></tr></thead><tbody id="igLinhas">${linhas(l)}</tbody></table></div>
    </div>`;
}
function filtro(k, v, ja) {
  G.filtros[k] = v; clearTimeout(_ftimer);
  const f = () => { if (G.sub !== 'lista') return; const l = filtrados(); const tb = $('igLinhas'); if (!tb) return pintar(); tb.innerHTML = linhas(l); const c = $('igCont'); if (c) c.textContent = `${l.length} informe(s)${l.length > 500 ? ' · exibindo os 500 mais recentes' : ''}`; };
  if (ja) { pintar(); } else _ftimer = setTimeout(f, 180);
}

// ── DETALHE ─────────────────────────────────────────────────────────────
async function abrirInforme(id) {
  G.atual = id; G.sub = 'detalhe'; G.det = null;
  if (G.root) G.root.innerHTML = '<div class="int-vazio">Abrindo informe...</div>';
  try {
    await acesso(id, null, 'visualizar');     // registra o acesso (e NOVO → PENDENTE para quem analisa)
    aud('consultar', id);
    const [inf, ind, anx, obs, rel, mov, rlt] = await Promise.all([
      recarregarInforme(id),
      req('GET', `inf_individuos?select=*&informe_id=eq.${id}&order=criado_em`),
      req('GET', `inf_anexos?select=*&informe_id=eq.${id}&order=enviado_em`),
      req('GET', `inf_observacoes?select=*&informe_id=eq.${id}&order=criado_em.desc`),
      req('GET', `inf_relacionados?select=*&informe_id=eq.${id}&removido_em=is.null&order=criado_em`),
      req('GET', `inf_movimentacoes?select=*&informe_id=eq.${id}&order=em.desc&limit=300`),
      req('GET', `inf_relatorios?select=id,numero,status,assunto,elaborado_por_nome,criado_em,atualizado_em,finalizado_em&informe_id=eq.${id}&order=criado_em.desc`)
    ]);
    if (!inf) throw new Error('Informe não encontrado.');
    G.individuos = G.individuos.filter(p => p.informe_id !== id).concat(ind || []);
    G.det = { inf, ind: ind || [], anx: anx || [], obs: obs || [], rel: rel || [], mov: mov || [], rlt: rlt || [], match: {} };
    pintar();
    corresponder();
    badgeNav();
  } catch (err) { toast(err.message, 'error'); G.sub = 'lista'; pintar(); }
}
async function corresponder() {
  const d = G.det; if (!d) return;
  for (const p of d.ind) {
    const m = await correspondencias(p, d.inf.id);
    if (p.sicad_pessoa_id) m.sicad = []; // já vinculado: mostra só outros informes que citam a mesma pessoa
    d.match[p.id] = m;
    const el = $('igM_' + p.id); if (el) el.outerHTML = htmlMatch(p);
  }
}
function htmlMatch(p) {
  const m = G.det && G.det.match[p.id];
  if (!m) return `<div id="igM_${p.id}" style="font-size:11.5px;color:var(--neutral-400);margin-top:6px">Verificando correspondências no SICAD...</div>`;
  if (!m.sicad.length && !m.outros.length) return `<div id="igM_${p.id}" style="font-size:11.5px;color:var(--neutral-500);margin-top:6px">Nenhuma correspondência encontrada${p.sicad_pessoa_id ? ' em outros informes' : ' no SICAD nem em outros informes'}.</div>`;
  const prots = [...new Set(m.outros.map(o => (G.informes.find(i => i.id === o.informe_id) || {}).protocolo).filter(Boolean))];
  return `<div class="ig-match" id="igM_${p.id}">${ic('alerta', 13)} <b>Possível duplicidade / correspondência</b>
    ${m.sicad.length ? `<div style="margin-top:4px">No SICAD:</div>${m.sicad.map(s => `<div style="margin-top:2px">${e(s.nome)} <small style="color:#92400E">${e(s.descricao)}</small> ${pode('analisar') ? `<button class="btn btn-outline btn-sm" onclick="INFG.vincularInd('${p.id}','${e(s.id)}')">Vincular</button>` : ''}</div>`).join('')}` : ''}
    ${prots.length ? `<div style="margin-top:4px">Citado também nos informes: ${prots.map(x => `<button class="ig-link" onclick="INFG.abrirInforme('${(G.informes.find(i => i.protocolo === x) || {}).id}')">${e(x)}</button>`).join(', ')}</div>` : ''}</div>`;
}
function viewDetalhe(root) {
  const d = G.det; if (!d) { root.innerHTML = '<div class="int-vazio">Carregando...</div>'; return; }
  const i = d.inf; const fotos = d.anx.filter(a => a.origem === 'envio' && !a.removido_em);
  const docs = d.anx.filter(a => a.origem === 'analise' && !a.removido_em);
  const an = pode('analisar');
  root.innerHTML = `<div class="int-head"><div><div style="margin-bottom:6px"><button class="btn btn-ghost btn-sm" onclick="INFG.ir('lista')">‹ Voltar à lista</button></div>
      <div class="int-h1" style="display:flex;align-items:center;gap:10px;flex-wrap:wrap"><span class="ig-prot" style="font-size:20px">${e(i.protocolo)}</span>${badgeSt(i.status)}${badgePr(i.prioridade)}</div>
      <div class="int-sub">Recebido em ${dt(i.registrado_em)} · enviado por ${e(i.autor_nome)}${i.autor_role ? ' (' + e(String(i.autor_role).toUpperCase()) + ')' : ''}${i.descartado_em ? ' · <b style="color:var(--danger)">conteúdo descartado conforme retenção</b>' : ''}</div></div>
    <div class="int-acoes">${pode('relatorio') && !i.descartado_em ? `<button class="btn btn-primary btn-sm" onclick="INFG.novoRelatorio()">${ic('pdf', 14)} GERAR RELATÓRIO DE INTELIGÊNCIA</button>` : ''}</div></div>
  <div class="ig-det"><div>
    <div class="int-card"><div class="ig-h3">${ic('pesquisa', 14)} Descrição original</div><div class="ig-txt">${e(i.descricao)}</div>
      <dl class="ig-kv" style="margin-top:14px;padding-top:12px;border-top:1px solid var(--neutral-100)">
        <dt>Data / hora do fato</dt><dd>${i.fato_data ? dBR(i.fato_data) : 'Não informada'}${i.fato_hora ? ' às ' + e(String(i.fato_hora).slice(0, 5)) : ''}</dd>
        <dt>Classificação</dt><dd>${e(i.categoria || 'Não classificado')}</dd>
        <dt>Responsável</dt><dd>${e(i.responsavel_nome || 'Não definido')}</dd></dl></div>

    <div class="int-card"><div class="ig-h3">${ic('usuarios', 14)} Indivíduos mencionados (${d.ind.length})${an ? `<span class="ig-act"><button class="btn btn-ghost btn-sm" onclick="INFG.formInd()">${ic('novo', 13)} Incluir</button></span>` : ''}</div>
      ${d.ind.length ? d.ind.map(p => `<div class="ig-ind"><div class="ig-ind-top"><b>${e(p.nome || '(nome não informado)')}</b>${p.apelido ? `<small>vulgo <b style="font-size:12px">${e(p.apelido)}</b></small>` : ''}${p.incluido_por === 'agente' ? '<span class="int-tag">incluído pelo agente</span>' : ''}
        <span style="margin-left:auto;display:flex;gap:6px;flex-wrap:wrap">${p.sicad_pessoa_id ? `<span class="int-tag doc">${ic('check', 11)} SICAD</span><button class="btn btn-outline btn-sm" onclick="INFG.abrirSicad('${e(p.sicad_pessoa_id)}')">Abrir ficha</button>${an ? `<button class="btn btn-ghost btn-sm" onclick="INFG.vincularInd('${p.id}',null)">Desvincular</button>` : ''}` : (an ? `<button class="btn btn-outline btn-sm" onclick="INFG.buscarPessoa('ind','${p.id}')">${ic('consultar', 13)} Pesquisar no SICAD</button>` : '')}</span></div>
        ${p.outras_ident ? `<div style="font-size:12.5px;color:var(--neutral-600);margin-top:4px">${e(p.outras_ident)}</div>` : ''}
        ${p.sicad_pessoa_id ? `<div style="font-size:11.5px;color:var(--neutral-500);margin-top:4px">Vinculado por ${e(p.vinculado_por_nome || '—')} em ${dt(p.vinculado_em)}</div>` : ''}
        ${htmlMatch(p)}</div>`).join('') : '<div class="int-vazio" style="padding:10px">Nenhum indivíduo informado.</div>'}</div>

    <div class="int-card"><div class="ig-h3">${ic('pin', 14)} Localização</div>
      <dl class="ig-kv"><dt>Endereço</dt><dd>${e(i.endereco || '—')}</dd><dt>Quadra / Conjunto / Lote</dt><dd>${e([i.quadra, i.conjunto, i.lote].map(x => x || '—').join(' / '))}</dd><dt>Rua</dt><dd>${e(i.rua || '—')}</dd><dt>Ponto de referência</dt><dd>${e(i.ponto_referencia || '—')}</dd><dt>Coordenadas</dt><dd>${i.lat != null ? `${i.lat}, ${i.lng} · <a href="https://www.google.com/maps?q=${i.lat},${i.lng}" target="_blank" rel="noopener" class="ig-link">Google Maps</a>` : 'Não marcadas'}</dd></dl>
      ${i.lat != null ? '<div id="igMapaDet" class="ig-mapa" style="margin-top:12px"></div>' : ''}</div>

    <div class="int-card"><div class="ig-h3">${ic('camera', 14)} Fotografias anexadas (${fotos.length})</div>
      ${fotos.length ? `<div class="ig-fotos">${fotos.map(a => `<div class="ig-foto" onclick="INFG.verFoto('${a.id}')"><img data-path="${e(a.storage_path)}" alt="${e(a.nome_arquivo)}"><span>${e(a.nome_arquivo)}</span></div>`).join('')}</div>` : '<div class="int-vazio" style="padding:10px">Nenhuma fotografia enviada.</div>'}</div>

    <div class="int-card"><div class="ig-h3">${ic('anexo', 14)} Informações complementares</div><div class="ig-txt">${e(i.complementares || 'Nenhuma.')}</div></div>

    <div class="int-card"><div class="ig-h3">${ic('anexo', 14)} Documentos complementares da análise (${docs.length})${an ? `<span class="ig-act"><label class="btn btn-ghost btn-sm" style="cursor:pointer">${ic('importar', 13)} Anexar<input type="file" hidden multiple accept="image/jpeg,image/png,image/webp,application/pdf" onchange="INFG.anexarAnalise(this)"></label></span>` : ''}</div>
      ${docs.length ? docs.map(a => htmlDoc(a, an)).join('') : '<div class="int-vazio" style="padding:10px">Nenhum documento anexado.</div>'}</div>

    <div class="int-card"><div class="ig-h3">${ic('web', 14)} Informações relacionadas (${d.rel.length})${an ? `<span class="ig-act"><button class="btn btn-ghost btn-sm" onclick="INFG.formVinculo()">${ic('novo', 13)} Vincular</button></span>` : ''}</div>
      ${d.rel.length ? d.rel.map(r => `<div class="ig-doc"><span class="int-tag">${e(VINC[r.tipo])}</span><span class="n">${htmlRef(r)}${r.descricao ? ` <small>— ${e(r.descricao)}</small>` : ''}</span><small>${e(r.criado_por_nome)}</small>${an ? `<button class="btn btn-ghost btn-sm" onclick="INFG.desvincular('${r.id}')">Retirar</button>` : ''}</div>`).join('') : '<div class="int-vazio" style="padding:10px">Nenhum vínculo.</div>'}</div>

    <div class="int-card"><div class="ig-h3">${ic('pdf', 14)} Relatórios de inteligência (${d.rlt.length})</div>
      ${d.rlt.length ? d.rlt.map(r => `<div class="ig-doc"><span class="ig-prot">${e(r.numero)}</span><span class="n">${e(r.assunto || 'Sem assunto')}<br><small>${e(r.elaborado_por_nome)} · ${dt(r.atualizado_em || r.criado_em)}</small></span><span class="int-tag ${r.status === 'finalizado' ? 'doc' : 'hip'}">${r.status === 'finalizado' ? 'Finalizado' : 'Rascunho'}</span><button class="btn btn-outline btn-sm" onclick="INFG.abrirRelatorio('${r.id}')">Abrir</button></div>`).join('') : '<div class="int-vazio" style="padding:10px">Nenhum relatório elaborado.</div>'}</div>
  </div>
  <div>
    <div class="int-card"><div class="ig-h3">${ic('ajustar', 14)} Tratamento</div>
      ${an && !i.descartado_em ? `<div class="fg"><label>Status</label><select id="igSt" class="ig-in" onchange="document.getElementById('igMotBox').style.display=this.value==='arquivado'&&'${i.status}'!=='arquivado'?'block':'none'">${Object.entries(STATUS).map(([k, v]) => `<option value="${k}"${i.status === k ? ' selected' : ''}>${v}</option>`).join('')}</select></div>
      <div class="fg" id="igMotBox" style="display:none"><label>Motivo do arquivamento *</label><textarea id="igMot" rows="2" class="ig-in" style="height:auto;padding:8px 10px" placeholder="Mínimo 10 caracteres"></textarea></div>
      <div class="fg"><label>Prioridade</label><select id="igPr" class="ig-in"><option value="">Não definida</option>${Object.entries(PRIOR).map(([k, v]) => `<option value="${k}"${i.prioridade === k ? ' selected' : ''}>${v}</option>`).join('')}</select></div>
      <div class="fg"><label>Classificação</label><input id="igCat" class="ig-in" maxlength="120" list="igCats" value="${e(i.categoria || '')}" placeholder="Ex.: Tráfico de drogas"><datalist id="igCats">${[...new Set(['Tráfico de drogas', 'Homicídio', 'Roubo / furto', 'Porte ilegal de arma', 'Foragido', 'Facção / organização criminosa', 'Receptação', 'Violência doméstica', 'Perturbação', ...G.informes.map(x => x.categoria).filter(Boolean)])].map(c => `<option value="${e(c)}">`).join('')}</datalist></div>
      <div class="fg"><label>Agente responsável</label><select id="igResp" class="ig-in"><option value="">Não definido</option>${G.agentes.map(a => `<option value="${a.id}"${i.responsavel_id === a.id ? ' selected' : ''}>${e(a.nome)}</option>`).join('')}</select></div>
      <button class="btn btn-primary btn-full" onclick="INFG.salvarAnalise()">Salvar tratamento</button>`
      : `<div class="ig-ro">Seu acesso permite consultar. Alterações de status, prioridade e classificação exigem a permissão <b>Informes: analisar</b>.</div>`}</div>

    <div class="int-card"><div class="ig-h3">${ic('shield', 14)} Observações internas</div>
      <div style="font-size:11.5px;color:var(--neutral-500);margin-bottom:8px">Visíveis só para a Inteligência. Não podem ser editadas nem apagadas.</div>
      ${an && !i.descartado_em ? `<textarea id="igObs" rows="3" class="ig-in" style="height:auto;padding:8px 10px;margin-bottom:6px" maxlength="10000" placeholder="Registrar observação..."></textarea><button class="btn btn-outline btn-sm" onclick="INFG.addObs()">Registrar observação</button><div style="height:10px"></div>` : ''}
      ${d.obs.length ? d.obs.map(o => `<div class="ig-obs">${e(o.texto)}<span>${e(o.autor_nome)} · ${dt(o.criado_em)}</span></div>`).join('') : '<div style="font-size:12.5px;color:var(--neutral-400)">Nenhuma observação.</div>'}</div>

    <div class="int-card"><div class="ig-h3">${ic('clock', 14)} Histórico de movimentações</div>
      <div class="ig-tl">${d.mov.map(m => `<div class="ig-tl-i"><b>${e(ACAO[m.acao] || m.acao)}</b><span>${e(m.usuario_nome || '—')} · ${dt(m.em)}</span>${movTxt(m)}</div>`).join('') || '<div style="font-size:12.5px;color:var(--neutral-400)">Sem movimentações.</div>'}</div></div>
  </div></div>`;
  carregarFotos(root);
  if (i.lat != null) depois(() => {
    const el = $('igMapaDet'); if (!el || typeof L === 'undefined' || el._leaflet_id) return;
    _mapaDet = L.map(el, { center: [i.lat, i.lng], zoom: 17 });
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '© OpenStreetMap' }).addTo(_mapaDet);
    L.marker([i.lat, i.lng]).addTo(_mapaDet).bindPopup(`<b>${e(i.protocolo)}</b><br>${e(local(i) || '')}`);
    // outros informes próximos (até ~500 m)
    G.informes.filter(o => o.id !== i.id && o.lat != null && Math.hypot(o.lat - i.lat, (o.lng - i.lng) * Math.cos(i.lat * Math.PI / 180)) < 0.0045).forEach(o =>
      L.circleMarker([o.lat, o.lng], { radius: 7, color: '#fff', weight: 2, fillColor: COR_PR[o.prioridade] || '#1E3A8A', fillOpacity: .9 }).addTo(_mapaDet).bindPopup(`<b>${e(o.protocolo)}</b><br>${dt(o.registrado_em)}<br><button class="btn btn-outline btn-sm" onclick="INFG.abrirInforme('${o.id}')">Abrir</button>`));
  });
}
function movTxt(m) {
  if (m.acao === 'relatorio_editado' && m.campo) return `<p>Campos: ${e(m.campo.split(', ').map(c => CAMPOS_REL[c] || c).join(', '))}</p>`;
  if (m.acao === 'registro') return `<p>Status inicial: <b>Novo</b>${m.detalhe && m.detalhe.individuos ? ` · ${m.detalhe.individuos} indivíduo(s) citado(s)` : ''}</p>`;
  if (m.acao === 'individuo_vinculado' || m.acao === 'individuo_desvinculado') return `<p>${e((m.detalhe && m.detalhe.individuo) || '')}${m.detalhe && m.detalhe.pessoa_sicad ? ` → <b>${e(m.detalhe.pessoa_sicad)}</b>` : ''}</p>`;
  if ((m.acao === 'vinculo' || m.acao === 'vinculo_retirado') && m.campo === 'informe') { const o = G.informes.find(x => x.id === (m.depois || m.antes)); return `<p>${e(VINC.informe)}: <b>${e(o ? o.protocolo : (m.depois || m.antes))}</b></p>`; }
  if (m.acao === 'vinculo' || m.acao === 'vinculo_retirado') return `<p>${e(VINC[m.campo] || m.campo || '')}</p>`;
  if (m.acao === 'observacao') return `<p>${e(String(m.depois || '').slice(0, 160))}${String(m.depois || '').length > 160 ? '…' : ''}</p>`;
  const tr = v => STATUS[v] || PRIOR[v] || v;
  if (m.antes != null || m.depois != null) {
    if (['status', 'prioridade', 'classificacao', 'responsavel', 'recebido'].includes(m.acao) || m.campo === 'status') return `<p>${e(tr(m.antes) || '—')} → <b>${e(tr(m.depois) || '—')}</b>${m.detalhe && m.detalhe.motivo ? `<br><small>Motivo: ${e(m.detalhe.motivo)}</small>` : ''}</p>`;
    return `<p>${e(m.depois || m.antes || '')}</p>`;
  }
  if (m.detalhe && m.detalhe.motivo) return `<p>Motivo: ${e(m.detalhe.motivo)}</p>`;
  return '';
}
function htmlRef(r) {
  if (r.tipo === 'informe') { const o = G.informes.find(x => x.id === r.ref_id); return o ? `<button class="ig-link" onclick="INFG.abrirInforme('${o.id}')">${e(o.protocolo)}</button>` : e(r.ref_id); }
  if (r.tipo === 'pessoa_sicad') return `<button class="ig-link" onclick="INFG.abrirSicad('${e(r.ref_id)}')">Pessoa ${e(r.ref_id)}</button>`;
  if (r.tipo === 'registro_int' || r.tipo === 'dossie') { const x = window.INT && INT._estado && (r.tipo === 'dossie' ? INT._estado.dossies : INT._estado.ents).find(z => z.id === r.ref_id); return e(x ? (x.codigo ? x.codigo + ' — ' : '') + (x.titulo || x.nome || '') : r.ref_id); }
  return '';
}
function htmlDoc(a, podeRetirar) {
  return `<div class="ig-doc">${ic(a.mime === 'application/pdf' ? 'pdf' : 'galeria', 16)}<span class="n">${e(a.nome_arquivo)}${a.legenda ? ` <small>— ${e(a.legenda)}</small>` : ''}<br><small>${e(a.enviado_por_nome)} · ${dt(a.enviado_em)} · ${tam(a.tamanho)}${a.sha256 ? ' · SHA-256 ' + e(a.sha256.slice(0, 12)) + '…' : ''}</small></span>
    <button class="btn btn-outline btn-sm" onclick="INFG.baixar('${a.id}')">Abrir</button>${podeRetirar ? `<button class="btn btn-ghost btn-sm" onclick="INFG.retirarAnexo('${a.id}')">Retirar</button>` : ''}</div>`;
}
async function carregarFotos(root) {
  for (const img of root.querySelectorAll('img[data-path]')) {
    try { img.src = await urlAssinada(img.dataset.path); } catch (_) { img.alt = 'Indisponível'; }
  }
}
function anexoPorId(id) { const d = G.det; return (d && d.anx.find(a => a.id === id)) || (G.rel && G.rel._anx && G.rel._anx.find(a => a.id === id)); }
async function verFoto(id) {
  const a = anexoPorId(id); if (!a) return;
  try {
    const url = await urlAssinada(a.storage_path);
    acesso(a.informe_id, a.relatorio_id, 'abrir_anexo', { anexo: a.id, nome: a.nome_arquivo }).catch(() => {});
    const lb = document.createElement('div'); lb.className = 'ig-lb'; lb.onclick = () => lb.remove();
    lb.innerHTML = `<img src="${url}" alt=""><div>${e(a.nome_arquivo)} · enviada por ${e(a.enviado_por_nome)} em ${dt(a.enviado_em)} — toque para fechar</div>`;
    document.body.appendChild(lb);
  } catch (err) { toast(err.message, 'error'); }
}
async function baixar(id) {
  const a = anexoPorId(id); if (!a) return;
  try {
    if (a.mime.startsWith('image/')) return verFoto(id);
    const url = await urlAssinada(a.storage_path);
    await acesso(a.informe_id, a.relatorio_id, 'abrir_anexo', { anexo: a.id, nome: a.nome_arquivo });
    window.open(url, '_blank', 'noopener');
  } catch (err) { toast(err.message, 'error'); }
}

// ── Ações de análise ────────────────────────────────────────────────────
async function salvarAnalise() {
  const i = G.det.inf; const st = val('igSt');
  const p = { status: st, prioridade: val('igPr') || null, categoria: val('igCat') || null, responsavel_id: val('igResp') || null };
  if (st === 'arquivado' && i.status !== 'arquivado') { p.motivo = val('igMot'); if (p.motivo.length < 10) return toast('Descreva o motivo do arquivamento (mínimo 10 caracteres).', 'error'); }
  showOv('SALVANDO...');
  try { await rpc('inf_atualizar_analise', { p_id: i.id, p }); aud('analise', i.id, { status: st, prioridade: p.prioridade }); toast('Tratamento salvo e registrado no histórico.', 'success'); await abrirInforme(i.id); }
  catch (err) { toast(err.message, 'error'); } finally { hideOv(); }
}
async function addObs() {
  const t = val('igObs'); if (t.length < 3) return toast('Escreva a observação.', 'error');
  showOv('REGISTRANDO...');
  try { await rpc('inf_add_observacao', { p_id: G.det.inf.id, p_texto: t }); toast('Observação registrada.', 'success'); await abrirInforme(G.det.inf.id); }
  catch (err) { toast(err.message, 'error'); } finally { hideOv(); }
}
async function anexarAnalise(input) {
  const fs = [...(input.files || [])]; input.value = ''; if (!fs.length) return;
  const legenda = fs.length === 1 ? (prompt('Legenda / descrição do documento (opcional):', '') || '') : '';
  showOv('ANEXANDO...'); const erros = [];
  for (const f of fs) { try { await enviarArquivo('analise', G.det.inf.id, null, f, legenda); } catch (err) { erros.push(err.message); } }
  hideOv();
  if (erros.length) toast(erros.slice(0, 2).join(' · '), 'error'); else toast('Documento(s) anexado(s).', 'success');
  await abrirInforme(G.det.inf.id);
}
async function retirarAnexo(id) {
  const m = prompt('Motivo da retirada do anexo (fica no histórico):', ''); if (m == null) return;
  if (m.trim().length < 5) return toast('Informe o motivo (mínimo 5 caracteres).', 'error');
  try { await rpc('inf_remover_anexo', { p_anexo: id, p_motivo: m.trim() }); toast('Anexo retirado (preservado no armazenamento e no histórico).', 'success'); if (G.sub === 'relatorio') await carregarRelatorio(G.relId); else await abrirInforme(G.det.inf.id); }
  catch (err) { toast(err.message, 'error'); }
}
function modal(titulo, html) {
  let ov = $('igModal');
  if (!ov) { ov = document.createElement('div'); ov.id = 'igModal'; ov.className = 'modal-overlay'; ov.innerHTML = '<div class="modal" style="max-width:620px"><div class="mhandle"></div><div class="mi"><div class="mhdr"><div class="c3-mtitle" id="igModalT"></div><div class="mclose" onclick="INFG.fecharModal()">✕</div></div><div id="igModalB"></div></div></div>'; ov.addEventListener('click', ev => { if (ev.target === ov) fecharModal(); }); document.body.appendChild(ov); }
  $('igModalT').innerHTML = titulo; $('igModalB').innerHTML = html; ov.classList.add('open');
}
function fecharModal() { const ov = $('igModal'); if (ov) ov.classList.remove('open'); }
function formInd() {
  modal('Incluir indivíduo identificado', `<div class="fg"><label>Nome</label><input id="igIN" class="ig-in" maxlength="200"></div><div class="fg"><label>Apelido</label><input id="igIA" class="ig-in" maxlength="120"></div><div class="fg"><label>Outras identificações</label><input id="igIO" class="ig-in" maxlength="500"></div><button class="btn btn-primary btn-full" onclick="INFG.salvarInd()">Incluir</button>`);
}
async function salvarInd() {
  const p = { nome: val('igIN'), apelido: val('igIA'), outras_ident: val('igIO') };
  if (!p.nome && !p.apelido && !p.outras_ident) return toast('Preencha ao menos um campo.', 'error');
  try { await rpc('inf_add_individuo', { p_id: G.det.inf.id, p }); fecharModal(); toast('Indivíduo incluído.', 'success'); await abrirInforme(G.det.inf.id); } catch (err) { toast(err.message, 'error'); }
}
// Pesquisa de pessoa (SICAD + fonte externa, se houver): alvo 'ind' (vincular indivíduo), 'rel' (relatório) ou 'vinc' (vínculo)
function buscarPessoa(alvo, ref) {
  G._busca = { alvo, ref };
  const fs = fontes();
  modal('Pesquisar pessoa', `<div style="font-size:12px;color:var(--neutral-500);margin-bottom:8px">Fontes: ${Object.values(fs).map(f => e(f.nome)).join(' · ')}${fs.externa ? '' : ' · integração externa ainda não configurada'}. A consulta fica registrada na auditoria.</div>
    <div style="display:flex;gap:8px"><input id="igPQ" class="ig-in" placeholder="Nome, apelido ou nome da mãe (mín. 3 letras)" onkeydown="if(event.key==='Enter')INFG.pesquisarPessoa()"><button class="btn btn-primary btn-sm" onclick="INFG.pesquisarPessoa()">Pesquisar</button></div>
    <div id="igPR" style="margin-top:12px"></div>`);
  const ind = alvo === 'ind' && G.det && G.det.ind.find(p => p.id === ref);
  if (ind) { $('igPQ').value = ind.nome || ind.apelido || ''; pesquisarPessoa(); }
  setTimeout(() => $('igPQ') && $('igPQ').focus(), 60);
}
async function pesquisarPessoa() {
  const q = val('igPQ'); const box = $('igPR'); if (!box) return;
  if (q.length < 3) { box.innerHTML = '<div class="int-vazio" style="padding:8px">Digite ao menos 3 letras.</div>'; return; }
  box.innerHTML = '<div class="int-vazio" style="padding:8px">Pesquisando...</div>';
  aud('pesquisa_pessoa', G.det && G.det.inf.id, { termo: q.slice(0, 60) });
  const fs = fontes(); let html = '';
  for (const [k, f] of Object.entries(fs)) {
    try {
      const l = await f.buscar(q);
      html += `<div class="ig-h3" style="margin-top:6px">${e(f.nome)} (${l.length})</div>` + (l.length ? l.map(p => `<div class="ig-doc"><span class="n"><b>${e(p.nome)}</b><br><small>${e(p.descricao || '')}</small></span>${k === 'sicad' ? `<button class="btn btn-ghost btn-sm" onclick="INFG.abrirSicad('${e(p.id)}')">Ficha</button>` : ''}<button class="btn btn-primary btn-sm" onclick="INFG.escolherPessoa('${e(k)}','${e(p.id)}','${e(String(p.nome).replace(/'/g, ''))}')">Selecionar</button></div>`).join('') : '<div style="font-size:12.5px;color:var(--neutral-400);margin-bottom:8px">Nenhum resultado.</div>');
    } catch (err) { html += `<div class="ig-h3">${e(f.nome)}</div><div style="font-size:12.5px;color:var(--danger)">${e(err.message)}</div>`; }
  }
  box.innerHTML = html;
}
async function escolherPessoa(fonte, id, nome) {
  const b = G._busca || {};
  if (fonte !== 'sicad') { toast('Vínculo com fonte externa: registre como "Outra referência" até a API oficial ser integrada.', 'info'); return; }
  if (b.alvo === 'ind') { fecharModal(); return vincularInd(b.ref, id); }
  if (b.alvo === 'rel') { fecharModal(); const lista = G.rel.pessoas_sicad || (G.rel.pessoas_sicad = []); if (!lista.some(p => p.id === id)) lista.push({ id, nome }); renderChips(); return; }
  if (b.alvo === 'vinc') { $('igModalT').innerHTML = 'Vincular informação relacionada'; $('igModalB').innerHTML = G._vincHtml; $('igVT').value = 'pessoa_sicad'; tipoVinculo('pessoa_sicad'); $('igVRef').value = id; $('igVRefN').textContent = nome; }
}
async function vincularInd(indId, pessoaId) {
  if (pessoaId == null && !confirm('Retirar o vínculo deste indivíduo com o cadastro SICAD?')) return;
  try { await rpc('inf_vincular_individuo', { p_individuo: indId, p_pessoa: pessoaId }); aud(pessoaId ? 'vincular_pessoa' : 'desvincular_pessoa', G.det.inf.id, { pessoa: pessoaId }); toast(pessoaId ? 'Indivíduo vinculado ao cadastro SICAD.' : 'Vínculo retirado.', 'success'); await abrirInforme(G.det.inf.id); }
  catch (err) { toast(err.message, 'error'); }
}
function abrirSicad(id) { fontes().sicad.abrir(id); }
function formVinculo() {
  const outros = G.informes.filter(x => x.id !== G.det.inf.id).slice(0, 800);
  const est = (window.INT && INT._estado) || {};
  G._vincHtml = `<div class="fg"><label>Tipo</label><select id="igVT" class="ig-in" onchange="INFG.tipoVinculo(this.value)">${Object.entries(VINC).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select></div>
    <div class="fg" id="igVBInf"><label>Informe</label><select id="igVInf" class="ig-in">${outros.map(o => `<option value="${o.id}">${e(o.protocolo)} · ${dBR(o.registrado_em)} · ${e(String(o.descricao).slice(0, 50))}</option>`).join('')}</select></div>
    <div class="fg" id="igVBPes" style="display:none"><label>Pessoa do SICAD</label><div style="display:flex;gap:8px;align-items:center"><input id="igVRef" type="hidden"><span id="igVRefN" style="flex:1;font-size:13px;color:var(--neutral-600)">Nenhuma selecionada</span><button class="btn btn-outline btn-sm" onclick="INFG.buscarPessoa('vinc')">Pesquisar</button></div></div>
    <div class="fg" id="igVBEnt" style="display:none"><label>Registro do banco central</label><select id="igVEnt" class="ig-in">${(est.ents || []).slice(0, 2000).map(x => `<option value="${x.id}">${e(x.codigo || '')} — ${e(x.titulo || '')}</option>`).join('') || '<option value="">Abra o Banco central da Inteligência para carregar</option>'}</select></div>
    <div class="fg" id="igVBDos" style="display:none"><label>Dossiê</label><select id="igVDos" class="ig-in">${(est.dossies || []).map(x => `<option value="${x.id}">${e(x.codigo || '')} — ${e(x.titulo || '')}</option>`).join('') || '<option value="">Nenhum dossiê disponível</option>'}</select></div>
    <div class="fg"><label>Descrição do vínculo</label><input id="igVD" class="ig-in" maxlength="1000" placeholder="Ex.: mesmo veículo citado; mesmo endereço"></div>
    <button class="btn btn-primary btn-full" onclick="INFG.salvarVinculo()">Vincular</button>`;
  modal('Vincular informação relacionada', G._vincHtml);
}
function tipoVinculo(t) { ['Inf', 'Pes', 'Ent', 'Dos'].forEach(k => { const el = $('igVB' + k); if (el) el.style.display = 'none'; }); const m = { informe: 'Inf', pessoa_sicad: 'Pes', registro_int: 'Ent', dossie: 'Dos' }[t]; if (m) $('igVB' + m).style.display = 'block'; }
async function salvarVinculo() {
  const t = val('igVT'); const ref = t === 'informe' ? val('igVInf') : t === 'pessoa_sicad' ? val('igVRef') : t === 'registro_int' ? val('igVEnt') : t === 'dossie' ? val('igVDos') : null;
  try { await rpc('inf_vincular', { p_id: G.det.inf.id, p_tipo: t, p_ref: ref || null, p_desc: val('igVD') || null }); fecharModal(); toast('Vínculo registrado.', 'success'); await abrirInforme(G.det.inf.id); }
  catch (err) { toast(err.message, 'error'); }
}
async function desvincular(id) {
  if (!confirm('Retirar este vínculo? A retirada fica no histórico.')) return;
  try { await rpc('inf_desvincular', { p_vinculo: id }); toast('Vínculo retirado.', 'success'); await abrirInforme(G.det.inf.id); } catch (err) { toast(err.message, 'error'); }
}

// ── MAPA DE INFORMES ────────────────────────────────────────────────────
function viewMapa(root) {
  const f = G.mapaF;
  root.innerHTML = `<div class="int-head"><div><div class="int-h1">Mapa de informes</div><div class="int-sub">Locais associados aos informes · cor = prioridade · toque no marcador para abrir</div></div>
    <div class="int-acoes"><button class="btn btn-outline btn-sm" onclick="INT.ir('informes')">${ic('pesquisa', 14)} Gestão de informes</button></div></div>
    <div class="int-card" style="padding:12px"><div class="ig-filtros2" style="grid-template-columns:1fr 1fr 1fr 1fr auto">
      <div><label class="ig-lbl">Recebido de</label><input type="date" value="${e(f.de)}" onchange="INFG.filtroMapa('de',this.value)"></div>
      <div><label class="ig-lbl">Até</label><input type="date" value="${e(f.ate)}" onchange="INFG.filtroMapa('ate',this.value)"></div>
      <div><label class="ig-lbl">Status</label><select onchange="INFG.filtroMapa('status',this.value)"><option value="">Todos (exceto arquivados)</option>${Object.entries(STATUS).map(([k, v]) => `<option value="${k}"${f.status === k ? ' selected' : ''}>${v}</option>`).join('')}</select></div>
      <div><label class="ig-lbl">Prioridade</label><select onchange="INFG.filtroMapa('prioridade',this.value)"><option value="">Todas</option>${Object.entries(PRIOR).map(([k, v]) => `<option value="${k}"${f.prioridade === k ? ' selected' : ''}>${v}</option>`).join('')}</select></div>
      <div style="display:flex;align-items:flex-end;gap:6px"><label class="btn btn-ghost btn-sm" style="cursor:pointer"><input type="checkbox" ${f.calor ? 'checked' : ''} onchange="INFG.filtroMapa('calor',this.checked)" style="margin-right:6px">Mapa de calor</label></div></div>
      <div style="display:flex;gap:14px;flex-wrap:wrap;font-size:12px;color:var(--neutral-600);margin-bottom:8px" id="igMapaLeg"></div>
      <div id="igMapaG" class="ig-mapa-g"></div></div>`;
  depois(montarMapa);
  acesso(null, null, 'mapa', null).catch(() => {});
}
function montarMapa() {
  const el = $('igMapaG'); if (!el || typeof L === 'undefined' || el._leaflet_id) return;
  const f = G.mapaF;
  const pts = G.informes.filter(i => i.lat != null && (f.status ? i.status === f.status : i.status !== 'arquivado') && (!f.prioridade || i.prioridade === f.prioridade)
    && (!f.de || i.registrado_em.slice(0, 10) >= f.de) && (!f.ate || i.registrado_em.slice(0, 10) <= f.ate));
  const ruas = L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '© OpenStreetMap' });
  const sat = L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', { maxNativeZoom: 17, maxZoom: 20, attribution: 'Esri' });
  _mapa = L.map(el, { center: CENTRO, zoom: 13, layers: [ruas] });
  L.control.layers({ Ruas: ruas, 'Satélite': sat }, null, { position: 'topright' }).addTo(_mapa);
  if (f.calor && typeof L.heatLayer === 'function') L.heatLayer(pts.map(i => [i.lat, i.lng, i.prioridade === 'urgente' ? 1 : i.prioridade === 'alta' ? .8 : .5]), { radius: 28, blur: 22 }).addTo(_mapa);
  pts.forEach(i => {
    const m = L.circleMarker([i.lat, i.lng], { radius: i.prioridade === 'urgente' ? 10 : 8, color: '#fff', weight: 2, fillColor: COR_PR[i.prioridade] || '#1E3A8A', fillOpacity: .92 }).addTo(_mapa);
    m.bindPopup(() => {
      const div = document.createElement('div'); div.className = 'ig-pop';
      div.innerHTML = `<b>${e(i.protocolo)}</b> · ${e(STATUS[i.status])}<p>${dt(i.registrado_em)}${i.prioridade ? ' · ' + e(PRIOR[i.prioridade]) : ''}</p><p>${e(String(i.descricao).slice(0, 160))}${i.descricao.length > 160 ? '…' : ''}</p>${local(i) ? `<p style="color:#64748B">${e(local(i))}</p>` : ''}<div class="igPopFoto"></div><button class="btn btn-primary btn-sm" style="margin-top:6px" onclick="INFG.abrirInforme('${i.id}')">Abrir informe</button>`;
      if (nAnexos(i)) req('GET', `inf_anexos?select=storage_path&informe_id=eq.${i.id}&origem=eq.envio&removido_em=is.null&limit=1`).then(async l => { if (l && l[0]) { const u = await urlAssinada(l[0].storage_path); const box = div.querySelector('.igPopFoto'); if (box) box.innerHTML = `<img src="${u}" alt="">`; } }).catch(() => {});
      return div;
    });
  });
  if (pts.length) _mapa.fitBounds(L.latLngBounds(pts.map(i => [i.lat, i.lng])).pad(.2), { maxZoom: 16, animate: false });
  const leg = $('igMapaLeg');
  if (leg) leg.innerHTML = `<b>${pts.length}</b> informe(s) com localização · ${G.informes.filter(i => i.lat == null).length} sem ponto marcado` + Object.entries(PRIOR).map(([k, v]) => `<span class="ig-pr" style="--c:${COR_PR[k]}"><i></i>${v}</span>`).join('') + `<span class="ig-pr" style="--c:#1E3A8A"><i></i>Sem prioridade</span>`;
  setTimeout(() => _mapa && _mapa.invalidateSize(), 100);
}
function filtroMapa(k, v) { G.mapaF[k] = v; pintar(); }

// ── RELATÓRIO DE INTELIGÊNCIA ───────────────────────────────────────────
function novoRelatorio() {
  const d = G.det; const i = d.inf;
  const fotos = d.anx.filter(a => a.origem === 'envio' && !a.removido_em);
  const inds = d.ind.map(p => `- ${nomeInd(p)}${p.outras_ident && (p.nome || p.apelido) ? ' — ' + p.outras_ident : ''}`).join('\n');
  G.relId = null;
  G.rel = {
    id: null, numero: null, status: 'rascunho', informe_id: i.id,
    assunto: i.categoria ? `${i.categoria} — ${local(i) || 'local não informado'}` : '',
    origem_informacao: `Informe ${i.protocolo}, registrado no SICAD em ${dt(i.registrado_em)} por ${i.autor_nome}${i.autor_role ? ' (' + String(i.autor_role).toUpperCase() + ')' : ''}.`,
    descricao_fatos: i.descricao + (i.fato_data ? `\n\nData do fato: ${dBR(i.fato_data)}${i.fato_hora ? ' às ' + String(i.fato_hora).slice(0, 5) : ''}.` : ''),
    informacoes_levantadas: i.complementares || '', individuos: inds,
    localizacao: [local(i), i.ponto_referencia && 'Referência: ' + i.ponto_referencia].filter(Boolean).join(' · '),
    coordenadas: i.lat != null ? [{ lat: i.lat, lng: i.lng, descricao: 'Local indicado no informe' }] : [],
    pessoas_sicad: [], fotos_informe: fotos.map(a => a.id), analise: '', observacoes: '', conclusao: '',
    elaborado_por_nome: CU.nome, criado_em: null, _anx: [], _fotosInforme: fotos
  };
  // pessoas já vinculadas ao SICAD entram no relatório (nome é confirmado pelo banco ao salvar)
  d.ind.filter(p => p.sicad_pessoa_id).forEach(p => G.rel.pessoas_sicad.push({ id: p.sicad_pessoa_id, nome: p.nome || p.apelido || p.sicad_pessoa_id }));
  G.sub = 'relatorio'; pintar();
}
async function carregarRelatorio(id) {
  const [l, anx] = await Promise.all([req('GET', `inf_relatorios?select=*&id=eq.${id}`), req('GET', `inf_anexos?select=*&relatorio_id=eq.${id}&removido_em=is.null&order=enviado_em`)]);
  if (!l || !l[0]) throw new Error('Relatório não encontrado.');
  const r = l[0];
  if (!G.det || G.det.inf.id !== r.informe_id) {
    const inf = await recarregarInforme(r.informe_id);
    const [ind, anxI] = await Promise.all([req('GET', `inf_individuos?select=*&informe_id=eq.${r.informe_id}`), req('GET', `inf_anexos?select=*&informe_id=eq.${r.informe_id}&order=enviado_em`)]);
    G.det = { inf, ind: ind || [], anx: anxI || [], obs: [], rel: [], mov: [], rlt: [], match: {} };
  }
  G.relId = id;
  G.rel = { ...r, _anx: anx || [], _fotosInforme: G.det.anx.filter(a => a.origem === 'envio' && !a.removido_em) };
  G.sub = 'relatorio'; pintar();
}
async function abrirRelatorio(id) { showOv('ABRINDO RELATÓRIO...'); try { await carregarRelatorio(id); aud('relatorio_abrir', G.rel.informe_id, { relatorio: G.rel.numero }); } catch (err) { toast(err.message, 'error'); } finally { hideOv(); } }

function viewRelatorio(root) {
  const r = G.rel; if (!r) return;
  const i = G.det.inf; const fin = r.status === 'finalizado'; const ed = !fin && pode('relatorio');
  const ta = (id, rot, v, obr, ph) => `<div class="fg"><label for="${id}">${rot}${obr ? ' <span style="color:var(--danger)">*</span>' : ''}</label><textarea id="${id}" class="ig-in" style="height:auto;padding:10px;min-height:110px" ${ed ? '' : 'readonly'} placeholder="${e(ph || '')}">${e(v || '')}</textarea></div>`;
  const docs = (r._anx || []).filter(a => !a.removido_em);
  root.innerHTML = `<div class="int-head"><div><div style="margin-bottom:6px"><button class="btn btn-ghost btn-sm" onclick="INFG.voltarInforme()">‹ Voltar ao informe ${e(i.protocolo)}</button></div>
      <div class="int-h1" style="display:flex;gap:10px;align-items:center;flex-wrap:wrap">Relatório de inteligência ${r.numero ? `<span class="ig-prot" style="font-size:18px">${e(r.numero)}</span>` : ''}<span class="int-tag ${fin ? 'doc' : 'hip'}">${fin ? 'Finalizado' : 'Rascunho'}</span></div>
      <div class="int-sub">${fin ? `Finalizado por ${e(r.finalizado_por_nome)} em ${dt(r.finalizado_em)} · não pode mais ser alterado` : 'Salve como rascunho quantas vezes precisar. Depois de finalizado, o relatório fica bloqueado para edição.'}</div></div>
    <div class="int-acoes">${ed ? `<button class="btn btn-outline btn-sm" onclick="INFG.salvarRelatorio()">Salvar rascunho</button><button class="btn btn-success btn-sm" onclick="INFG.finalizarRelatorio()">${ic('check', 14)} Finalizar</button>` : ''}${pode('exportar') ? `<button class="btn btn-primary btn-sm" onclick="INFG.exportarPDF()">${ic('pdf', 14)} Exportar PDF</button>` : ''}</div></div>
  <div class="ig-det ig-rel-f"><div>
    <div class="int-card"><div class="ig-h3">Identificação</div>
      <dl class="ig-kv"><dt>Número</dt><dd>${e(r.numero || 'Gerado automaticamente ao salvar')}</dd><dt>Informe de origem</dt><dd><button class="ig-link" onclick="INFG.voltarInforme()">${e(i.protocolo)}</button></dd><dt>Data da elaboração</dt><dd>${r.criado_em ? dt(r.criado_em) : dt(new Date())}</dd><dt>Agente responsável</dt><dd>${e(r.elaborado_por_nome || CU.nome)}</dd></dl>
      <div class="fg" style="margin-top:12px"><label for="igRAss">Assunto <span style="color:var(--danger)">*</span></label><input id="igRAss" class="ig-in" maxlength="300" value="${e(r.assunto)}" ${ed ? '' : 'readonly'}></div>
      ${ta('igROri', 'Origem da informação', r.origem_informacao)}</div>
    <div class="int-card">${ta('igRDes', 'Descrição dos fatos', r.descricao_fatos, true)}${ta('igRInf', 'Informações levantadas', r.informacoes_levantadas, false, 'Diligências, consultas, confirmações por outras fontes...')}</div>
    <div class="int-card">${ta('igRInd', 'Indivíduos mencionados', r.individuos)}
      <div class="ig-h3" style="margin-top:4px">Pessoas do cadastro SICAD vinculadas ${ed ? `<span class="ig-act"><button class="btn btn-ghost btn-sm" onclick="INFG.buscarPessoa('rel')">${ic('consultar', 13)} Pesquisar e vincular</button></span>` : ''}</div><div id="igRChips"></div></div>
    <div class="int-card"><div class="fg"><label for="igRLoc">Localização</label><input id="igRLoc" class="ig-in" maxlength="2000" value="${e(r.localizacao)}" ${ed ? '' : 'readonly'}></div>
      <div class="ig-h3">Mapas e coordenadas ${ed ? '<span class="ig-act" style="font-size:11px;color:var(--neutral-500)">toque no mapa para adicionar ponto</span>' : ''}</div>
      <div id="igRMapa" class="ig-mapa" style="height:260px;margin-bottom:10px"></div><div id="igRCoords"></div>${ed ? `<button class="btn btn-ghost btn-sm" onclick="INFG.addCoord()">${ic('novo', 13)} Adicionar coordenada manual</button>` : ''}</div>
    <div class="int-card"><div class="ig-h3">Fotografias do informe incluídas</div>
      ${r._fotosInforme.length ? `<div class="ig-fotos">${r._fotosInforme.map(a => `<div class="ig-foto"><img data-path="${e(a.storage_path)}" alt="" onclick="INFG.verFoto('${a.id}')"><input type="checkbox" class="ig-sel" ${(r.fotos_informe || []).includes(a.id) ? 'checked' : ''} ${ed ? '' : 'disabled'} onchange="INFG.marcarFoto('${a.id}',this.checked)" title="Incluir no relatório"><span>${e(a.nome_arquivo)}</span></div>`).join('')}</div>` : '<div style="font-size:12.5px;color:var(--neutral-400)">O informe não tem fotografias.</div>'}
      <div class="ig-h3" style="margin-top:14px">Fotografias e documentos complementares do relatório ${ed ? `<span class="ig-act"><label class="btn btn-ghost btn-sm" style="cursor:pointer">${ic('importar', 13)} Anexar<input type="file" hidden multiple accept="image/jpeg,image/png,image/webp,application/pdf" onchange="INFG.anexarRelatorio(this)"></label></span>` : ''}</div>
      ${docs.length ? docs.map(a => htmlDoc(a, ed)).join('') : '<div style="font-size:12.5px;color:var(--neutral-400)">Nenhum anexo próprio do relatório.</div>'}</div>
    <div class="int-card">${ta('igRAna', 'Análise realizada', r.analise, true, 'Avaliação técnica: credibilidade da fonte, confirmação por outras informações, padrões, hipóteses.')}${ta('igRObs', 'Observações', r.observacoes)}${ta('igRCon', 'Conclusão', r.conclusao, true, 'Conclusão e propostas de encaminhamento.')}</div>
  </div><div>
    <div class="int-card"><div class="ig-h3">Informe de origem</div><div class="ig-txt" style="font-size:13px;max-height:260px;overflow:auto">${e(i.descricao)}</div></div>
    <div class="int-card"><div class="ig-h3">Exportação</div><div style="font-size:12.5px;color:var(--neutral-600);line-height:1.5">${pode('exportar') ? 'O PDF sai com identificação institucional, marca RESERVADO e numeração de páginas. Rascunhos saem com a marca d\'água RASCUNHO. Cada exportação fica registrada com usuário, data e hora.' : 'Seu acesso não permite exportar PDF (permissão <b>Informes: exportar PDF</b>).'}</div></div>
  </div></div>`;
  renderChips(); renderCoords(); carregarFotos(root);
  depois(mapaRelatorio);
}
function lerRelatorio() {
  const r = G.rel; if (!r || r.status === 'finalizado') return r;
  Object.assign(r, { assunto: val('igRAss'), origem_informacao: val('igROri'), descricao_fatos: val('igRDes'), informacoes_levantadas: val('igRInf'), individuos: val('igRInd'), localizacao: val('igRLoc'), analise: val('igRAna'), observacoes: val('igRObs'), conclusao: val('igRCon') });
  document.querySelectorAll('.ig-coord').forEach((row, k) => { const ins = row.querySelectorAll('input'); if (r.coordenadas[k]) Object.assign(r.coordenadas[k], { lat: parseFloat(String(ins[0].value).replace(',', '.')), lng: parseFloat(String(ins[1].value).replace(',', '.')), descricao: ins[2].value.trim() }); });
  return r;
}
function renderChips() {
  const box = $('igRChips'); if (!box) return; const r = G.rel; const ed = r.status !== 'finalizado' && pode('relatorio');
  box.innerHTML = (r.pessoas_sicad || []).length ? r.pessoas_sicad.map((p, k) => `<span class="ig-chip"><span style="cursor:pointer" onclick="INFG.abrirSicad('${e(p.id)}')">${e(p.nome)}</span>${ed ? `<button onclick="INFG.tirarPessoa(${k})" title="Retirar">${ic('x', 12)}</button>` : ''}</span>`).join('') : '<div style="font-size:12.5px;color:var(--neutral-400)">Nenhuma pessoa vinculada.</div>';
}
function tirarPessoa(k) { G.rel.pessoas_sicad.splice(k, 1); renderChips(); }
function renderCoords() {
  const box = $('igRCoords'); if (!box) return; const r = G.rel; const ed = r.status !== 'finalizado' && pode('relatorio');
  box.innerHTML = (r.coordenadas || []).map((c, k) => `<div class="ig-coord"><input class="ig-in" value="${e(c.lat)}" placeholder="Latitude" ${ed ? '' : 'readonly'}><input class="ig-in" value="${e(c.lng)}" placeholder="Longitude" ${ed ? '' : 'readonly'}><input class="ig-in" value="${e(c.descricao)}" placeholder="Descrição do ponto" maxlength="300" ${ed ? '' : 'readonly'}>${ed ? `<button class="ig-xs" onclick="INFG.tirarCoord(${k})">${ic('x', 13)}</button>` : '<span></span>'}</div>`).join('');
}
function addCoord(lat, lng) { lerRelatorio(); if ((G.rel.coordenadas || []).length >= 50) return toast('Máximo de 50 coordenadas.', 'error'); G.rel.coordenadas.push({ lat: lat != null ? +lat.toFixed(6) : '', lng: lng != null ? +lng.toFixed(6) : '', descricao: '' }); renderCoords(); desenharPontosRel(); }
function tirarCoord(k) { lerRelatorio(); G.rel.coordenadas.splice(k, 1); renderCoords(); desenharPontosRel(); }
let _relLayer = null;
function mapaRelatorio() {
  const el = $('igRMapa'); if (!el || typeof L === 'undefined' || el._leaflet_id) return;
  const r = G.rel; const ed = r.status !== 'finalizado' && pode('relatorio');
  _mapaRel = L.map(el, { center: CENTRO, zoom: 13 });
  L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '© OpenStreetMap' }).addTo(_mapaRel);
  _relLayer = L.layerGroup().addTo(_mapaRel);
  if (ed) _mapaRel.on('click', ev => addCoord(ev.latlng.lat, ev.latlng.lng));
  desenharPontosRel(true);
}
function desenharPontosRel(ajustar) {
  if (!_mapaRel || !_relLayer) return; _relLayer.clearLayers();
  const pts = (G.rel.coordenadas || []).filter(c => Number.isFinite(+c.lat) && Number.isFinite(+c.lng) && c.lat !== '' && c.lng !== '');
  pts.forEach((c, k) => L.marker([+c.lat, +c.lng]).addTo(_relLayer).bindTooltip(String(k + 1) + (c.descricao ? ' · ' + c.descricao : ''), { permanent: false }));
  if (ajustar && pts.length) _mapaRel.fitBounds(L.latLngBounds(pts.map(c => [+c.lat, +c.lng])).pad(.3), { maxZoom: 17, animate: false });
}
function marcarFoto(id, on) { const l = G.rel.fotos_informe || (G.rel.fotos_informe = []); const k = l.indexOf(id); if (on && k < 0) l.push(id); if (!on && k >= 0) l.splice(k, 1); }
function payloadRel(r) {
  const coords = (r.coordenadas || []).filter(c => c.lat !== '' && c.lng !== '');
  for (const c of coords) if (!Number.isFinite(+c.lat) || !Number.isFinite(+c.lng) || Math.abs(+c.lat) > 90 || Math.abs(+c.lng) > 180) throw new Error('Há coordenada inválida no relatório. Corrija ou retire a linha.');
  return { assunto: r.assunto, origem_informacao: r.origem_informacao, descricao_fatos: r.descricao_fatos, informacoes_levantadas: r.informacoes_levantadas, individuos: r.individuos, localizacao: r.localizacao,
    coordenadas: coords.map(c => ({ lat: +c.lat, lng: +c.lng, descricao: c.descricao || '' })), pessoas_sicad: (r.pessoas_sicad || []).map(p => ({ id: p.id })), fotos_informe: r.fotos_informe || [], analise: r.analise, observacoes: r.observacoes, conclusao: r.conclusao };
}
async function salvarRelatorio(silencioso) {
  const r = lerRelatorio(); if (!r || r.status === 'finalizado') return r && r.id;
  let p; try { p = payloadRel(r); } catch (err) { toast(err.message, 'error'); return null; }
  if (!silencioso) showOv('SALVANDO RELATÓRIO...');
  try {
    const id = await rpc('inf_salvar_relatorio', { p_id: r.id || null, p_informe: r.informe_id, p });
    const novo = !r.id;
    aud(novo ? 'relatorio_criar' : 'relatorio_editar', r.informe_id, { relatorio: id });
    await carregarRelatorio(id);
    if (!silencioso) toast(novo ? `Rascunho criado: ${G.rel.numero}.` : 'Rascunho salvo.', 'success');
    return id;
  } catch (err) { toast(err.message, 'error'); return null; } finally { if (!silencioso) hideOv(); }
}
async function finalizarRelatorio() {
  const r = lerRelatorio();
  const faltam = [['assunto', 'Assunto'], ['descricao_fatos', 'Descrição dos fatos'], ['analise', 'Análise realizada'], ['conclusao', 'Conclusão']].filter(([k]) => !String(r[k] || '').trim()).map(x => x[1]);
  if (faltam.length) return toast('Para finalizar, preencha: ' + faltam.join(', ') + '.', 'error');
  if (!confirm('Finalizar o relatório? Depois disso ele não poderá mais ser alterado.')) return;
  showOv('FINALIZANDO...');
  try {
    const id = await salvarRelatorio(true); if (!id) return;
    await rpc('inf_finalizar_relatorio', { p_id: id });
    aud('relatorio_finalizar', r.informe_id, { relatorio: id });
    await carregarRelatorio(id); toast(`Relatório ${G.rel.numero} finalizado.`, 'success');
  } catch (err) { toast(err.message, 'error'); } finally { hideOv(); }
}
async function anexarRelatorio(input) {
  const fs = [...(input.files || [])]; input.value = ''; if (!fs.length) return;
  showOv('ANEXANDO...');
  try {
    const id = G.rel.id || await salvarRelatorio(true); if (!id) return;
    const legenda = fs.length === 1 ? (prompt('Legenda / descrição (opcional):', '') || '') : '';
    const erros = [];
    for (const f of fs) { try { await enviarArquivo('relatorio', G.rel.informe_id, id, f, legenda); } catch (err) { erros.push(err.message); } }
    lerRelatorio(); const pend = { ...G.rel };
    await carregarRelatorio(id);
    ['assunto', 'origem_informacao', 'descricao_fatos', 'informacoes_levantadas', 'individuos', 'localizacao', 'analise', 'observacoes', 'conclusao', 'coordenadas', 'pessoas_sicad', 'fotos_informe'].forEach(k => { G.rel[k] = pend[k]; });
    pintar();
    if (erros.length) toast(erros.slice(0, 2).join(' · '), 'error'); else toast('Anexo(s) incluído(s). Salve o rascunho para gravar o texto.', 'success');
  } finally { hideOv(); }
}
function voltarInforme() { const id = G.rel ? G.rel.informe_id : G.atual; G.rel = null; abrirInforme(id); }

// ── PDF ─────────────────────────────────────────────────────────────────
async function imagemDataURL(path) {
  const url = await urlAssinada(path);
  const blob = await (await fetch(url)).blob();
  const src = URL.createObjectURL(blob);
  try {
    const img = new Image();
    await new Promise((ok, falha) => { img.onload = ok; img.onerror = () => falha(new Error('imagem inválida')); img.src = src; });
    const lim = 1400, k = Math.min(1, lim / Math.max(img.naturalWidth, img.naturalHeight));
    const cv = document.createElement('canvas'); cv.width = Math.round(img.naturalWidth * k); cv.height = Math.round(img.naturalHeight * k);
    const g = cv.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, cv.width, cv.height); g.drawImage(img, 0, 0, cv.width, cv.height);
    return { data: cv.toDataURL('image/jpeg', .85), w: cv.width, h: cv.height };
  } finally { URL.revokeObjectURL(src); }
}
async function imagemMapa(pontos) {
  if (!pontos.length) return null;
  const W = 1000, H = 560;
  const lx = (lon, z) => (lon + 180) / 360 * 256 * 2 ** z;
  const ly = (lat, z) => { const s = Math.sin(lat * Math.PI / 180); return (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * 256 * 2 ** z; };
  const la = pontos.map(p => p.lat), lo = pontos.map(p => p.lng);
  let z = 17;
  for (; z > 3; z--) { const w = lx(Math.max(...lo), z) - lx(Math.min(...lo), z), h = ly(Math.min(...la), z) - ly(Math.max(...la), z); if (w < W - 140 && h < H - 140) break; }
  const cx = (lx(Math.min(...lo), z) + lx(Math.max(...lo), z)) / 2, cy = (ly(Math.min(...la), z) + ly(Math.max(...la), z)) / 2, x0 = cx - W / 2, y0 = cy - H / 2;
  const cv = document.createElement('canvas'); cv.width = W; cv.height = H; const g = cv.getContext('2d');
  g.fillStyle = '#eef2f7'; g.fillRect(0, 0, W, H);
  const tiles = [];
  for (let tx = Math.floor(x0 / 256); tx <= Math.floor((x0 + W) / 256); tx++) for (let ty = Math.floor(y0 / 256); ty <= Math.floor((y0 + H) / 256); ty++) tiles.push([tx, ty]);
  await Promise.all(tiles.map(([tx, ty]) => new Promise(ok => { const im = new Image(); im.crossOrigin = 'anonymous'; im.onload = () => { g.drawImage(im, tx * 256 - x0, ty * 256 - y0); ok(); }; im.onerror = ok; im.src = `https://tile.openstreetmap.org/${z}/${tx}/${ty}.png`; })));
  pontos.forEach((p, k) => {
    const x = lx(p.lng, z) - x0, y = ly(p.lat, z) - y0;
    g.beginPath(); g.arc(x, y, 9, 0, Math.PI * 2); g.fillStyle = '#DC2626'; g.fill(); g.lineWidth = 2.5; g.strokeStyle = '#fff'; g.stroke();
    g.font = 'bold 14px Arial'; g.lineWidth = 3.5; g.strokeText(String(k + 1), x + 11, y - 9); g.fillStyle = '#0F172A'; g.fillText(String(k + 1), x + 11, y - 9);
  });
  g.font = '11px Arial'; g.fillStyle = '#334155'; g.fillText('© OpenStreetMap contributors', W - 165, H - 8);
  try { return { data: cv.toDataURL('image/jpeg', .88), w: W, h: H }; } catch (_) { return null; }
}
async function exportarPDF() {
  if (!pode('exportar')) return toast('Sem permissão para exportar PDF.', 'error');
  if (!window.jspdf) return toast('Gerador de PDF indisponível (verifique a internet).', 'error');
  let r = G.rel;
  if (r.status !== 'finalizado' && pode('relatorio')) { const id = await salvarRelatorio(true); if (!id) return; r = G.rel; }
  if (!r.id) return toast('Salve o relatório antes de exportar.', 'error');
  showOv('GERANDO PDF...');
  try {
    // Controle de exportação: o banco confere a permissão e registra. Sem isso, não há PDF.
    await acesso(r.informe_id, r.id, 'exportar_pdf', { numero: r.numero, status: r.status });
    aud('relatorio_pdf', r.informe_id, { relatorio: r.numero, status: r.status });
    const i = G.det.inf;
    const { jsPDF } = window.jspdf;
    const doc = new jsPDF({ unit: 'mm', format: 'a4', compress: true });
    const PW = 210, PH = 297, M = 18, CW = PW - 2 * M;
    const C = { navy: [15, 35, 68], blue: [30, 58, 138], cyan: [8, 145, 178], ink: [30, 41, 59], muted: [100, 116, 139], line: [218, 226, 236], pale: [241, 245, 249], red: [185, 28, 28] };
    const emitido = new Date();
    let y = 0;
    const topo = () => {
      doc.setFillColor(...C.navy); doc.rect(0, 0, PW, 13, 'F'); doc.setFillColor(...C.cyan); doc.rect(0, 13, PW, .8, 'F');
      doc.setFont('helvetica', 'bold'); doc.setFontSize(8); doc.setTextColor(255, 255, 255); doc.text('SICAD  /  INTELIGÊNCIA', M, 8.3);
      doc.setTextColor(254, 202, 202); doc.text('RESERVADO', PW - M, 8.3, { align: 'right' });
      y = 24;
    };
    const nova = () => { doc.addPage(); topo(); };
    const precisa = h => { if (y + h > PH - 22) nova(); };
    const linhasTxt = (t, size, style, cor, x, w) => {
      doc.setFont('helvetica', style || 'normal'); doc.setFontSize(size || 10); doc.setTextColor(...(cor || C.ink));
      doc.splitTextToSize(String(t == null || t === '' ? '—' : t), w || CW).forEach(l => { precisa(5.2); doc.text(l, x || M, y); y += size && size < 9 ? 4.2 : 5; });
    };
    let nSec = 0;
    const secao = t => { precisa(16); y += 3; nSec++; doc.setFont('helvetica', 'bold'); doc.setFontSize(10.5); doc.setTextColor(...C.blue); doc.text(`${nSec}. ${t.toUpperCase()}`, M, y); y += 2; doc.setDrawColor(...C.cyan); doc.setLineWidth(.4); doc.line(M, y, PW - M, y); y += 6; };
    const campo = (rot, v) => { doc.setFont('helvetica', 'bold'); doc.setFontSize(8.5); const ls = doc.splitTextToSize(String(v || '—'), CW - 46); precisa(ls.length * 4.6 + 1); doc.setTextColor(...C.muted); doc.text(rot, M, y); doc.setFont('helvetica', 'normal'); doc.setFontSize(9.5); doc.setTextColor(...C.ink); ls.forEach((l, k) => doc.text(l, M + 46, y + k * 4.6)); y += ls.length * 4.6 + 1.6; };
    const imagem = (im, legenda, maxH) => { const w = Math.min(CW, (maxH || 95) * im.w / im.h), h = w * im.h / im.w; precisa(h + 9); doc.addImage(im.data, 'JPEG', M + (CW - w) / 2, y, w, h, undefined, 'FAST'); y += h + 3; if (legenda) { linhasTxt(legenda, 8, 'italic', C.muted); y += 1; } };

    doc.setProperties({ title: `Relatório de inteligência ${r.numero}`, subject: `Informe ${i.protocolo}`, author: CU.nome || 'SICAD', creator: 'SICAD · Inteligência · Informes' });
    topo();
    doc.setFont('helvetica', 'bold'); doc.setFontSize(18); doc.setTextColor(...C.ink); doc.text('RELATÓRIO DE INTELIGÊNCIA', M, y + 4); y += 11;
    doc.setFontSize(12); doc.setTextColor(...C.blue); doc.text(r.numero, M, y); y += 4;
    doc.setFillColor(...C.pale); doc.setDrawColor(...C.line); doc.roundedRect(M, y + 2, CW, 40, 2, 2, 'FD'); y += 9;
    const id1 = [['Informe de origem', i.protocolo], ['Data da elaboração', dt(r.criado_em)], ['Agente responsável', r.elaborado_por_nome], ['Situação', r.status === 'finalizado' ? `Finalizado por ${r.finalizado_por_nome} em ${dt(r.finalizado_em)}` : 'RASCUNHO — documento em elaboração'], ['Assunto', r.assunto || '—']];
    id1.forEach(([k, v]) => { doc.setFont('helvetica', 'bold'); doc.setFontSize(8.5); doc.setTextColor(...C.muted); doc.text(k, M + 4, y); doc.setFont('helvetica', 'normal'); doc.setFontSize(9.5); doc.setTextColor(...C.ink); doc.text(doc.splitTextToSize(String(v), CW - 52)[0], M + 48, y); y += 6.6; });
    y += 6;

    secao('Origem da informação'); linhasTxt(r.origem_informacao);
    secao('Descrição dos fatos'); linhasTxt(r.descricao_fatos);
    secao('Informações levantadas'); linhasTxt(r.informacoes_levantadas || 'Nenhuma informação adicional registrada.');
    secao('Indivíduos mencionados'); linhasTxt(r.individuos || 'Nenhum indivíduo identificado.');
    if ((r.pessoas_sicad || []).length) { y += 2; linhasTxt('Vinculados ao cadastro SICAD:', 8.5, 'bold', C.muted); (r.pessoas_sicad || []).forEach(p => linhasTxt(`• ${p.nome}  (registro ${p.id})`, 9.5)); }
    secao('Localização'); linhasTxt(r.localizacao || 'Não informada.');
    const pts = (r.coordenadas || []).filter(c => Number.isFinite(+c.lat) && Number.isFinite(+c.lng));
    if (pts.length) {
      y += 2; pts.forEach((c, k) => linhasTxt(`${k + 1}.  ${(+c.lat).toFixed(6)}, ${(+c.lng).toFixed(6)}${c.descricao ? '  —  ' + c.descricao : ''}`, 9));
      const mapa = await imagemMapa(pts.map(c => ({ lat: +c.lat, lng: +c.lng }))); if (mapa) { y += 3; imagem(mapa, 'Mapa dos pontos citados (numeração conforme a lista acima).', 100); }
    }
    const falhas = [];
    const fotosInf = (r._fotosInforme || []).filter(a => (r.fotos_informe || []).includes(a.id));
    const anexosRel = (r._anx || []).filter(a => !a.removido_em);
    const imgsRel = anexosRel.filter(a => a.mime.startsWith('image/')), pdfsRel = anexosRel.filter(a => a.mime === 'application/pdf');
    if (fotosInf.length || imgsRel.length) {
      secao('Fotografias');
      let n = 0;
      for (const a of [...fotosInf, ...imgsRel]) {
        n++;
        try { imagem(await imagemDataURL(a.storage_path), `Foto ${n} — ${a.legenda || a.nome_arquivo}${a.origem === 'envio' ? ' (enviada com o informe)' : ''} · ${a.enviado_por_nome}, ${dt(a.enviado_em)}`, 95); }
        catch (err) { falhas.push(a.nome_arquivo); linhasTxt(`Foto ${n} — ${a.nome_arquivo}: não foi possível incluir a imagem.`, 8.5, 'italic', C.red); }
      }
    }
    secao('Documentos complementares');
    if (pdfsRel.length) pdfsRel.forEach(a => linhasTxt(`• ${a.nome_arquivo}${a.legenda ? ' — ' + a.legenda : ''} · ${(a.tamanho / 1048576).toFixed(2)} MB${a.sha256 ? ' · SHA-256 ' + a.sha256 : ''}`, 8.5));
    else linhasTxt('Nenhum documento complementar anexado ao relatório.', 9.5);
    secao('Análise realizada'); linhasTxt(r.analise || '—');
    secao('Observações'); linhasTxt(r.observacoes || 'Sem observações.');
    secao('Conclusão'); linhasTxt(r.conclusao || '—');
    precisa(34); y += 10;
    doc.setDrawColor(...C.ink); doc.setLineWidth(.3); doc.line(M, y, M + 80, y); y += 5;
    linhasTxt(r.elaborado_por_nome, 9.5, 'bold'); linhasTxt('Agente responsável pela elaboração', 8.5, 'normal', C.muted);
    if (r.status === 'finalizado') linhasTxt(`Finalizado por ${r.finalizado_por_nome} em ${dt(r.finalizado_em)}`, 8.5, 'normal', C.muted);

    // Rodapé, numeração e marca d'água em todas as páginas
    const total = doc.getNumberOfPages();
    for (let p = 1; p <= total; p++) {
      doc.setPage(p);
      if (r.status !== 'finalizado') {
        try { doc.saveGraphicsState(); doc.setGState(new doc.GState({ opacity: .08 })); } catch (_) {}
        doc.setFont('helvetica', 'bold'); doc.setFontSize(80); doc.setTextColor(...C.red); doc.text('RASCUNHO', PW / 2, PH / 2 + 20, { align: 'center', angle: 35 });
        try { doc.restoreGraphicsState(); } catch (_) {}
      }
      doc.setDrawColor(...C.line); doc.setLineWidth(.3); doc.line(M, PH - 15, PW - M, PH - 15);
      doc.setFont('helvetica', 'normal'); doc.setFontSize(7); doc.setTextColor(...C.muted);
      doc.text(`${r.numero} · Informe ${i.protocolo} · Documento de acesso restrito — divulgação proibida sem autorização`, M, PH - 10.5);
      doc.text(`Emitido por ${CU.nome} em ${emitido.toLocaleString('pt-BR')}`, M, PH - 7);
      doc.text(`Página ${p} de ${total}`, PW - M, PH - 10.5, { align: 'right' });
    }
    doc.save(`${r.numero}${r.status === 'finalizado' ? '' : '-RASCUNHO'}.pdf`);
    toast(falhas.length ? `PDF gerado; ${falhas.length} imagem(ns) não incluída(s).` : 'PDF gerado. Exportação registrada.', falhas.length ? 'error' : 'success');
  } catch (err) { toast('PDF não gerado: ' + err.message, 'error'); } finally { hideOv(); }
}

// ── API pública ─────────────────────────────────────────────────────────
window.INFG = {
  abrir, ir, atualizar: async () => { showOv('ATUALIZANDO...'); try { await carregar(true); pintar(); } catch (err) { toast(err.message, 'error'); } finally { hideOv(); } },
  kpi: (s, p) => { G.filtros.status = s; G.filtros.prioridade = p; pintar(); }, filtro, limparFiltros: () => { G.filtros = { q: '', protocolo: '', de: '', ate: '', local: '', individuo: '', status: '', prioridade: '' }; pintar(); },
  abrirInforme, verFoto, baixar, salvarAnalise, addObs, anexarAnalise, retirarAnexo, fecharModal, formInd, salvarInd,
  buscarPessoa, pesquisarPessoa, escolherPessoa, vincularInd, abrirSicad, formVinculo, tipoVinculo, salvarVinculo, desvincular,
  filtroMapa, novoRelatorio, abrirRelatorio, salvarRelatorio: () => salvarRelatorio(false), finalizarRelatorio, anexarRelatorio, voltarInforme,
  tirarPessoa, addCoord: () => addCoord(), tirarCoord, marcarFoto, exportarPDF, _G: G, _fontes: FONTES
};
})();
