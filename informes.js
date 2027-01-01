/* ═══════════════════════════════════════════════════════════════════════
   SICAD · INFORMES — registro (todos os usuários ativos)
   Carregado sob demanda pela rota #informes. Depende de globais do SICAD:
   CU, supabase, sbFetch, esc, toast, showOv, hideOv, ICON, logAudit, L,
   geocodeAddress, c3ParseGmaps.
   Quem registra NÃO lê informes: o banco só devolve o protocolo
   (migration_v24_modulo_informes.sql). Nada fica gravado no aparelho.
   ═══════════════════════════════════════════════════════════════════════ */
(function () {
'use strict';

const BUCKET = 'inf-anexos';
const MAX_FOTOS = 10;
const MAX_FOTO_MB = 10;
const TIPOS_FOTO = ['image/jpeg', 'image/png', 'image/webp'];
const MAX_INDIVIDUOS = 30;
const CENTRO = [-15.6745, -48.2000]; // Brazlândia/DF

const st = { fotos: [], individuos: [], lat: null, lng: null, mapa: null, marcador: null, relogio: null, enviando: false, recibo: null };
const $ = id => document.getElementById(id);
const e = s => esc(s == null ? '' : String(s));
const val = id => (($(id) || {}).value || '').trim();
const ic = (n, s) => (typeof ICON === 'function' ? ICON(n, { size: s || 16 }) : '');
const hojeLocal = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const tam = b => b < 1048576 ? Math.max(1, Math.round(b / 1024)) + ' KB' : (b / 1048576).toFixed(1) + ' MB';
const agora = () => new Date().toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });

function css() {
  if ($('infCss')) return;
  const s = document.createElement('style'); s.id = 'infCss';
  s.textContent = `
  .inf-wrap{max-width:860px;margin:0 auto}
  .inf-head{display:flex;justify-content:space-between;align-items:flex-end;gap:12px;flex-wrap:wrap;margin-bottom:var(--sp-4)}
  .inf-h1{font-size:var(--text-2xl);font-weight:700;letter-spacing:-.02em;color:var(--neutral-900)}
  .inf-sub{font-size:var(--text-sm);color:var(--neutral-500);margin-top:4px;max-width:620px;line-height:1.5}
  .inf-reg{display:inline-flex;align-items:center;gap:8px;padding:8px 12px;border:1px solid var(--neutral-200);border-radius:var(--radius);background:var(--neutral-0);font-size:var(--text-xs);color:var(--neutral-600);font-family:var(--font-mono)}
  .inf-reg b{color:var(--neutral-900);font-weight:600}
  .inf-sec{background:var(--neutral-0);border:1px solid var(--neutral-200);border-radius:var(--radius-md);padding:var(--sp-5);margin-bottom:var(--sp-4)}
  .inf-sec-t{display:flex;align-items:center;gap:10px;font-size:var(--text-sm);font-weight:700;color:var(--neutral-900);margin-bottom:var(--sp-4)}
  .inf-sec-t .n{width:24px;height:24px;border-radius:50%;background:var(--brand-navy-soft);color:var(--brand-navy);display:inline-flex;align-items:center;justify-content:center;font-size:12px;font-weight:700;flex-shrink:0}
  .inf-sec-t small{font-weight:500;color:var(--neutral-500);font-size:var(--text-xs);margin-left:auto}
  .inf-g3{display:grid;grid-template-columns:repeat(3,1fr);gap:0 var(--sp-4)}
  .inf-g2{display:grid;grid-template-columns:1fr 1fr;gap:0 var(--sp-4)}
  @media(max-width:640px){.inf-g2{grid-template-columns:1fr}.inf-g3{grid-template-columns:repeat(3,minmax(0,1fr));gap:0 8px}}
  .inf-ind-w{position:relative;padding:10px;border:1px solid var(--neutral-200);border-radius:var(--radius);background:var(--neutral-50);margin-bottom:8px}
  .inf-ind{display:grid;grid-template-columns:1.3fr 1fr 1.4fr 38px;gap:8px;align-items:start}
  .inf-ind input{width:100%;height:40px;border:1px solid var(--neutral-300);border-radius:var(--radius-sm);padding:0 10px;font:15px var(--font-sans);background:#fff;outline:none}
  .inf-ind input:focus{border-color:var(--brand-navy);box-shadow:0 0 0 3px rgba(30,58,138,.12)}
  @media(max-width:640px){.inf-ind{grid-template-columns:1fr 44px}.inf-ind input:nth-child(2),.inf-ind input:nth-child(3){grid-column:1/-1}}
  .inf-ind-vinc{display:flex;align-items:center;gap:6px;margin-top:8px;font-size:var(--text-xs);color:var(--success);font-weight:600;flex-wrap:wrap}
  .inf-ind-vinc span{flex:1;min-width:0}
  .inf-ind-vinc button{border:none;background:none;color:var(--neutral-500);font-size:var(--text-xs);text-decoration:underline;cursor:pointer;padding:4px}
  .inf-sug{position:absolute;left:10px;right:10px;top:54px;z-index:30;background:#fff;border:1px solid var(--neutral-300);border-radius:var(--radius);box-shadow:0 10px 30px rgba(15,23,42,.18);max-height:320px;overflow-y:auto;-webkit-overflow-scrolling:touch}
  .inf-sug-t{padding:8px 12px 4px;font-size:10px;font-weight:700;letter-spacing:.06em;text-transform:uppercase;color:var(--neutral-500)}
  .inf-sug-i{display:flex;flex-direction:column;align-items:flex-start;gap:2px;width:100%;padding:10px 12px;border:none;border-top:1px solid var(--neutral-100);background:#fff;text-align:left;cursor:pointer;font:inherit;min-height:44px}
  .inf-sug-i b{font-size:var(--text-sm);color:var(--neutral-900);font-weight:600}
  .inf-sug-i span{font-size:var(--text-xs);color:var(--neutral-500)}
  .inf-sug-i:hover,.inf-sug-i.on{background:var(--brand-navy-soft)}
  .inf-sug-f{padding:8px 12px;font-size:var(--text-xs);color:var(--neutral-400);border-top:1px solid var(--neutral-100)}
  .inf-x{width:38px;height:40px;border:1px solid var(--neutral-300);border-radius:var(--radius-sm);background:#fff;color:var(--neutral-500);cursor:pointer;display:inline-flex;align-items:center;justify-content:center}
  .inf-x:hover{border-color:var(--danger);color:var(--danger)}
  .inf-mapa{height:320px;border:1px solid var(--neutral-300);border-radius:var(--radius);overflow:hidden;background:var(--neutral-100);z-index:0}
  .inf-maptools{display:flex;gap:8px;flex-wrap:wrap;margin:10px 0}
  .inf-coord{font-family:var(--font-mono);font-size:var(--text-xs);color:var(--neutral-600);margin-top:8px}
  .inf-coord.ok{color:var(--success)}
  .inf-drop{display:block;border:1.5px dashed var(--neutral-300);border-radius:var(--radius-md);padding:22px;text-align:center;color:var(--neutral-500);cursor:pointer;transition:var(--transition);font-size:var(--text-sm)}
  .inf-drop:hover,.inf-drop.on{border-color:var(--brand-navy);background:var(--brand-navy-soft);color:var(--brand-navy)}
  .inf-drop b{display:block;color:var(--neutral-800);margin:6px 0 2px}
  .inf-fotos{display:grid;grid-template-columns:repeat(auto-fill,minmax(120px,1fr));gap:10px;margin-top:12px}
  .inf-foto{position:relative;border:1px solid var(--neutral-200);border-radius:var(--radius);overflow:hidden;background:var(--neutral-100);aspect-ratio:1}
  .inf-foto img{width:100%;height:100%;object-fit:cover;display:block}
  .inf-foto span{position:absolute;left:0;right:0;bottom:0;padding:4px 6px;background:rgba(15,23,42,.72);color:#fff;font-size:10px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
  .inf-foto button{position:absolute;top:6px;right:6px;width:28px;height:28px;border-radius:50%;border:none;background:rgba(15,23,42,.75);color:#fff;cursor:pointer;display:flex;align-items:center;justify-content:center}
  .inf-aviso{display:flex;gap:10px;align-items:flex-start;padding:12px 14px;border-radius:var(--radius);background:var(--warning-soft);border:1px solid rgba(217,119,6,.25);color:#92400E;font-size:var(--text-sm);line-height:1.5;margin-bottom:var(--sp-4)}
  .inf-aviso svg{flex-shrink:0;margin-top:2px}
  .inf-enviar{display:flex;justify-content:flex-end;gap:10px;flex-wrap:wrap;margin-bottom:var(--sp-6)}
  .inf-enviar .btn-lg{min-width:220px}
  .inf-ok{background:var(--neutral-0);border:1px solid var(--neutral-200);border-radius:var(--radius-lg);padding:36px 24px;text-align:center;box-shadow:var(--shadow-md)}
  .inf-ok-ic{width:60px;height:60px;border-radius:50%;background:var(--success-soft);color:var(--success);display:inline-flex;align-items:center;justify-content:center;margin-bottom:14px}
  .inf-ok h2{font-size:var(--text-xl);color:var(--neutral-900);margin-bottom:6px}
  .inf-prot{display:inline-flex;align-items:center;gap:10px;margin:18px 0 8px;padding:14px 20px;border:1px solid var(--brand-navy);border-radius:var(--radius-md);background:var(--brand-navy-soft);font-family:var(--font-mono);font-size:22px;font-weight:700;color:var(--brand-navy);letter-spacing:.04em}
  .inf-prot button{border:none;background:transparent;color:var(--brand-navy);cursor:pointer;display:flex}
  .inf-meus{margin-top:var(--sp-4)}
  .inf-meus table{width:100%;border-collapse:collapse;font-size:var(--text-sm)}
  .inf-meus td{padding:8px 4px;border-top:1px solid var(--neutral-100)}
  .inf-meus td:first-child{font-family:var(--font-mono);font-weight:600;color:var(--brand-navy)}
  .inf-req{color:var(--danger)}
  .inf-cont{font-size:var(--text-xs);color:var(--neutral-400);text-align:right;margin-top:4px}
  @media(max-width:640px){
    .inf-sec{padding:var(--sp-4) 14px;border-radius:var(--radius)}
    .inf-h1{font-size:var(--text-xl)}
    .inf-reg{width:100%;justify-content:center}
    .inf-ind input,.inf-x{height:44px}
    #page-informes input,#page-informes textarea,#page-informes select{font-size:16px}
    .inf-x{width:44px}
    .inf-sug{top:60px;left:6px;right:6px}
    .inf-mapa{height:260px}
    .inf-maptools .btn{flex:1 1 calc(50% - 8px);justify-content:center}
    .inf-fotos{grid-template-columns:repeat(3,1fr);gap:8px}
    .inf-enviar{flex-direction:column-reverse}
    .inf-enviar .btn,.inf-enviar .btn-lg{width:100%;min-width:0;justify-content:center;min-height:48px}
    .inf-prot{font-size:17px;padding:12px 14px}
    .inf-ok{padding:28px 16px}
  }`;
  document.head.appendChild(s);
}

// ── Tela ────────────────────────────────────────────────────────────────
function render() {
  const root = $('infRoot'); if (!root) return;
  css();
  if (st.recibo) return renderRecibo(root);
  const dHoje = hojeLocal();
  root.innerHTML = `<div class="inf-wrap">
    <div class="inf-head">
      <div><div class="inf-h1">Informes</div>
        <div class="inf-sub">Registre informações de interesse da Inteligência. O conteúdo segue direto para a área restrita e você recebe um número de protocolo.</div></div>
      <div class="inf-reg">${ic('clock', 14)} Registro: <b id="infAgora">${agora()}</b></div>
    </div>
    <div class="inf-aviso">${ic('shield', 16)}<div>Depois do envio, <b>nem você terá acesso ao conteúdo</b>. Somente agentes de inteligência autorizados leem os informes. Guarde o protocolo.</div></div>

    <div class="inf-sec">
      <div class="inf-sec-t"><span class="n">1</span>O que aconteceu</div>
      <div class="fg"><label for="infDesc">Descrição detalhada do informe <span class="inf-req">*</span></label>
        <textarea id="infDesc" rows="7" maxlength="20000" placeholder="Descreva o fato: o que foi visto ou ouvido, quem estava envolvido, como, quando e onde. Seja objetivo e não inclua opinião pessoal." oninput="INFORMES.contar()"></textarea>
        <div class="inf-cont" id="infDescCont">0 / 20.000</div></div>
      <div class="inf-g2">
        <div class="fg"><label for="infData">Data em que o fato ocorreu</label><input id="infData" type="date" max="${dHoje}"></div>
        <div class="fg"><label for="infHora">Horário aproximado</label><input id="infHora" type="time"></div>
      </div>
    </div>

    <div class="inf-sec">
      <div class="inf-sec-t"><span class="n">2</span>Indivíduos mencionados<small>Opcional · até ${MAX_INDIVIDUOS}</small></div>
      <div id="infInds"></div>
      <button type="button" class="btn btn-outline btn-sm" onclick="INFORMES.addInd()">${ic('novo', 14)} Adicionar indivíduo</button>
    </div>

    <div class="inf-sec">
      <div class="inf-sec-t"><span class="n">3</span>Local do fato</div>
      <div class="fg"><label for="infEnd">Endereço ou localização</label><input id="infEnd" maxlength="500" placeholder="Ex.: Vila São José, Setor Veredas, Incra 8"></div>
      <div class="inf-g3">
        <div class="fg"><label for="infQd">Quadra</label><input id="infQd" maxlength="60"></div>
        <div class="fg"><label for="infCj">Conjunto</label><input id="infCj" maxlength="60"></div>
        <div class="fg"><label for="infLt">Lote</label><input id="infLt" maxlength="60"></div>
      </div>
      <div class="inf-g2">
        <div class="fg"><label for="infRua">Rua</label><input id="infRua" maxlength="200"></div>
        <div class="fg"><label for="infRef">Ponto de referência</label><input id="infRef" maxlength="500" placeholder="Ex.: ao lado do mercado, portão azul"></div>
      </div>
      <label style="display:block;font-size:var(--text-xs);font-weight:600;color:var(--neutral-600);margin-bottom:6px">Marque no mapa (toque no local exato)</label>
      <div class="inf-maptools">
        <button type="button" class="btn btn-outline btn-sm" onclick="INFORMES.gps()">${ic('navegar', 14)} Usar minha localização</button>
        <button type="button" class="btn btn-outline btn-sm" onclick="INFORMES.localizar()">${ic('consultar', 14)} Localizar endereço</button>
        <button type="button" class="btn btn-ghost btn-sm" onclick="INFORMES.limparPonto()">${ic('x', 14)} Limpar marcação</button>
      </div>
      <div id="infMapa" class="inf-mapa" aria-label="Mapa para marcar o local do fato"></div>
      <div class="fg" style="margin-top:10px;margin-bottom:0"><label for="infLink">Ou cole um link do Google Maps</label><input id="infLink" placeholder="https://maps.app.goo.gl/..." onchange="INFORMES.link(this.value)"></div>
      <div id="infCoord" class="inf-coord">Nenhum ponto marcado.</div>
    </div>

    <div class="inf-sec">
      <div class="inf-sec-t"><span class="n">4</span>Fotografias e imagens<small>Opcional · até ${MAX_FOTOS} · JPG, PNG ou WEBP · ${MAX_FOTO_MB} MB cada</small></div>
      <label class="inf-drop" id="infDrop" for="infArq">${ic('camera', 22)}<b>Toque para tirar foto ou escolher imagens</b>Você confere a prévia antes de enviar</label>
      <input id="infArq" type="file" accept="image/jpeg,image/png,image/webp" multiple hidden onchange="INFORMES.fotos(this)">
      <div class="inf-fotos" id="infFotos"></div>
    </div>

    <div class="inf-sec">
      <div class="inf-sec-t"><span class="n">5</span>Informações complementares<small>Opcional</small></div>
      <div class="fg" style="margin-bottom:0"><textarea id="infComp" rows="4" maxlength="10000" placeholder="Veículos, placas, horários de movimentação, rotina observada, outras fontes que confirmam a informação."></textarea></div>
    </div>

    <div class="inf-enviar">
      <button type="button" class="btn btn-ghost" onclick="INFORMES.limpar()">Limpar formulário</button>
      <button type="button" class="btn btn-primary btn-lg" id="infBtn" onclick="INFORMES.enviar()">${ic('enviar', 16)} ENVIAR INFORME</button>
    </div>
    <div class="inf-sec inf-meus" id="infMeus"><div class="inf-sec-t" style="margin-bottom:6px">${ic('clock', 16)} Meus protocolos<small><button class="btn btn-ghost btn-sm" onclick="INFORMES.meus()">Mostrar</button></small></div>
      <div id="infMeusL" style="font-size:var(--text-xs);color:var(--neutral-500)">Só o número e a data de cada envio — o conteúdo fica restrito à Inteligência.</div></div>
  </div>`;
  if (!st.individuos.length) st.individuos.push(indVazio());
  renderInds(); renderFotos(); iniciarMapa(); relogio(); ligarArrastar();
}

function relogio() {
  clearInterval(st.relogio);
  st.relogio = setInterval(() => { const el = $('infAgora'); if (el) el.textContent = agora(); else clearInterval(st.relogio); }, 15000);
}
function contar() { const n = val('infDesc').length; const el = $('infDescCont'); if (el) el.textContent = n.toLocaleString('pt-BR') + ' / 20.000'; }

// ── Indivíduos ──────────────────────────────────────────────────────────
// Ao digitar nome ou apelido, sugere pessoas já cadastradas no SICAD
// (só o que o perfil já pode consultar; sem permissão, não sugere nada).
const indVazio = () => ({ nome: '', apelido: '', outras_ident: '', sicad_pessoa_id: null, sicad_info: '' });
const sug = { i: -1, campo: '', itens: [], ativo: -1, timer: null, seq: 0, cache: new Map() };

function renderInds() {
  const box = $('infInds'); if (!box) return;
  box.innerHTML = st.individuos.map((p, i) => `<div class="inf-ind-w" id="infIndW${i}">
    <div class="inf-ind">
      <input placeholder="Nome" maxlength="200" value="${e(p.nome)}" autocomplete="off" oninput="INFORMES.digInd(${i},'nome',this.value)" onkeydown="INFORMES.teclaInd(event)" onblur="INFORMES.fecharSug(150)" aria-label="Nome do indivíduo ${i + 1}" aria-autocomplete="list">
      <input placeholder="Apelido" maxlength="120" value="${e(p.apelido)}" autocomplete="off" oninput="INFORMES.digInd(${i},'apelido',this.value)" onkeydown="INFORMES.teclaInd(event)" onblur="INFORMES.fecharSug(150)" aria-label="Apelido do indivíduo ${i + 1}" aria-autocomplete="list">
      <input placeholder="Outras identificações (características, tatuagem, veículo)" maxlength="500" value="${e(p.outras_ident)}" oninput="INFORMES.setInd(${i},'outras_ident',this.value)" aria-label="Outras identificações do indivíduo ${i + 1}">
      <button type="button" class="inf-x" title="Remover" aria-label="Remover indivíduo ${i + 1}" onclick="INFORMES.delInd(${i})">${ic('x', 14)}</button>
    </div>
    ${p.sicad_pessoa_id ? `<div class="inf-ind-vinc">${ic('usuarios', 13)}<span>Cadastrado no SICAD${p.sicad_info ? ' · ' + e(p.sicad_info) : ''}</span><button type="button" onclick="INFORMES.desvInd(${i})">Desvincular</button></div>` : ''}
    <div class="inf-sug" id="infSug${i}" role="listbox" hidden></div>
  </div>`).join('');
}
function addInd() {
  if (st.individuos.length >= MAX_INDIVIDUOS) return toast(`Máximo de ${MAX_INDIVIDUOS} indivíduos por informe.`, 'error');
  st.individuos.push(indVazio()); renderInds();
  const ins = document.querySelectorAll('#infInds .inf-ind-w:last-child input'); if (ins[0]) ins[0].focus();
}
function setInd(i, k, v) { if (st.individuos[i]) st.individuos[i][k] = v; }
function delInd(i) { st.individuos.splice(i, 1); if (!st.individuos.length) st.individuos.push(indVazio()); renderInds(); }
function desvInd(i) { const p = st.individuos[i]; if (!p) return; p.sicad_pessoa_id = null; p.sicad_info = ''; renderInds(); }

function digInd(i, k, v) {
  const p = st.individuos[i]; if (!p) return;
  p[k] = v;
  // mudou o nome de quem estava vinculado: solta o vínculo
  if (p.sicad_pessoa_id) { p.sicad_pessoa_id = null; p.sicad_info = ''; const vc = document.querySelector(`#infIndW${i} .inf-ind-vinc`); if (vc) vc.remove(); }
  clearTimeout(sug.timer);
  const q = v.trim();
  if (q.length < 2) return fecharSug();
  sug.timer = setTimeout(() => buscarSug(i, k, q), 250);
}
async function buscarSug(i, k, q) {
  const meu = ++sug.seq;
  let itens = sug.cache.get(q.toLowerCase());
  if (!itens) {
    itens = [];
    const t = q.replace(/[(),*%]/g, ' ').trim(); if (!t) return;
    const n = encodeURIComponent(t);
    const qs = `select=id,nome,apelido,bairro,quadra&or=(nome.ilike.*${n}*,apelido.ilike.*${n}*)&order=nome.asc&limit=8`;
    try { itens = await sbFetch('GET', 'sicad_pessoas_lista', null, qs) || []; }
    catch (_) { try { itens = await sbFetch('GET', 'sicad_pessoas', null, qs) || []; } catch (__) { itens = []; } }
    sug.cache.set(q.toLowerCase(), itens);
  }
  if (meu !== sug.seq) return; // chegou resposta de uma busca antiga
  sug.i = i; sug.campo = k; sug.itens = itens; sug.ativo = -1;
  desenharSug();
}
function desenharSug() {
  document.querySelectorAll('.inf-sug').forEach(el => { el.hidden = true; el.innerHTML = ''; });
  const box = $('infSug' + sug.i); if (!box || !sug.itens.length) return;
  box.innerHTML = '<div class="inf-sug-t">Já cadastrados no SICAD</div>' + sug.itens.map((p, j) => {
    const det = [p.apelido && '"' + p.apelido + '"', p.quadra && 'Qd ' + p.quadra, p.bairro].filter(Boolean).map(e).join(' · ');
    return `<button type="button" role="option" class="inf-sug-i${j === sug.ativo ? ' on' : ''}" onmousedown="event.preventDefault()" onclick="INFORMES.escolherSug(${j})">
      <b>${e(p.nome || '(sem nome)')}</b>${det ? `<span>${det}</span>` : ''}</button>`;
  }).join('') + '<div class="inf-sug-f">Não é nenhum destes? Continue digitando normalmente.</div>';
  box.hidden = false;
}
function teclaInd(ev) {
  if (ev.key === 'Escape') return fecharSug();
  const box = $('infSug' + sug.i);
  if (!box || box.hidden || !sug.itens.length) return;
  if (ev.key === 'ArrowDown') { ev.preventDefault(); sug.ativo = (sug.ativo + 1) % sug.itens.length; desenharSug(); }
  else if (ev.key === 'ArrowUp') { ev.preventDefault(); sug.ativo = (sug.ativo - 1 + sug.itens.length) % sug.itens.length; desenharSug(); }
  else if (ev.key === 'Enter' && sug.ativo >= 0) { ev.preventDefault(); escolherSug(sug.ativo); }
}
function escolherSug(j) {
  const s = sug.itens[j], p = st.individuos[sug.i]; if (!s || !p) return;
  p.nome = s.nome || p.nome;
  p.apelido = s.apelido || p.apelido;
  p.sicad_pessoa_id = String(s.id);
  p.sicad_info = [s.quadra && 'Qd ' + s.quadra, s.bairro].filter(Boolean).join(' · ');
  const i = sug.i; fecharSug(); renderInds();
  const ins = document.querySelectorAll(`#infIndW${i} input`); if (ins[2]) ins[2].focus();
}
function fecharSug(atraso) {
  const f = () => { clearTimeout(sug.timer); sug.seq++; document.querySelectorAll('.inf-sug').forEach(el => { el.hidden = true; el.innerHTML = ''; }); sug.itens = []; sug.ativo = -1; };
  if (atraso) setTimeout(f, atraso); else f();
}

// ── Mapa ────────────────────────────────────────────────────────────────
function iniciarMapa() {
  const el = $('infMapa'); if (!el) return;
  if (typeof L === 'undefined') { el.innerHTML = '<div style="padding:20px;color:var(--neutral-500)">Mapa indisponível sem internet. Preencha o endereço.</div>'; return; }
  if (st.mapa) { try { st.mapa.remove(); } catch (_) {} st.mapa = null; st.marcador = null; }
  const ruas = L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '© OpenStreetMap' });
  const sat = L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', { maxNativeZoom: 17, maxZoom: 20, attribution: 'Esri' });
  st.mapa = L.map(el, { center: st.lat != null ? [st.lat, st.lng] : CENTRO, zoom: st.lat != null ? 17 : 14, layers: [ruas] });
  L.control.layers({ Ruas: ruas, 'Satélite': sat }, null, { position: 'topright' }).addTo(st.mapa);
  st.mapa.on('click', ev => marcar(ev.latlng.lat, ev.latlng.lng, false));
  if (st.lat != null) marcar(st.lat, st.lng, true);
  setTimeout(() => st.mapa && st.mapa.invalidateSize(), 120);
}
function marcar(lat, lng, centralizar) {
  st.lat = +(+lat).toFixed(6); st.lng = +(+lng).toFixed(6);
  if (st.mapa) {
    if (!st.marcador) {
      st.marcador = L.marker([st.lat, st.lng], { draggable: true }).addTo(st.mapa);
      st.marcador.on('dragend', ev => { const p = ev.target.getLatLng(); marcar(p.lat, p.lng, false); });
    } else st.marcador.setLatLng([st.lat, st.lng]);
    if (centralizar) st.mapa.setView([st.lat, st.lng], Math.max(st.mapa.getZoom(), 17), { animate: false });
  }
  const c = $('infCoord'); if (c) { c.className = 'inf-coord ok'; c.textContent = `Ponto marcado: ${st.lat}, ${st.lng} (arraste o marcador para ajustar)`; }
}
function limparPonto() {
  st.lat = st.lng = null;
  if (st.marcador && st.mapa) { st.mapa.removeLayer(st.marcador); st.marcador = null; }
  const c = $('infCoord'); if (c) { c.className = 'inf-coord'; c.textContent = 'Nenhum ponto marcado.'; }
}
function gps() {
  if (!navigator.geolocation) return toast('Este aparelho não fornece localização.', 'error');
  toast('Obtendo localização...', 'info');
  navigator.geolocation.getCurrentPosition(
    p => { marcar(p.coords.latitude, p.coords.longitude, true); toast(`Localização obtida (precisão de ${Math.round(p.coords.accuracy)} m).`, 'success'); },
    err => toast(err.code === 1 ? 'Permissão de localização negada no aparelho.' : 'Não foi possível obter a localização.', 'error'),
    { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 });
}
async function localizar() {
  const partes = [val('infRua'), val('infQd') && 'Quadra ' + val('infQd'), val('infCj') && 'Conjunto ' + val('infCj'), val('infEnd')].filter(Boolean).join(', ');
  if (!partes) return toast('Preencha o endereço, a quadra ou a rua para localizar.', 'error');
  if (typeof geocodeAddress !== 'function') return toast('Localização por endereço indisponível.', 'error');
  showOv('LOCALIZANDO ENDEREÇO...');
  try {
    const g = await geocodeAddress(partes);
    if (g && g.lat != null) { marcar(g.lat, g.lng, true); toast('Endereço localizado. Confira e ajuste o marcador se preciso.', 'success'); }
    else toast('Endereço não encontrado. Marque o ponto tocando no mapa.', 'error');
  } finally { hideOv(); }
}
function link(txt) {
  txt = (txt || '').trim(); if (!txt) return;
  let g = null;
  const m = txt.match(/@(-?\d+\.\d+),(-?\d+\.\d+)/) || txt.match(/[?&](?:q|query|ll)=(-?\d+\.\d+)\s*,\s*(-?\d+\.\d+)/) || txt.match(/!3d(-?\d+\.\d+)!4d(-?\d+\.\d+)/) || txt.match(/^\s*(-?\d{1,2}\.\d+)\s*,\s*(-?\d{1,3}\.\d+)\s*$/);
  if (m) g = { lat: +m[1], lng: +m[2] };
  else if (typeof c3ParseGmaps === 'function') g = c3ParseGmaps(txt);
  if (g && g.lat != null && Math.abs(g.lat) <= 90 && Math.abs(g.lng) <= 180) { marcar(g.lat, g.lng, true); toast('Ponto lido do link.', 'success'); }
  else toast('Não encontrei coordenadas neste link. Links curtos (maps.app.goo.gl) precisam ser abertos e copiados do navegador.', 'error');
}

// ── Fotografias ─────────────────────────────────────────────────────────
function ligarArrastar() {
  const d = $('infDrop'); if (!d) return;
  ['dragenter', 'dragover'].forEach(t => d.addEventListener(t, ev => { ev.preventDefault(); d.classList.add('on'); }));
  ['dragleave', 'drop'].forEach(t => d.addEventListener(t, ev => { ev.preventDefault(); d.classList.remove('on'); }));
  d.addEventListener('drop', ev => adicionarArquivos([...(ev.dataTransfer.files || [])]));
}
function fotos(input) { adicionarArquivos([...(input.files || [])]); input.value = ''; }
function adicionarArquivos(lista) {
  const recusados = [];
  for (const f of lista) {
    if (st.fotos.length >= MAX_FOTOS) { recusados.push(`${f.name}: limite de ${MAX_FOTOS} fotos`); continue; }
    if (!TIPOS_FOTO.includes(f.type)) { recusados.push(`${f.name}: formato não aceito (use JPG, PNG ou WEBP)`); continue; }
    if (f.size > MAX_FOTO_MB * 1048576) { recusados.push(`${f.name}: acima de ${MAX_FOTO_MB} MB`); continue; }
    if (st.fotos.some(x => x.file.name === f.name && x.file.size === f.size)) continue;
    st.fotos.push({ file: f, url: URL.createObjectURL(f) });
  }
  renderFotos();
  if (recusados.length) toast(recusados.slice(0, 3).join(' · '), 'error');
}
function renderFotos() {
  const box = $('infFotos'); if (!box) return;
  box.innerHTML = st.fotos.map((f, i) => `<div class="inf-foto"><img src="${f.url}" alt="Prévia ${i + 1}"><span>${e(f.file.name)} · ${tam(f.file.size)}</span><button type="button" title="Remover foto" onclick="INFORMES.delFoto(${i})">${ic('x', 14)}</button></div>`).join('');
}
function delFoto(i) { const f = st.fotos[i]; if (f) URL.revokeObjectURL(f.url); st.fotos.splice(i, 1); renderFotos(); }

async function sha256(file) {
  try { const h = await crypto.subtle.digest('SHA-256', await file.arrayBuffer()); return [...new Uint8Array(h)].map(b => b.toString(16).padStart(2, '0')).join(''); }
  catch (_) { return null; }
}

// ── Envio ───────────────────────────────────────────────────────────────
function temConteudo() {
  return val('infDesc') || val('infComp') || st.fotos.length || st.lat != null || st.individuos.some(p => p.nome || p.apelido || p.outras_ident);
}
async function enviar() {
  if (st.enviando) return;
  const descricao = val('infDesc');
  if (descricao.length < 10) { toast('Descreva o informe com pelo menos 10 caracteres.', 'error'); $('infDesc') && $('infDesc').focus(); return; }
  const data = val('infData'), hora = val('infHora');
  if (data && data > hojeLocal()) return toast('A data do fato não pode estar no futuro.', 'error');
  const individuos = st.individuos.map(p => ({ nome: (p.nome || '').trim(), apelido: (p.apelido || '').trim(), outras_ident: (p.outras_ident || '').trim(), sicad_pessoa_id: p.sicad_pessoa_id || null }))
    .filter(p => p.nome || p.apelido || p.outras_ident);
  const payload = { descricao, fato_data: data || null, fato_hora: hora || null,
    endereco: val('infEnd'), quadra: val('infQd'), conjunto: val('infCj'), lote: val('infLt'), rua: val('infRua'), ponto_referencia: val('infRef'),
    lat: st.lat, lng: st.lng, complementares: val('infComp'), individuos };
  if (!confirm('Confirma o envio? Depois de enviado, o conteúdo não poderá ser consultado nem alterado por você.')) return;

  st.enviando = true; const btn = $('infBtn'); if (btn) btn.disabled = true;
  showOv('ENVIANDO INFORME...');
  let r;
  try {
    r = await sbFetch('POST', 'rpc/inf_registrar_informe', { p: payload });
  } catch (err) {
    hideOv(); st.enviando = false; if (btn) btn.disabled = false;
    const m = /inf_registrar_informe|PGRST202|schema cache/i.test(err.message) ? 'Módulo Informes ainda não ativado no banco (migration v24).' : err.message;
    return toast('Informe NÃO enviado: ' + m, 'error');
  }
  // Fotos: o informe já está registrado; falha numa foto não perde o informe
  let enviadas = 0; const falhas = [];
  for (let i = 0; i < st.fotos.length; i++) {
    const f = st.fotos[i].file;
    showOv(`ENVIANDO FOTO ${i + 1} DE ${st.fotos.length}...`);
    try {
      const ext = ({ 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' })[f.type] || 'jpg';
      const path = `envio/${r.id}/${crypto.randomUUID()}.${ext}`;
      const up = await supabase.storage.from(BUCKET).upload(path, f, { contentType: f.type, upsert: false });
      if (up.error) throw new Error(up.error.message);
      await sbFetch('POST', 'rpc/inf_anexar_envio', { p_informe: r.id, p_path: path, p_nome: f.name, p_mime: f.type, p_tamanho: f.size, p_sha: await sha256(f) });
      enviadas++;
    } catch (err) { falhas.push(`${f.name}: ${err.message}`); }
  }
  hideOv();
  try { logAudit('informe_registrado', 'inf_informes', r.id, { protocolo: r.protocolo, fotos: enviadas, fotos_falha: falhas.length }); } catch (_) {}
  st.fotos.forEach(x => URL.revokeObjectURL(x.url));
  st.recibo = { protocolo: r.protocolo, registrado_em: r.registrado_em, enviadas, total: st.fotos.length, falhas };
  st.fotos = []; st.individuos = []; st.lat = st.lng = null; st.enviando = false;
  render();
  window.scrollTo && window.scrollTo(0, 0);
}

function renderRecibo(root) {
  const r = st.recibo;
  const fotosTxt = r.total ? `<div style="margin-top:6px;font-size:var(--text-sm);color:${r.falhas.length ? 'var(--warning)' : 'var(--neutral-600)'}">${r.enviadas} de ${r.total} fotografia(s) anexada(s).</div>` : '';
  root.innerHTML = `<div class="inf-wrap"><div class="inf-ok">
    <div class="inf-ok-ic">${ic('check', 30)}</div>
    <h2>Informe registrado com sucesso</h2>
    <div style="font-size:var(--text-sm);color:var(--neutral-500)">Encaminhado à área restrita da Inteligência em ${e(new Date(r.registrado_em).toLocaleString('pt-BR'))}.</div>
    <div class="inf-prot" id="infProt">${e(r.protocolo)}<button type="button" title="Copiar protocolo" onclick="INFORMES.copiar()">${ic('pesquisa', 18)}</button></div>
    <div style="font-size:var(--text-xs);color:var(--neutral-500)">Número de protocolo — anote ou copie.</div>
    ${fotosTxt}
    ${r.falhas.length ? `<div class="inf-aviso" style="margin:16px auto 0;max-width:560px;text-align:left">${ic('alerta', 16)}<div>Algumas fotos não foram anexadas (${r.falhas.length}). O informe está registrado; se as imagens forem importantes, cite o protocolo <b>${e(r.protocolo)}</b> a um agente de inteligência.<br><small>${r.falhas.slice(0, 3).map(e).join('<br>')}</small></div></div>` : ''}
    <div style="display:flex;gap:10px;justify-content:center;margin-top:24px;flex-wrap:wrap">
      <button class="btn btn-primary" onclick="INFORMES.novo()">${ic('novo', 16)} Registrar novo informe</button>
      <button class="btn btn-outline" onclick="go(typeof rotaInicialPerfil==='function'?rotaInicialPerfil():'dashboard')">Voltar ao início</button>
    </div></div></div>`;
}
function copiar() {
  const p = st.recibo && st.recibo.protocolo; if (!p) return;
  (navigator.clipboard ? navigator.clipboard.writeText(p) : Promise.reject()).then(() => toast('Protocolo copiado.', 'success'), () => toast('Protocolo: ' + p, 'info'));
}
function novo() { st.recibo = null; render(); }
function limpar() {
  if (temConteudo() && !confirm('Apagar tudo o que foi preenchido?')) return;
  st.fotos.forEach(x => URL.revokeObjectURL(x.url));
  st.fotos = []; st.individuos = []; st.lat = st.lng = null; render();
}
async function meus() {
  const el = $('infMeusL'); if (!el) return;
  el.textContent = 'Carregando...';
  try {
    const l = await sbFetch('POST', 'rpc/inf_meus_protocolos', {});
    el.innerHTML = l.length ? `<table>${l.map(x => `<tr><td>${e(x.protocolo)}</td><td>${e(new Date(x.registrado_em).toLocaleString('pt-BR'))}</td></tr>`).join('')}</table>` : 'Nenhum informe enviado por você.';
  } catch (err) { el.textContent = 'Não foi possível carregar: ' + err.message; }
}

function abrir() {
  if (!CU) return;
  if (st.recibo || !$('infDesc')) render();
  else setTimeout(() => st.mapa && st.mapa.invalidateSize(), 120);
}

window.INFORMES = { abrir, render, contar, addInd, setInd, delInd, desvInd, digInd, teclaInd, escolherSug, fecharSug, gps, localizar, link, limparPonto, fotos, delFoto, enviar, copiar, novo, limpar, meus, _st: st, _temConteudo: temConteudo };
})();
