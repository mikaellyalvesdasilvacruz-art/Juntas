'use strict';
/* Juntas — controle financeiro e transparência para um casal.
   Tudo fica neste aparelho (localStorage). Nenhuma chamada de rede. */
(() => {
const KEY = 'juntas-v1', SKEY = 'juntas-sessao';
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]);
const brl = v => (Number(v) || 0).toLocaleString('pt-BR', {style:'currency', currency:'BRL'});
const parseBRL = s => { s = String(s ?? '').replace(/[^\d,.-]/g, ''); if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.'); else if (/^-?\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, ''); const n = parseFloat(s); return isFinite(n) ? Math.round(n * 100) / 100 : 0; };
const pad = n => String(n).padStart(2, '0');
const iso = d => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
const todayISO = () => iso(new Date());
const toDate = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
const br = s => s ? s.split('-').reverse().join('/') : '—';
const addDays = (s, n) => { const d = toDate(s); d.setDate(d.getDate() + n); return iso(d); };
const addMonths = (s, n) => { const d = toDate(s), day = d.getDate(); d.setDate(1); d.setMonth(d.getMonth() + n); d.setDate(Math.min(day, new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate())); return iso(d); };
const diff = s => Math.round((toDate(s) - toDate(todayISO())) / 864e5);
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const semana = s => toDate(s).toLocaleDateString('pt-BR', {weekday:'long'});
const hora = ts => new Date(ts).toLocaleTimeString('pt-BR', {hour:'2-digit', minute:'2-digit'});
const dataHora = ts => br(iso(new Date(ts))) + ' às ' + hora(ts);
const TIPOS = {agiota:'Agiota', app:'Aplicativo', conhecido:'Conhecido'};
const NOMES = {ed: '⟨A⟩', ac: '⟨B⟩'};

/* ---------- nomes (digitados no primeiro acesso, nunca no código) ---------- */
const nomeDe = k => (D && D.nomes && D.nomes[k]) || (k === 'ed' ? 'Pessoa 1' : 'Pessoa 2');
const nmT = s => String(s).replaceAll('⟨A⟩', nomeDe('ed')).replaceAll('⟨B⟩', nomeDe('ac'));
const nmH = s => String(s).replaceAll('⟨A⟩', esc(nomeDe('ed'))).replaceAll('⟨B⟩', esc(nomeDe('ac')));

/* ---------- dados ---------- */
let D = null, me = null, view = 'dividas', filtro = 'todas';
function load() { try { D = JSON.parse(localStorage.getItem(KEY) || 'null'); } catch (e) { D = null; } migrar(); }
function migrar() { if (!D) return; D.orcamento ||= {rendas: [], fixas: []}; D.pessoal ||= {semanal: 0, semanas: {}}; D.eventos ||= []; D.apertos ||= []; D.lido ||= {}; D.checkins ||= []; D.tratamento ||= {consultas: [], compartilhar: 'contagem'}; D.progresso ||= {inicio: null}; D.lembretes ||= []; D.apagados ||= {}; D.apertos.forEach(a => a.id ||= 'ap' + a.at); snap(); }
const COLS = {dividas: () => D.dividas, rendas: () => D.orcamento.rendas, fixas: () => D.orcamento.fixas, lembretes: () => D.lembretes, eventos: () => D.eventos};
let SNAP = {};
const semEm = x => { const {em, ...o} = x; return JSON.stringify(o); };
function snap() { SNAP = {}; if (D) for (const [c, f] of Object.entries(COLS)) for (const x of f()) SNAP[c + ':' + x.id] = semEm(x); }
function carimbar() { // marca a hora de cada mudança, para juntar os dois celulares sem perder nada
  const t = Date.now(), vistos = new Set(); D.apagados ||= {};
  for (const [c, f] of Object.entries(COLS)) for (const x of f()) { x.id ||= uid(); const k = c + ':' + x.id; vistos.add(k); if (SNAP[k] !== semEm(x)) x.em = t; }
  for (const k in SNAP) if (!vistos.has(k) && !k.startsWith('eventos:')) D.apagados[k] = t;
  snap();
}
function save() { if (D) carimbar(); try { localStorage.setItem(KEY, JSON.stringify(D)); } catch (e) { toast('Não consegui salvar neste aparelho. Exporte um backup.'); } }

function parcelas(valor, datas) { return datas.map(date => ({id: uid(), date, valor, pago: false, pagoEm: null})); }
function lerIniciais(x) { // lista inicial de dívidas, carregada de um arquivo que fica só com vocês
  if (!x || x.tipo !== 'juntas-dados-iniciais' || !Array.isArray(x.dividas)) throw new Error('formato');
  const ok = t => ['agiota', 'app', 'conhecido'].includes(t);
  return x.dividas.filter(d => d && d.credor && ok(d.tipo)).map(d => ({
    id: uid(), credor: String(d.credor).slice(0, 40), tipo: d.tipo, modelo: ['parcelas', 'juros', 'definir'].includes(d.modelo) ? d.modelo : 'definir',
    parcelas: (d.parcelas || []).filter(p => /^\d{4}-\d{2}-\d{2}$/.test(p.date)).map(p => ({id: uid(), date: p.date, valor: Number(p.valor) || 0, pago: !!p.pago, pagoEm: p.pagoEm || null})),
    capital: Number(d.capital) || 0, jurosMes: Number(d.jurosMes) || 0, diaJuros: Number(d.diaJuros) || 1, inicioJuros: d.inicioJuros || todayISO().slice(0, 8) + '01', jurosPagos: d.jurosPagos || {},
    nota: String(d.nota || '').slice(0, 300), criadaEm: Date.now(), inicial: true}));
}

/* ---------- senha (hash local, nunca em texto) ---------- */
async function hash(pw, salt) {
  const data = new TextEncoder().encode(salt + '|' + pw);
  if (crypto.subtle) { const h = await crypto.subtle.digest('SHA-256', data); return [...new Uint8Array(h)].map(b => b.toString(16).padStart(2, '0')).join(''); }
  let h = 5381; for (const b of data) h = ((h << 5) + h + b) >>> 0; return 'f' + h.toString(16);
}

/* ---------- cálculos ---------- */
function jurosOcorrencias(dv) { // juros mensais desde o início até ~60 dias à frente
  const out = []; if (dv.modelo !== 'juros') return out;
  const limite = addDays(todayISO(), 60), m0 = dv.inicioJuros.slice(0, 8) + '01';
  for (let i = 0; i < 48; i++) {
    const m = addMonths(m0, i), last = toDate(addMonths(m, 1)); last.setDate(0);
    const s = m.slice(0, 8) + pad(Math.min(dv.diaJuros, last.getDate()));
    if (s < dv.inicioJuros) continue; if (s > limite) break;
    const k = s.slice(0, 7), p = dv.jurosPagos[k];
    out.push({k, date: s, valor: p ? p.valor : dv.jurosMes, pago: !!p, pagoEm: p ? p.pagoEm : null});
  }
  return out;
}
function itens(dv) { // tudo que tem data nessa dívida
  if (dv.modelo === 'parcelas') return dv.parcelas.map(p => ({...p, ref: p.id, kind: 'parcela'}));
  if (dv.modelo === 'juros') return jurosOcorrencias(dv).map(o => ({...o, ref: o.k, kind: 'juros'}));
  return [];
}
const pagoDe = dv => dv.modelo === 'parcelas' ? dv.parcelas.filter(p => p.pago).reduce((t, p) => t + p.valor, 0) : dv.modelo === 'juros' ? Object.values(dv.jurosPagos).reduce((t, p) => t + p.valor, 0) : 0;
function falta(dv) { return dv.modelo === 'parcelas' ? dv.parcelas.filter(p => !p.pago).reduce((s, p) => s + p.valor, 0) : dv.capital; }
function original(dv) { return dv.modelo === 'parcelas' ? dv.parcelas.reduce((s, p) => s + p.valor, 0) : dv.capital; }
function proximo(dv) { return itens(dv).filter(i => !i.pago).sort((a, b) => a.date.localeCompare(b.date))[0] || null; }
function status(dv) {
  if (dv.modelo === 'parcelas' && dv.parcelas.length && dv.parcelas.every(p => p.pago)) return 'pago';
  return itens(dv).some(i => !i.pago && diff(i.date) < 0) ? 'atrasado' : 'pendente';
}
const stTxt = {pendente: 'Pendente', pago: 'Pago', atrasado: 'Atrasado'};
function todos() { const out = []; for (const dv of D.dividas) for (const i of itens(dv)) out.push({...i, dv}); return out.sort((a, b) => a.date.localeCompare(b.date)); }
function totais() {
  let devido = 0, pago = 0; for (const dv of D.dividas) { devido += falta(dv); pago += pagoDe(dv); }
  const prox = todos().filter(i => !i.pago && diff(i.date) <= 30);
  return {devido, pago, prox30: prox.reduce((s, i) => s + i.valor, 0), atrasados: prox.filter(i => diff(i.date) < 0).length};
}

/* ---------- avisos para a ⟨B⟩ ---------- */
function evento(tipo, texto) { D.eventos.unshift({id: uid(), at: Date.now(), tipo, texto, por: me}); D.eventos = D.eventos.slice(0, 300); }
const naoLidos = () => D.eventos.filter(e => e.at > (D.lido[me] || 0) && e.por !== me).length;
const pausaAtiva = () => { const a = D.apertos[0]; return a && Date.now() < a.at + 48 * 3600e3 ? a : null; };

/* ---------- login ---------- */
let quem = 'ed';
function telaLogin(primeira) {
  $('#app').innerHTML = nmH(`<div class="login"><div class="box">
   <div class="logo"><svg width="36" height="36" viewBox="0 0 36 36"><circle cx="14" cy="18" r="9" fill="none" stroke="#e2694f" stroke-width="3"/><circle cx="22" cy="18" r="9" fill="none" stroke="#fff" stroke-width="3"/></svg></div>
   <h1 class="hello">${primeira ? 'Bem-vindas ao Juntas' : 'Que bom te ver'}</h1>
   <p class="sub">${primeira ? 'Antes de começar, criem uma senha para cada uma. Os dados ficam só neste aparelho.' : D.modo === 'ac' ? 'Este é o celular da ⟨B⟩.' : 'Quem está entrando?'}</p>
   <form id="lf">
   ${primeira ? `<div class="two"><div><label for="na">Primeira pessoa</label><input id="na" maxlength="20" required autocomplete="off"></div><div><label for="pm">Senha</label><input id="pm" type="password" autocomplete="new-password" minlength="4" required></div></div>
     <div class="two"><div><label for="nb">Segunda pessoa</label><input id="nb" maxlength="20" required autocomplete="off"></div><div><label for="pj">Senha</label><input id="pj" type="password" autocomplete="new-password" minlength="4" required></div></div>
     <p class="lbl">As duas editam o que é compartilhado. Quantia pessoal, check-in e tratamento são só da primeira.</p>`
   : D.modo === 'ac' ? `<input type="hidden" id="soac"><label for="pw">Senha da ⟨B⟩</label><input id="pw" type="password" autocomplete="current-password" required>` : `<div class="who"><button type="button" data-q="ed" aria-pressed="${quem === 'ed'}">⟨A⟩</button><button type="button" data-q="ac" aria-pressed="${quem === 'ac'}">⟨B⟩</button></div>
     <label for="pw">Senha</label><input id="pw" type="password" autocomplete="current-password" required>`}
   <div class="err" id="err"></div>
   <button class="btn pri wide">${primeira ? 'Criar e começar' : 'Entrar'}</button></form>
   ${primeira ? `<div class="pac"><p class="lbl">O Juntas já está no celular da outra pessoa? Abra o arquivo que ela mandou (⋯ → Enviar).</p><button type="button" class="btn wide" id="abrirpac">Abrir pacote recebido</button><button type="button" class="btn wide ghost" style="margin-top:8px" data-act="colar">Colar texto recebido</button><input type="file" id="pac" accept=".txt,.json,text/plain,application/json" class="hide"></div>` : ''}</div></div>`);
  if (primeira) { $('#abrirpac').onclick = () => $('#pac').click(); $('#pac').onchange = async () => { const f = $('#pac').files[0]; if (!f) return; try { D = null; receberPacote(lerTexto(await f.text())); telaLogin(false); $('#pw').focus(); } catch (e) { $('#err').textContent = 'Esse arquivo não é o que veio da outra pessoa. Peça para ela gerar de novo em ⋯ → Enviar.'; } }; }
  if (D && D.modo === 'ac') quem = 'ac';
  document.querySelectorAll('[data-q]').forEach(b => b.onclick = () => { quem = b.dataset.q; telaLogin(false); $('#pw').focus(); });
  $('#lf').onsubmit = async e => {
    e.preventDefault();
    if (primeira) {
      const pm = $('#pm').value, pj = $('#pj').value;
      if (pm.length < 4 || pj.length < 4) { $('#err').textContent = 'Use pelo menos 4 caracteres.'; return; }
      const sm = uid(), sj = uid();
      D = {versao: 1, nomes: {ed: $('#na').value.trim() || 'Pessoa 1', ac: $('#nb').value.trim() || 'Pessoa 2'}, usuarios: {ed: {salt: sm, hash: await hash(pm, sm)}, ac: {salt: sj, hash: await hash(pj, sj)}}, dividas: [], eventos: [], apertos: [], lido: {}, criadoEm: Date.now()}; migrar();
      save(); telaInicial();
    } else {
      const u = D.usuarios[quem];
      if (u && await hash($('#pw').value, u.salt) === u.hash) entrar(quem); else $('#err').textContent = 'Senha não confere. Tente de novo com calma.';
    }
  };
}
function telaInicial() {
  $('#app').innerHTML = nmH(`<div class="login"><div class="box"><h1 class="hello">Senhas criadas</h1>
   <p class="sub">Agora, a lista de dívidas. Ela fica num arquivo separado, guardado só com vocês, para não ir junto com o site.</p>
   <div style="display:grid;gap:10px;margin-top:18px"><button class="btn pri wide" id="carregar">Carregar lista inicial de dívidas</button><input type="file" id="ini" accept=".txt,.json,text/plain,application/json" class="hide">
   <button class="btn wide" id="vazio">Começar sem dívidas cadastradas</button></div><div class="err" id="err"></div></div></div>`);
  $('#carregar').onclick = () => $('#ini').click();
  $('#ini').onchange = async () => {
    const f = $('#ini').files[0]; if (!f) return;
    try { const x = JSON.parse(await f.text()); if (x && x.tipo === 'juntas-pacote') { $('#err').textContent = 'Esse arquivo é para juntar os celulares. Use ⋯ → Receber, depois de entrar.'; return; }
      if (x && Array.isArray(x.dividas) && x.usuarios) { $('#err').textContent = 'Esse arquivo é um backup completo. Use “Importar backup” no menu depois de entrar.'; return; }
      D.dividas = lerIniciais(x); save(); entrar('ed'); toast(D.dividas.length + ' dívidas carregadas. Agora é um passo de cada vez.'); }
    catch (e) { $('#err').textContent = 'Não consegui ler esse arquivo. Confira se é o juntas-dados-iniciais.json.'; }
  };
  $('#vazio').onclick = () => entrar('ed');
}
function entrar(u) { me = u; $('#toast').classList.remove('on'); try { sessionStorage.setItem(SKEY, u); } catch (e) {} view = 'dividas'; render(); lembretesSistema(); }
function sair() { me = null; try { sessionStorage.removeItem(SKEY); } catch (e) {} fechar(); telaLogin(false); }

/* ---------- telas ---------- */
const edita = () => !!me; // as duas editam o que é compartilhado
const eu = () => me === 'ed'; // o que é só da ⟨A⟩: quantia pessoal, check-in, tratamento, pausa
function lembretes() {
  const l = todos().filter(i => !i.pago && diff(i.date) >= 0 && diff(i.date) <= 3);
  const cs = eu() ? consultas().filter(c => c.status === 'marcada' && [0, 1].includes(diff(c.date))) : [];
  const lh = D.lembretes.filter(x => visivel(x) && !x.feito && x.data && diff(x.data) <= 0);
  const m0 = todayISO().slice(0, 7), cf = edita() ? D.orcamento.fixas.filter(x => x.dia && !(x.pagos && x.pagos[m0])).map(x => ({x, n: diff(m0 + '-' + pad(Math.min(x.dia, new Date(+m0.slice(0, 4), +m0.slice(5), 0).getDate())))})).filter(o => o.n >= 0 && o.n <= 3) : [];
  const extraC = cf.map(o => `<li>${o.n === 0 ? '<b>Hoje</b>' : o.n === 1 ? 'Amanhã' : 'Em ' + o.n + ' dias'}: ${esc(o.x.nome)} · <span class="num">${brl(o.x.valor)}</span></li>`).join('');
  const extra = extraC + (lh.length ? `<li><button class="lnk" data-v2="lembretes">${lh.length === 1 ? '1 lembrete' : lh.length + ' lembretes'} para hoje</button></li>` : '');
  if (!l.length && !cs.length) return extra ? `<div class="remind"><b>Para hoje</b><ul>${extra}</ul></div>` : '';
  if (!l.length) return `<div class="remind"><b>Cuidado com você</b><ul>${cs.map(c => `<li>${esc(cTxt(c))}</li>`).join('')}${extra}</ul></div>`;
  return `<div class="remind"><b>Lembrete com carinho</b><ul>${l.map(i => `<li>${diff(i.date) === 0 ? '<b>Hoje</b>' : diff(i.date) === 1 ? 'Amanhã' : 'Em ' + diff(i.date) + ' dias'}: ${esc(i.dv.credor)} · <span class="num">${brl(i.valor)}</span></li>`).join('')}${cs.map(c => `<li>${esc(cTxt(c))}</li>`).join('')}${extra}</ul></div>`;
}
function bannerPausa() {
  const a = pausaAtiva(); if (!a) return '';
  const h = Math.max(1, Math.ceil((a.at + 48 * 3600e3 - Date.now()) / 3600e3));
  return eu()
    ? `<div class="pause">Você está numa <b>pausa de 48 horas</b> desde ${esc(dataHora(a.at))}. Faltam cerca de ${h} h. Você não precisa decidir nada agora.</div>`
    : `<div class="pause">A ⟨A⟩ apertou <b>“Estou apertada”</b> em ${esc(dataHora(a.at))} e está numa pausa de 48 horas. Uma mensagem de apoio pode fazer diferença.</div>`;
}
function cabecalho(t, s) {
  const nl = naoLidos();
  return `<div class="top"><div><h1 class="hello">${t}</h1>${s ? `<p class="sub">${s}</p>` : ''}</div><div class="tb"><button class="ib bell" data-v="avisos" aria-label="Avisos${nl ? ', ' + nl + ' novos' : ''}"><svg viewBox="0 0 24 24"><path d="M6 16V11a6 6 0 0112 0v5l2 2H4zM10 20h4"/></svg>${nl ? `<span class="badge">${nl}</span>` : ''}</button><button class="ib" data-act="menu" aria-label="Mais opções">⋯</button></div></div>`;
}
function telaDividas() {
  const t = totais(), pct = t.pago + t.devido ? t.pago / (t.pago + t.devido) * 100 : 0;
  const lista = D.dividas.filter(dv => filtro === 'todas' || dv.tipo === filtro);
  const ordem = {atrasado: 0, pendente: 1, pago: 2};
  lista.sort((a, b) => ordem[status(a)] - ordem[status(b)] || ((proximo(a)?.date || '9') .localeCompare(proximo(b)?.date || '9')));
  return cabecalho(`Oi, ${NOMES[me]}`, 'Um passo de cada vez. Aqui está o mapa.') + segDiv() + bannerPausa() + lembretes() +
  `<div class="card hero"><div class="lbl">Total que falta</div><div class="big num">${brl(t.devido)}</div>
   <div class="bar" role="img" aria-label="${Math.round(pct)}% pago"><i style="width:${pct}%"></i></div>
   <div class="lbl">${pct >= 1 ? Math.round(pct) + '% do caminho já percorrido' : 'O caminho começa no primeiro pagamento. Vocês já deram o passo de organizar.'}</div>
   <div class="stats"><div><span class="lbl">Já pago</span><b class="num">${brl(t.pago)}</b></div><div><span class="lbl">Próx. 30 dias</span><b class="num">${brl(t.prox30)}</b></div><div><span class="lbl">Dívidas</span><b>${D.dividas.filter(d => status(d) !== 'pago').length} abertas</b></div></div>
   ${t.atrasados ? `<p class="lbl" style="margin:10px 0 0">Inclui ${t.atrasados} ${t.atrasados > 1 ? 'vencimentos que passaram' : 'vencimento que passou'}. Dá para conversar e reorganizar.</p>` : ''}</div>
  <div class="chips">${[['todas', 'Todas'], ['agiota', 'Agiotas'], ['app', 'Aplicativos'], ['conhecido', 'Conhecidos']].map(([k, l]) => `<button data-f="${k}" aria-pressed="${filtro === k}">${l}</button>`).join('')}</div>
  ${lista.map(cartao).join('') || '<div class="empty">Nenhuma dívida nesta categoria.</div>'}`;
}
function cartao(dv) {
  const st = status(dv), px = proximo(dv), o = original(dv), f = falta(dv), pg = dv.modelo === 'parcelas' ? o - f : 0, pct = o ? pg / o * 100 : 0;
  const tag = dv.modelo === 'juros' ? '<span class="tag loop">Não termina sozinha</span>' : dv.modelo === 'definir' ? '<span class="tag def">A combinar</span>' : '<span class="tag quita">Quita em parcelas</span>';
  const n = dv.parcelas.length, np = dv.parcelas.filter(p => p.pago).length;
  const parc = dv.modelo === 'juros' ? brl(dv.jurosMes) + '/mês (juros)' : dv.modelo === 'definir' ? 'a combinar' : (n > 1 ? `${brl(dv.parcelas.find(p => !p.pago)?.valor ?? dv.parcelas[0].valor)} · ${np}/${n}` : brl(dv.parcelas[0]?.valor));
  return `<article class="card debt" data-d="${esc(dv.id)}" tabindex="0" role="button" aria-label="Detalhes de ${esc(dv.credor)}">
   <div class="row"><div><h3>${esc(dv.credor)}</h3><div class="tags"><span class="tag">${TIPOS[dv.tipo]}</span>${tag}</div></div><span class="st ${st}">${stTxt[st]}</span></div>
   <div class="grid"><div><span class="lbl">Valor original</span><b class="num">${brl(o)}</b></div><div><span class="lbl">Quanto falta</span><b class="num">${brl(f)}</b></div>
   <div><span class="lbl">Parcela</span><b class="num">${esc(parc)}</b></div><div><span class="lbl">Vencimento</span><b class="num">${px ? br(px.date) : st === 'pago' ? 'Quitada' : '—'}</b></div></div>
   ${dv.modelo === 'parcelas' ? `<div class="bar"><i style="width:${pct}%"></i></div>` : ''}
   ${dv.modelo === 'juros' ? `<div class="hint">Os juros de ${brl(dv.jurosMes)} todo dia ${dv.diaJuros} não reduzem o capital. Essa dívida só acaba quando o capital for pago. Vale pensar juntas num plano.</div>` : ''}
   ${dv.modelo === 'definir' ? `<div class="hint def">Juros e prazo ainda não combinados. Quando souberem, é só atualizar aqui.</div>` : ''}
  </article>`;
}
function telaCalendario() {
  const all = todos(), abertos = all.filter(i => !i.pago), pagos = all.filter(i => i.pago).sort((a, b) => (b.pagoEm || 0) - (a.pagoEm || 0)).slice(0, 8);
  let h = '', d = '';
  for (const i of abertos) {
    if (i.date !== d) { d = i.date; const n = diff(d); h += `<div class="day">${br(d)} <span class="lbl">${esc(semana(d))} · ${n < 0 ? 'já passou' : n === 0 ? 'hoje' : n === 1 ? 'amanhã' : 'em ' + n + ' dias'}</span></div>`; }
    h += item(i);
  }
  return cabecalho('Calendário', 'Lembrete 3 dias antes e no dia.') + bannerPausa() + lembretes() +
   (h || '<div class="empty">Nenhum vencimento em aberto. Que alívio!</div>') +
   (pagos.length ? `<div class="day">Pagos recentemente</div>${pagos.map(item).join('')}` : '');
}
function item(i) {
  const n = diff(i.date), sub = i.kind === 'juros' ? 'Juros do mês' : (i.dv.parcelas.length > 1 ? `Parcela ${i.dv.parcelas.findIndex(p => p.id === i.ref) + 1} de ${i.dv.parcelas.length}` : 'Parcela única');
  const btn = edita() ? `<button class="pay ${i.pago ? 'done' : ''}" data-pay="${esc(i.dv.id)}|${esc(i.ref)}" aria-pressed="${i.pago}">${i.pago ? '✓ Pago' : 'Pagar'}</button>` : `<span class="st ${i.pago ? 'pago' : n < 0 ? 'atrasado' : 'pendente'}">${i.pago ? 'Pago' : n < 0 ? 'Atrasado' : 'Pendente'}</span>`;
  return `<div class="it ${i.pago ? 'paid' : ''}"><div class="m"><div>${esc(i.dv.credor)}</div><div class="lbl">${sub}${i.pago && i.pagoEm ? ' · pago em ' + br(iso(new Date(i.pagoEm))) : ''}</div></div><b class="num">${brl(i.valor)}</b>${btn}</div>`;
}
function telaAvisos() {
  const corte = corteAv, lista = D.eventos.filter(e => e.por !== me);
  const ic = {aperto: '♥', 'nova-divida': '+', pago: '✓', checkin: '✓'}, cls = {aperto: 'ev-aperto', 'nova-divida': 'nova', pago: 'pago', checkin: 'ck'};
  const h = lista.map(e => `<div class="ev ${cls[e.tipo] || ''} ${e.at > corte ? 'new' : ''}"><span class="ic" aria-hidden="true">${ic[e.tipo] || '•'}</span><div><div>${esc(e.texto)}</div><div class="lbl">${esc(dataHora(e.at))}</div></div></div>`).join('');
  return cabecalho('Avisos', eu() ? 'O que a ⟨B⟩ fez por aqui.' : 'O que a ⟨A⟩ registrou e quer que você saiba.') + bannerPausa() +
   `<div class="card">${h || `<div class="empty">${eu() ? 'Nada por enquanto.' : 'Nenhum aviso novo. Quando a ⟨A⟩ registrar uma dívida nova, um pagamento ou um aperto, aparece aqui.'}</div>`}</div>` +
   (D.apertos.length ? `<div class="card"><h2>Momentos de aperto registrados</h2>${D.apertos.map(a => `<div class="ev ev-aperto"><span class="ic">♥</span><div><div>${esc(dataHora(a.at))} · ${a.contou ? 'Já tinha contado para alguém' : 'Ainda não tinha contado'}</div>${a.nota ? `<div class="lbl">“${esc(a.nota)}”</div>` : ''}</div></div>`).join('')}<p class="lbl">Apertar o botão é um ato de cuidado. Cada registro aqui é uma pausa que deu certo.</p></div>` : '');
}

/* ---------- orçamento do mês ---------- */
let mes = todayISO().slice(0, 7);
const nomeMes = m => { const t = toDate(m + '-01').toLocaleDateString('pt-BR', {month: 'long'}); return t[0].toUpperCase() + t.slice(1) + ' de ' + m.slice(0, 4); };
const soma = l => l.reduce((s, x) => s + (Number(x.valor) || 0), 0);
function segundas(m) { // semanas (segunda a domingo) cuja quinta-feira cai neste mês
  const out = []; let d = toDate(m + '-01'); d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  for (let i = 0; i < 7; i++, d.setDate(d.getDate() + 7)) if (addDays(iso(d), 3).slice(0, 7) === m) out.push(iso(d));
  return out;
}
const segundaDe = s => { const d = toDate(s); d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); return iso(d); };
function orc(m) {
  const renda = soma(D.orcamento.rendas), fixas = soma(D.orcamento.fixas);
  const parc = todos().filter(i => i.date.slice(0, 7) === m), dividas = soma(parc);
  const sem = segundas(m), pessoal = (D.pessoal.semanal || 0) * sem.length;
  const usado = sem.reduce((s, w) => s + (D.pessoal.semanas[w] ?? 0), 0);
  return {renda, fixas, parc, dividas, sem, pessoal, usado, antes: renda - fixas - dividas, sobra: renda - fixas - dividas - pessoal};
}
function linha(l, v, neg, cls = '') { return `<div class="ol ${cls}"><span>${l}</span><b class="num">${neg && v ? '− ' : ''}${brl(v)}</b></div>`; }
function lista(tipo, titulo, vazio) {
  const l = D.orcamento[tipo], fx = tipo === 'fixas';
  const ord = fx ? l.slice().sort((x, y) => (x.dia || 99) - (y.dia || 99)) : l;
  const pagas = fx ? l.filter(x => x.pagos && x.pagos[mes]) : [];
  const linha = x => {
    const pg = fx && x.pagos && x.pagos[mes], sub = fx ? [x.dia ? 'vence dia ' + x.dia : '', pg ? 'paga' : ''].filter(Boolean).join(' · ') : '';
    return `<div class="lb">${fx ? `<button class="ck" data-fxok="${esc(x.id)}" aria-pressed="${!!pg}" aria-label="${pg ? 'Desmarcar' : 'Marcar como paga'}: ${esc(x.nome)}" ${edita() ? '' : 'disabled'}>${pg ? '✓' : ''}</button>` : ''}
     <div class="m ${edita() ? 'tap' : ''}" ${edita() ? `data-oi="${tipo}|${esc(x.id)}" role="button" tabindex="0"` : ''}><div>${esc(x.nome)}</div>${sub ? `<div class="lbl">${sub}</div>` : ''}</div><b class="num">${brl(x.valor)}</b></div>`;
  };
  return `<div class="card"><div class="row"><h2>${titulo}</h2><b class="num">${brl(soma(l))}</b></div>
   ${fx && l.length ? `<p class="lbl" style="margin:-4px 0 4px">${pagas.length === l.length ? 'Todas pagas em ' + esc(nomeMes(mes).toLowerCase()) + '. Que alívio!' : `Pagas em ${esc(nomeMes(mes).split(' ')[0].toLowerCase())}: ${pagas.length} de ${l.length} · ${brl(soma(pagas))}`}</p>` : ''}
   ${ord.map(linha).join('') || `<p class="lbl" style="margin:0">${vazio}</p>`}
   ${edita() ? `<form class="in2" data-add="${tipo}"><input name="n" placeholder="${tipo === 'rendas' ? 'Ex.: Salário' : 'Ex.: Aluguel'}" maxlength="40" required aria-label="Nome"><input name="v" inputmode="decimal" placeholder="R$" required aria-label="Valor" style="max-width:110px"><button class="btn pri" aria-label="Adicionar">+</button></form>` : ''}</div>`;
}
function telaOrcamento() {
  const o = orc(mes), mk = eu(), sobra = mk ? o.sobra : o.antes, max = Math.max(o.renda, o.fixas + o.dividas + (mk ? o.pessoal : 0), 1);
  const w = v => Math.min(100, v / max * 100);
  const hoje = segundaDe(todayISO());
  return cabecalho('Orçamento', 'Quanto entra, quanto já tem destino e quanto sobra.') +
  `<div class="mes"><button class="ib" data-mes="-1" aria-label="Mês anterior">‹</button><b>${nomeMes(mes)}</b><button class="ib" data-mes="1" aria-label="Próximo mês">›</button></div>
  <div class="card hero"><div class="lbl">${sobra < 0 ? 'Falta para fechar o mês' : 'Sobra do mês'}${mk ? '' : ' (antes da quantia pessoal da ⟨A⟩)'}</div><div class="big num">${brl(Math.abs(sobra))}</div>
   <div class="stack" role="img" aria-label="Divisão da renda"><i class="s1" style="width:${w(o.fixas)}%"></i><i class="s2" style="width:${w(o.dividas)}%"></i>${mk ? `<i class="s3" style="width:${w(o.pessoal)}%"></i>` : ''}</div>
   ${linha('Renda', o.renda)}${linha('<span class="k s1"></span>Contas fixas', o.fixas, 1)}${linha('<span class="k s2"></span>Parcelas de dívidas', o.dividas, 1)}${mk ? linha('<span class="k s3"></span>Sua quantia pessoal', o.pessoal, 1) : ''}
   ${!o.renda ? '<p class="lbl" style="margin:10px 0 0">Comece adicionando a renda do mês aqui embaixo.</p>' : sobra < 0 ? `<p class="lbl" style="margin:10px 0 0">Este mês fecha ${brl(-sobra)} abaixo do necessário. Não é culpa de ninguém: é um dado para conversarem e decidirem juntas o que renegociar ou adiar.</p>` : `<p class="lbl" style="margin:10px 0 0">Cada real que sobra pode ir para a dívida que mais pesa, como o capital de uma dívida de juros.</p>`}
  </div>
  ${lista('rendas', 'Renda', 'Nenhuma renda cadastrada ainda.')}
  ${lista('fixas', 'Contas fixas', 'Aluguel, luz, água, internet, mercado…')}
  <div class="card"><div class="row"><h2>Parcelas de dívidas no mês</h2><b class="num">${brl(o.dividas)}</b></div>
   ${o.parc.map(i => `<div class="parc"><div class="m"><div>${esc(i.dv.credor)}${i.kind === 'juros' ? ' · juros' : ''}</div><div class="lbl num">${br(i.date)}${i.pago ? ' · pago' : ''}</div></div><b class="num">${brl(i.valor)}</b></div>`).join('') || '<p class="lbl" style="margin:0">Nenhuma parcela neste mês.</p>'}
   <p class="lbl" style="margin:8px 0 0">Vem direto do painel de dívidas.</p></div>
  ${mk ? `<div class="card priv"><div class="row"><h2>Sua quantia pessoal</h2><span class="tag">Só você vê</span></div>
   <p class="lbl" style="margin:0 0 10px">Um valor por semana que é seu. Registre só o total que usou na semana, sem detalhar nada.</p>
   <form class="in2" id="qs" style="margin:0 0 6px"><input id="qsv" inputmode="decimal" placeholder="Valor por semana (R$)" value="${D.pessoal.semanal ? String(D.pessoal.semanal).replace('.', ',') : ''}" aria-label="Valor por semana"><button class="btn">Salvar</button></form>
   ${D.pessoal.semanal ? o.sem.map(s => { const v = D.pessoal.semanas[s]; return `<div class="parc tap" data-sem="${s}" role="button" tabindex="0"><div class="m"><div>Semana de ${br(s).slice(0, 5)}${s === hoje ? ' · esta semana' : ''}</div><div class="lbl">${v == null ? (s <= hoje ? 'Toque para registrar o total' : 'Ainda não chegou') : 'de ' + brl(D.pessoal.semanal)}</div></div><b class="num">${v == null ? '—' : brl(v)}</b></div>`; }).join('') + `<p class="lbl" style="margin:8px 0 0">No mês: ${brl(o.usado)} de ${brl(o.pessoal)}.</p>` : ''}
  </div>` : `<div class="card"><h2>Quantia pessoal da ⟨A⟩</h2><p class="lbl" style="margin:0">A ⟨A⟩ tem uma quantia semanal combinada entre vocês, que é só dela. O valor e o uso não aparecem aqui, por escolha das duas.</p></div>`}`;
}
function itemOrc(ref) {
  const [tipo, id] = ref.split('|'), x = D.orcamento[tipo].find(y => y.id === id); if (!x) return;
  abrir(topo(tipo === 'rendas' ? 'Renda' : 'Conta fixa') + `<form id="of"><label for="on">Nome</label><input id="on" maxlength="40" value="${esc(x.nome)}" required>
   <label for="ov">Valor por mês (R$)</label><input id="ov" inputmode="decimal" value="${String(x.valor).replace('.', ',')}" required>
   ${tipo === 'fixas' ? `<label for="odia">Vence todo dia (opcional)</label><input id="odia" type="number" min="1" max="31" inputmode="numeric" value="${x.dia || ''}">` : ''}
   <div class="acts"><button type="button" class="btn danger" id="odel">Excluir</button><button class="btn pri">Salvar</button></div></form>`);
  $('#of').onsubmit = e => { e.preventDefault(); x.nome = $('#on').value.trim() || x.nome; x.valor = parseBRL($('#ov').value); if ($('#odia')) { const d = Math.round(+$('#odia').value); x.dia = d >= 1 && d <= 31 ? d : null; } save(); fechar(); render(); };
  $('#odel').onclick = () => { const l = D.orcamento[tipo], i = l.indexOf(x); l.splice(i, 1); save(); fechar(); render(); toast(`${x.nome} excluída`, () => { l.splice(i, 0, x); save(); render(); }); };
}
function semanaSheet(s) {
  if (s > segundaDe(todayISO())) return toast('Essa semana ainda não chegou.');
  const v = D.pessoal.semanas[s];
  abrir(topo('Semana de ' + br(s).slice(0, 5)) + `<form id="sf"><label for="sv">Total que usei na semana (R$)</label><input id="sv" inputmode="decimal" value="${v == null ? '' : String(v).replace('.', ',')}" placeholder="0,00">
   <p class="lbl">Combinado: ${brl(D.pessoal.semanal)}. Só o total, sem detalhes.${''}</p><div class="acts">${v != null ? '<button type="button" class="btn" id="sclr">Apagar registro</button>' : ''}<button class="btn pri">Salvar</button></div></form>`);
  $('#sf').onsubmit = e => { e.preventDefault(); D.pessoal.semanas[s] = parseBRL($('#sv').value); save(); fechar(); render(); toast('Registrado. Obrigada por cuidar disso.'); };
  if ($('#sclr')) $('#sclr').onclick = () => { delete D.pessoal.semanas[s]; save(); fechar(); render(); };
}

/* ---------- check-in semanal ---------- */
const HUMOR = ['', 'Muito difícil', 'Difícil', 'Mais ou menos', 'Bem', 'Muito bem'];
const CONTOU = {sim: 'Contei no mesmo dia', nao: 'Não contei no mesmo dia', nada: 'Não teve nada para contar'};
let CK = null;
const ckDe = w => D.checkins.find(c => c.semana === w);
const pendenteCk = () => eu() && !ckDe(segundaDe(todayISO()));
function semanasDesde() {
  const out = [], ini = segundaDe(iso(new Date(D.criadoEm || Date.now()))); let w = segundaDe(todayISO());
  for (let i = 0; i < 26 && w >= ini; i++, w = addDays(w, -7)) out.push(w);
  for (const c of D.checkins) if (!out.includes(c.semana)) out.push(c.semana);
  return out.sort().reverse();
}
const fimSemana = w => br(addDays(w, 6)).slice(0, 5);
function formCk() {
  const w = segundaDe(todayISO());
  const s = (k, opts) => `<div class="seg wrap2" data-ck="${k}">${opts.map(([v, l]) => `<button type="button" data-v="${v}" aria-pressed="${CK[k] === v}">${l}</button>`).join('')}</div>`;
  return `<div class="card"><h2>Semana de ${br(w).slice(0, 5)} a ${fimSemana(w)}</h2><p class="lbl" style="margin:-4px 0 6px">Três perguntas rápidas. Não existe resposta errada.</p>
   <label>Quando algo aconteceu, contei no mesmo dia?</label>${s('contou', [['sim', 'Sim'], ['nao', 'Não'], ['nada', 'Nada para contar']])}
   <label>Peguei algum empréstimo esta semana?</label>${s('emprestimo', [[false, 'Não'], [true, 'Sim']])}
   ${CK.emprestimo === true ? '<p class="note2">Obrigada por contar. Isso não apaga o caminho que vocês já fizeram. Depois de salvar, registre a dívida no painel para ela entrar no plano.</p>' : ''}
   <label>Como estou? <span class="lbl">(opcional)</span></label>
   <div class="humor" data-ck="humor">${[1, 2, 3, 4, 5].map(n => `<button type="button" data-v="${n}" aria-pressed="${CK.humor === n}" aria-label="${n}, ${HUMOR[n]}"><b>${n}</b><span>${HUMOR[n]}</span></button>`).join('')}</div>
   <div class="acts"><button class="btn pri" data-act="salvar-ck" ${CK.contou && CK.emprestimo !== null ? '' : 'disabled style="opacity:.5"'}>Salvar check-in</button></div></div>`;
}
function pontos(n) { return `<span class="dots" aria-label="${n ? 'Humor ' + n + ' de 5, ' + HUMOR[n] : 'Humor não informado'}">${[1, 2, 3, 4, 5].map(i => `<i class="${n && i <= n ? 'on' : ''}"></i>`).join('')}</span>`; }
function telaCheckin() {
  const w = segundaDe(todayISO()), atual = ckDe(w), mk = eu(), ws = semanasDesde();
  if (mk && (!atual || CK?.editando) && !CK) CK = {contou: atual?.contou || null, emprestimo: atual ? atual.emprestimo : null, humor: atual?.humor ?? null};
  const feitas = ws.filter(ckDe).length, comH = D.checkins.filter(c => c.humor).slice().sort((a, b) => a.semana.localeCompare(b.semana)).slice(-8);
  const tl = ws.map(s => { const c = ckDe(s); return `<li class="${c ? (c.emprestimo ? 'tl-emp' : 'tl-ok') : 'tl-vazio'}"><div class="lbl num">${br(s).slice(0, 5)} a ${fimSemana(s)}${s === w ? ' · esta semana' : ''}</div>
    ${c ? `<div>${CONTOU[c.contou]}</div><div>${c.emprestimo ? 'Pegou um empréstimo nesta semana' : 'Nenhum empréstimo novo'}</div><div class="row" style="justify-content:flex-start">${pontos(c.humor)}<span class="lbl">${c.humor ? HUMOR[c.humor] : 'humor não informado'}</span></div>` : `<div class="lbl">Sem check-in${s === w ? ' ainda' : ''}</div>`}</li>`; }).join('');
  return `<p class="lbl" style="margin:0 0 10px">${mk ? 'Um minuto por semana para cuidar de vocês.' : 'Como a ⟨A⟩ tem passado, semana a semana.'}</p>` +
   (mk ? (CK ? formCk() : `<div class="card"><div class="row"><h2>Check-in desta semana feito</h2><span class="st pago">Feito</span></div><p class="lbl" style="margin:0 0 10px">Obrigada por esse cuidado.</p>${atual.emprestimo ? '<button class="btn pri wide" data-act="nova" style="margin-bottom:8px">Registrar a dívida nova</button>' : ''}<button class="btn wide" data-act="editar-ck">Rever respostas</button></div>`) : '') +
   (comH.length > 1 ? `<div class="card"><h2>Como tem se sentido</h2><div class="hbars">${comH.map(c => `<div><b class="num" style="font-size:13px">${c.humor}</b><i style="height:${c.humor * 17}%" title="${HUMOR[c.humor]}"></i><span class="lbl">${br(c.semana).slice(0, 5)}</span></div>`).join('')}</div></div>` : '') +
   `<div class="card"><div class="row"><h2>Linha do tempo</h2><span class="lbl">${feitas} de ${ws.length} semanas</span></div><ol class="tl">${tl}</ol></div>`;
}
function salvarCk() {
  const w = segundaDe(todayISO()), antigo = ckDe(w);
  const c = {semana: w, at: Date.now(), contou: CK.contou, emprestimo: CK.emprestimo, humor: CK.humor};
  if (antigo) Object.assign(antigo, c); else D.checkins.push(c);
  evento('checkin', `A ⟨A⟩ ${antigo ? 'atualizou' : 'fez'} o check-in da semana: ${CONTOU[c.contou].toLowerCase()}; ${c.emprestimo ? 'pegou um empréstimo e escolheu contar' : 'nenhum empréstimo novo'}${c.humor ? '; está se sentindo: ' + HUMOR[c.humor].toLowerCase() : ''}.`);
  const emp = c.emprestimo; CK = null; save(); render();
  if (emp) toast('Check-in salvo. Quando puder, registre a dívida no painel.'); else toast('Check-in salvo. Obrigada por esse cuidado.');
}

/* ---------- tratamento: só presença, nunca conteúdo ---------- */
let sub = 'checkin', NT = null;
const PROF = {psicologa: 'Psicóloga', psiquiatra: 'Psiquiatra'};
const SHARE = {nada: 'Nada', contagem: 'Só quantas fui', datas: 'Datas e presença'};
const agora = () => { const d = new Date(); return iso(d) + 'T' + pad(d.getHours()) + ':' + pad(d.getMinutes()); };
const quando = c => c.date + 'T' + (c.hora || '23:59');
const consultas = () => D.tratamento.consultas.slice().sort((a, b) => quando(a).localeCompare(quando(b)));
const aConfirmar = () => consultas().filter(c => c.status === 'marcada' && quando(c) <= agora() && c.date <= todayISO());
const pendTrat = () => eu() && aConfirmar().length > 0;
function cTxt(c) { const n = diff(c.date); return `${PROF[c.tipo]} · ${br(c.date)}${c.hora ? ' às ' + c.hora : ''}${n === 0 ? ' · hoje' : n === 1 ? ' · amanhã' : ''}`; }
function telaCuidado() {
  const nP = pendenteCk(), nT = pendTrat();
  return cabecalho('Cuidado') + bannerPausa() +
   `<div class="seg" style="margin-bottom:12px" id="subs"><button data-sub="checkin" aria-pressed="${sub === 'checkin'}">Check-in${nP ? ' •' : ''}</button><button data-sub="trat" aria-pressed="${sub === 'trat'}">Tratamento${nT ? ' •' : ''}</button></div>` +
   (sub === 'checkin' ? telaCheckin() : telaTrat());
}
function mesSessoes(m) { const l = D.tratamento.consultas.filter(c => c.date.slice(0, 7) === m); return {fui: l.filter(c => c.status === 'fui').length, total: l.filter(c => c.status !== 'remarcada').length}; }
function telaTrat() {
  const all = consultas(), m = todayISO().slice(0, 7), ms = mesSessoes(m), sh = D.tratamento.compartilhar;
  if (!eu()) {
    if (sh === 'nada') return `<div class="card"><h2>Tratamento</h2><p class="lbl" style="margin:0">A ⟨A⟩ escolheu manter o tratamento só para ela por enquanto. Tudo bem: esse espaço é dela.</p></div>`;
    const fui = all.filter(c => c.status === 'fui');
    return `<div class="card"><h2>Presença nas sessões</h2><div class="big num" style="font-size:40px">${ms.fui}</div><p class="lbl" style="margin:4px 0 0">${ms.fui === 1 ? 'sessão' : 'sessões'} em ${esc(nomeMes(m).toLowerCase())}. ${fui.length} no total desde o início.</p></div>
     ${sh === 'datas' ? `<div class="card"><h2>Sessões</h2>${fui.slice().reverse().slice(0, 20).map(c => `<div class="parc"><div class="m">${esc(cTxt(c))}</div><span class="st pago">Foi</span></div>`).join('') || '<p class="lbl" style="margin:0">Nenhuma sessão registrada ainda.</p>'}
       ${all.filter(c => c.status === 'marcada' && quando(c) > agora()).slice(0, 3).map(c => `<div class="parc"><div class="m">${esc(cTxt(c))}</div><span class="st pendente">Marcada</span></div>`).join('')}</div>` : ''}
     <p class="lbl" style="padding:0 4px">O conteúdo das sessões nunca é registrado no app. Aqui aparece só a presença, do jeito que a ⟨A⟩ escolheu compartilhar.</p>`;
  }
  const conf = aConfirmar(), prox = all.filter(c => c.status === 'marcada' && !conf.includes(c)).slice(0, 6), hist = all.filter(c => c.status !== 'marcada').reverse().slice(0, 12);
  if (!NT) NT = {tipo: 'psicologa', rep: 1};
  return `<p class="lbl" style="margin:0 0 10px">Só presença. O que acontece na sessão é só seu e nunca fica guardado aqui.</p>
   ${conf.length ? `<div class="card"><h2>Como foi?</h2>${conf.map(c => `<div class="parc"><div class="m">${esc(cTxt(c))}</div><button class="pay" data-tr="fui|${esc(c.id)}">Fui</button><button class="btn" style="min-height:44px" data-tr="nao|${esc(c.id)}">Não fui</button></div>`).join('')}</div>` : ''}
   <div class="card"><div class="row"><h2>Próximas consultas</h2><span class="lbl">${ms.fui} ${ms.fui === 1 ? 'sessão' : 'sessões'} este mês</span></div>
    ${prox.map(c => `<div class="parc tap" data-trx="${esc(c.id)}" role="button" tabindex="0"><div class="m">${esc(cTxt(c))}</div><span class="st pendente">Marcada</span></div>`).join('') || '<p class="lbl" style="margin:0">Nenhuma consulta marcada.</p>'}
    <form id="tf" style="margin-top:6px"><label>Nova consulta</label>
     <div class="seg" id="ttipo">${Object.entries(PROF).map(([k, l]) => `<button type="button" data-v="${k}" aria-pressed="${NT.tipo === k}">${l}</button>`).join('')}</div>
     <div class="two"><div><label for="tdt">Data</label><input id="tdt" type="date" required value="${todayISO()}"></div><div><label for="thr">Hora (opcional)</label><input id="thr" type="time"></div></div>
     <label for="trep">Repetir toda semana</label><select id="trep">${[1, 2, 4, 8, 12].map(n => `<option value="${n}">${n === 1 ? 'Não repetir' : n + ' semanas'}</option>`).join('')}</select>
     <div class="acts"><button class="btn pri">Marcar consulta</button></div></form></div>
   ${hist.length ? `<div class="card"><h2>Histórico de presença</h2>${hist.map(c => `<div class="parc tap" data-trx="${esc(c.id)}" role="button" tabindex="0"><div class="m">${esc(cTxt(c))}</div><span class="st ${c.status === 'fui' ? 'pago' : 'pendente'}">${c.status === 'fui' ? 'Fui' : c.status === 'remarcada' ? 'Remarcada' : 'Não fui'}</span></div>`).join('')}</div>` : ''}
   <div class="card priv"><h2>O que a ⟨B⟩ vê</h2><div class="seg wrap2" id="tshare">${Object.entries(SHARE).map(([k, l]) => `<button type="button" data-v="${k}" aria-pressed="${sh === k}">${l}</button>`).join('')}</div>
    <p class="lbl" style="margin:8px 0 0">${sh === 'nada' ? 'A ⟨B⟩ vê apenas que o tratamento é um espaço seu.' : sh === 'contagem' ? 'A ⟨B⟩ vê só o número de sessões a que você foi no mês.' : 'A ⟨B⟩ vê as datas das sessões a que você foi e as próximas marcadas. Faltas não aparecem para ela.'} Você pode mudar quando quiser.</p></div>`;
}
function marcarTrat(ref) {
  const [st, id] = ref.split('|'), c = D.tratamento.consultas.find(x => x.id === id); if (!c) return;
  const antes = c.status; c.status = st === 'fui' ? 'fui' : 'nao-fui'; save(); render();
  toast(st === 'fui' ? 'Presença registrada. Ir é cuidar de si.' : 'Tudo bem. Se quiser, marque uma nova data.', () => { c.status = antes; save(); render(); });
}
function editarTrat(id) {
  const c = D.tratamento.consultas.find(x => x.id === id); if (!c) return;
  abrir(topo(PROF[c.tipo]) + `<p class="lbl">${esc(cTxt(c))}</p><div style="display:grid;gap:8px">
   ${c.status !== 'fui' ? `<button class="btn pri wide" data-trs="fui">Fui</button>` : ''}${c.status !== 'nao-fui' && c.date <= todayISO() ? `<button class="btn wide" data-trs="nao-fui">Não fui</button>` : ''}
   ${c.status === 'marcada' ? `<button class="btn wide" data-trs="remarcada">Foi remarcada</button>` : `<button class="btn wide" data-trs="marcada">Voltar para marcada</button>`}
   <button class="btn wide danger" data-trs="excluir">Excluir</button></div>`);
  $('#sheetBody').onclick = e => {
    const b = e.target.closest('[data-trs]'); if (!b) return; $('#sheetBody').onclick = null;
    if (b.dataset.trs === 'excluir') { const l = D.tratamento.consultas, i = l.indexOf(c); l.splice(i, 1); save(); fechar(); render(); toast('Consulta excluída', () => { l.splice(i, 0, c); save(); render(); }); return; }
    c.status = b.dataset.trs; save(); fechar(); render(); toast(c.status === 'remarcada' ? 'Anotado. Marque a nova data quando souber.' : 'Atualizado');
  };
}

/* ---------- quadro de progresso ---------- */
let sub2 = 'painel';
const segDiv = () => `<div class="seg" style="margin-bottom:12px"><button data-sub2="painel" aria-pressed="${sub2 === 'painel'}">Painel</button><button data-sub2="progresso" aria-pressed="${sub2 === 'progresso'}">Progresso</button></div>`;
function ultimoEmprestimo() { // a data mais recente entre: início escolhido, dívida nova registrada no app, check-in com empréstimo
  let base = D.progresso.inicio || iso(new Date(D.criadoEm || Date.now())), motivo = D.progresso.inicio ? 'escolhida' : 'inicio';
  for (const dv of D.dividas) if (!dv.inicial) { const d = iso(new Date(dv.criadaEm)); if (d > base) { base = d; motivo = 'divida'; } }
  for (const c of D.checkins) if (c.emprestimo) { const d = iso(new Date(c.at)); if (d > base) { base = d; motivo = 'checkin'; } }
  return {data: base, motivo};
}
function quitadas() {
  return D.dividas.filter(dv => status(dv) === 'pago').map(dv => ({dv, em: Math.max(...dv.parcelas.map(p => p.pagoEm || 0))})).sort((a, b) => b.em - a.em);
}
function telaProgresso() {
  const t = totais(), u = ultimoEmprestimo(), dias = Math.max(0, -diff(u.data)), q = quitadas(), total = D.dividas.length;
  const juros = D.dividas.filter(d => d.modelo === 'juros').reduce((s, d) => s + pagoDe(d), 0), pct = t.pago + t.devido ? t.pago / (t.pago + t.devido) * 100 : 0;
  const marcos = [
    ['Primeiro pagamento registrado', t.pago > 0], ['Uma semana sem empréstimo novo', dias >= 7], ['Primeira dívida encerrada', q.length >= 1],
    ['R$ 1.000 pagos', t.pago >= 1000], ['Um mês sem empréstimo novo', dias >= 30], ['Metade das dívidas encerradas', total && q.length >= total / 2],
    ['Três meses sem empréstimo novo', dias >= 90], ['Todos os aplicativos quitados', D.dividas.filter(d => d.tipo === 'app').every(d => status(d) === 'pago')]
  ];
  const sem = Math.min(dias, 28), quad = Array.from({length: 28}, (_, k) => `<i class="${k < sem ? 'on' : ''}"></i>`).join('');
  return cabecalho(`Oi, ${NOMES[me]}`, 'Olhar para trás também ajuda a seguir.') + segDiv() + bannerPausa() +
   `<div class="card hero"><div class="lbl">Dias sem empréstimo novo</div><div class="streak num">${dias}</div>
    <div class="quad" aria-hidden="true">${quad}</div><div class="lbl" style="margin-top:4px">Últimos 28 dias</div>
    <p class="lbl" style="margin:8px 0 0">${u.motivo === 'inicio' ? 'Contando desde que vocês começaram a usar o app, em ' + br(u.data) + '.' : u.motivo === 'escolhida' ? 'Contando desde ' + br(u.data) + '.' : 'Contando desde ' + br(u.data) + '. Recomeçar também é progresso, e contar foi um passo importante.'}</p>
    ${eu() ? `<details style="margin-top:8px"><summary class="lbl" style="cursor:pointer;min-height:32px;color:inherit">Ajustar a data de início</summary><form id="pf" class="in2"><input id="pdi" type="date" max="${todayISO()}" value="${u.data}" aria-label="Data de início" style="color:var(--ink)"><button class="btn">Salvar</button></form>
      <p class="lbl" style="margin:6px 0 0">Se o último empréstimo foi antes de vocês começarem a usar o app, escolha aqui a data dele.</p></details>` : ''}</div>
   <div class="two" style="margin-bottom:12px"><div class="card" style="margin:0"><div class="lbl">Total já pago</div><div class="mid num">${brl(t.pago)}</div><div class="bar"><i style="width:${pct}%"></i></div><div class="lbl">${Math.round(pct)}% de tudo</div></div>
    <div class="card" style="margin:0"><div class="lbl">Dívidas encerradas</div><div class="mid num">${q.length} <span class="lbl">de ${total}</span></div><div class="bar"><i style="width:${total ? q.length / total * 100 : 0}%"></i></div><div class="lbl">${total - q.length} em aberto</div></div></div>
   ${juros ? `<p class="lbl" style="margin:-4px 4px 12px">O total pago inclui ${brl(juros)} de juros sobre capital, que não reduzem a dívida.</p>` : ''}
   <div class="card"><h2>Encerradas</h2>${q.map(x => `<div class="parc"><div class="m"><div>${esc(x.dv.credor)}</div><div class="lbl">${TIPOS[x.dv.tipo]} · quitada em ${br(iso(new Date(x.em)))}</div></div><b class="num">${brl(original(x.dv))}</b></div>`).join('') || ((p) => p ? `<p class="lbl" style="margin:0">Nenhuma ainda. A mais perto de acabar é ${esc(p.credor)}: faltam ${brl(falta(p))}.</p>` : '<p class="lbl" style="margin:0">Nenhuma ainda.</p>')(D.dividas.filter(d => d.modelo === 'parcelas' && status(d) !== 'pago').sort((x, y) => falta(x) - falta(y))[0])}</div>
   <div class="card"><h2>Marcos</h2><ul class="marcos">${marcos.map(([l, ok]) => `<li class="${ok ? 'ok' : ''}"><span aria-hidden="true">${ok ? '✓' : ''}</span>${l}${ok ? '<span class="sr"> (alcançado)</span>' : ''}</li>`).join('')}</ul></div>`;
}

/* ---------- lembretes: para a cabeça descansar ---------- */
const CATS = {pagar: 'Pagamento', fazer: 'Tarefa', levar: 'Levar', separar: 'Separar', programa: 'Programa', outro: 'Outro'};
const REPS = {nao: 'Não repete', dia: 'Todo dia', semana: 'Toda semana', mes: 'Todo mês', ano: 'Todo ano'};
let fLb = 'todos', NL = null, corteAv = 0;
const meus = l => l.dono === me, visivel = l => l.dono === me || l.comp;
function proxData(l) { // próxima ocorrência de um lembrete que se repete
  if (l.rep === 'dia') return addDays(l.data, 1);
  if (l.rep === 'semana') return addDays(l.data, 7);
  if (l.rep === 'mes') { const d = addMonths(l.data.slice(0, 8) + '01', 1), last = toDate(addMonths(d, 1)); last.setDate(0); return d.slice(0, 8) + pad(Math.min(l.dia || +l.data.slice(8), last.getDate())); }
  if (l.rep === 'ano') return addMonths(l.data, 12);
  return null;
}
const pendentesLb = () => D.lembretes.filter(l => visivel(l) && !l.feito && l.data && diff(l.data) <= 0);
function grupoLb(l) { if (!l.data) return 'Sem data'; const n = diff(l.data); return n < 0 ? 'Ficou para trás' : n === 0 ? 'Hoje' : n === 1 ? 'Amanhã' : n <= 7 ? 'Próximos 7 dias' : 'Mais adiante'; }
function itemLb(l) {
  const n = (l.itens || []).length, ok = (l.itens || []).filter(i => i.ok).length, dono = l.dono === me ? '' : ' · de ' + NOMES[l.dono];
  const sub = [l.data ? (diff(l.data) > 1 || diff(l.data) < 0 ? br(l.data).slice(0, 5) : '') + (l.hora ? ' ' + l.hora : '') : '', l.rep !== 'nao' ? REPS[l.rep].toLowerCase() : '', CATS[l.cat], n ? ok + '/' + n + ' itens' : ''].filter(x => x.trim()).join(' · ');
  return `<div class="lb ${l.feito ? 'feito' : ''}"><button class="ck" data-lbok="${esc(l.id)}" aria-pressed="${!!l.feito}" aria-label="${l.feito ? 'Desmarcar' : 'Marcar como feito'}: ${esc(l.titulo)}" ${meus(l) ? '' : 'disabled'}>${l.feito ? '✓' : ''}</button>
   <div class="m tap" data-lb="${esc(l.id)}" role="button" tabindex="0"><div>${esc(l.titulo)}</div><div class="lbl">${esc(sub)}${esc(dono)}</div></div>${l.valor ? `<b class="num">${brl(l.valor)}</b>` : ''}</div>`;
}
function telaLembretes() {
  const vis = D.lembretes.filter(visivel), filt = l => fLb === 'todos' || (fLb === 'levar' ? ['levar', 'separar'].includes(l.cat) : l.cat === fLb);
  const ab = vis.filter(l => !l.feito && filt(l)).sort((x, y) => (x.data || '9999').localeCompare(y.data || '9999') || (x.hora || '99').localeCompare(y.hora || '99'));
  const ordem = ['Ficou para trás', 'Hoje', 'Amanhã', 'Próximos 7 dias', 'Mais adiante', 'Sem data'];
  const feitos = vis.filter(l => l.feito && filt(l)).sort((x, y) => (y.feitoEm || 0) - (x.feitoEm || 0)).slice(0, 8);
  const h = ordem.map(g => { const l = ab.filter(x => grupoLb(x) === g); return l.length ? `<div class="day">${g}${g === 'Ficou para trás' ? ' <span class="lbl">tudo bem, ainda dá tempo</span>' : ''}</div><div class="card lbs">${l.map(itemLb).join('')}</div>` : ''; }).join('');
  return cabecalho('Lembretes', 'Para a cabeça descansar: o app lembra por você.') +
   `<div class="chips">${[['todos', 'Todos'], ['pagar', 'Pagamentos'], ['fazer', 'Tarefas'], ['levar', 'Levar e separar'], ['programa', 'Programas']].map(([k, l]) => `<button data-flb="${k}" aria-pressed="${fLb === k}">${l}</button>`).join('')}</div>` +
   (h || `<div class="card empty">${vis.length ? 'Nada pendente aqui. Que leveza!' : 'Toque em + para criar o primeiro lembrete: uma conta, algo para levar, um programa a dois…'}</div>`) +
   (feitos.length ? `<div class="day">Feitos recentemente</div><div class="card lbs">${feitos.map(itemLb).join('')}</div>` : '');
}
function gcal(l) { // link opcional para o Google Agenda avisar no horário (o texto vai para o Google)
  const d = l.data.replace(/-/g, ''), p = new URLSearchParams({action: 'TEMPLATE', text: l.titulo});
  if (l.hora) { const [hh, mm] = l.hora.split(':'), fim = new Date(toDate(l.data).setHours(+hh, +mm + 30)); p.set('dates', `${d}T${hh}${mm}00/${iso(fim).replace(/-/g, '')}T${pad(fim.getHours())}${pad(fim.getMinutes())}00`); }
  else p.set('dates', `${d}/${addDays(l.data, 1).replace(/-/g, '')}`);
  const fr = {dia: 'DAILY', semana: 'WEEKLY', mes: 'MONTHLY', ano: 'YEARLY'}[l.rep]; if (fr) p.set('recur', 'RRULE:FREQ=' + fr);
  if ((l.itens || []).length) p.set('details', l.itens.map(i => '• ' + i.t).join('\n'));
  return 'https://calendar.google.com/calendar/render?' + p.toString();
}
function verLb(id) {
  const l = D.lembretes.find(x => x.id === id); if (!l) return; const mine = meus(l);
  abrir(topo(esc(l.titulo)) + `<p class="lbl" style="margin:4px 0 10px">${esc(CATS[l.cat])}${l.data ? ' · ' + br(l.data) + (l.hora ? ' às ' + l.hora : '') : ' · sem data'}${l.rep !== 'nao' ? ' · ' + REPS[l.rep].toLowerCase() : ''}${l.valor ? ' · ' + brl(l.valor) : ''}${mine ? '' : ' · de ' + NOMES[l.dono]}</p>
   ${(l.itens || []).length ? `<div class="card" style="padding:6px 14px">${l.itens.map((i, k) => `<label class="it2"><input type="checkbox" data-lbi="${k}" ${i.ok ? 'checked' : ''} ${mine ? '' : 'disabled'}> <span>${esc(i.t)}</span></label>`).join('')}</div>` : ''}
   ${l.nota ? `<p style="margin:0 0 10px">${esc(l.nota)}</p>` : ''}
   <div style="display:grid;gap:8px">
   ${mine ? `<button class="btn pri wide" data-lbact="ok">${l.feito ? 'Desmarcar' : l.rep !== 'nao' ? 'Feito desta vez' : 'Marcar como feito'}</button>` : ''}
   ${mine && l.data && !l.feito ? `<div class="two"><button class="btn" data-lbact="adiar1">Amanhã</button><button class="btn" data-lbact="adiar7">Daqui a 1 semana</button></div>` : ''}
   ${l.data ? `<a class="btn wide gc" href="${esc(gcal(l))}" target="_blank" rel="noopener">Avisar pelo Google Agenda</a><p class="lbl" style="margin:-2px 0 0">Abre o Google Agenda já preenchido, para o celular tocar no horário. O título e a lista vão para a sua conta Google.</p>` : ''}
   ${mine ? `<div class="two"><button class="btn" data-lbact="editar">Editar</button><button class="btn danger" data-lbact="apagar">Excluir</button></div>` : ''}</div>`);
  $('#sheetBody').onclick = e => {
    const cb = e.target.closest('[data-lbi]'); if (cb && mine) { l.itens[+cb.dataset.lbi].ok = cb.checked; save(); render(); return; }
    const b = e.target.closest('[data-lbact]'); if (!b || !mine) return; const act = b.dataset.lbact; $('#sheetBody').onclick = null;
    if (act === 'ok') { fechar(); feitoLb(l.id); }
    else if (act === 'adiar1' || act === 'adiar7') { const antes = l.data; l.data = addDays(todayISO() > l.data ? todayISO() : l.data, act === 'adiar1' ? 1 : 7); if (act === 'adiar1' && antes < todayISO()) l.data = addDays(todayISO(), 1); save(); fechar(); render(); toast('Adiado para ' + br(l.data).slice(0, 5) + '. Sem problema.', () => { l.data = antes; save(); render(); }); }
    else if (act === 'editar') formLb(l);
    else if (act === 'apagar') { const i = D.lembretes.indexOf(l); D.lembretes.splice(i, 1); save(); fechar(); render(); toast('Lembrete excluído', () => { D.lembretes.splice(i, 0, l); save(); render(); }); }
  };
}
function feitoLb(id) {
  const l = D.lembretes.find(x => x.id === id); if (!l || !meus(l)) return; const antes = JSON.parse(JSON.stringify(l));
  if (l.feito) { l.feito = false; l.feitoEm = null; }
  else if (l.rep !== 'nao' && l.data) { l.feitos = [...(l.feitos || []), l.data].slice(-50); let n = proxData(l); while (n && n < todayISO() && l.rep === 'dia') n = addDays(n, 1); l.data = n; (l.itens || []).forEach(i => i.ok = false); }
  else { l.feito = true; l.feitoEm = Date.now(); }
  save(); render();
  toast(antes.feito ? 'Voltou para a lista' : l.rep !== 'nao' && l.data !== antes.data ? 'Feito! Próximo: ' + br(l.data).slice(0, 5) + '.' : 'Feito! Um a menos para lembrar.', () => { Object.assign(l, antes); save(); render(); });
}
function formLb(l) {
  NL = l ? {...l, itensTxt: (l.itens || []).map(i => i.t).join('\n'), quando: l.data ? 'data' : 'sem'} : {cat: 'fazer', rep: 'nao', quando: 'hoje', comp: false, itensTxt: ''};
  const pinta = () => {
    const seg = (id, o, v) => `<div class="chips wrapc" id="${id}">${Object.entries(o).map(([k, t]) => `<button type="button" data-v="${k}" aria-pressed="${k === v}">${t}</button>`).join('')}</div>`;
    abrir(topo(l ? 'Editar lembrete' : 'Novo lembrete') + `<form id="lf2">
     <label for="lt">O que lembrar?</label><input id="lt" maxlength="80" required value="${esc(NL.titulo || '')}" placeholder="Ex.: Separar documentos da consulta">
     <label>Tipo</label>${seg('lcat', CATS, NL.cat)}
     <label>Quando</label>${seg('lq', {sem: 'Sem data', hoje: 'Hoje', amanha: 'Amanhã', data: 'Escolher data'}, NL.quando)}
     ${NL.quando !== 'sem' ? `<div class="two">${NL.quando === 'data' ? `<div><label for="ld">Data</label><input id="ld" type="date" value="${NL.data || todayISO()}"></div>` : ''}<div><label for="lh">Hora (opcional)</label><input id="lh" type="time" value="${esc(NL.hora || '')}"></div></div>
       <label for="lr">Repetir</label><select id="lr">${Object.entries(REPS).map(([k, t]) => `<option value="${k}" ${k === NL.rep ? 'selected' : ''}>${t}</option>`).join('')}</select>` : ''}
     ${NL.cat === 'pagar' ? `<label for="lv">Valor (opcional)</label><input id="lv" inputmode="decimal" placeholder="R$" value="${NL.valor ? String(NL.valor).replace('.', ',') : ''}">` : ''}
     <label for="li">Lista ${['levar', 'separar'].includes(NL.cat) ? '' : '(opcional)'} <span class="lbl">— um item por linha</span></label><textarea id="li" placeholder="Documento&#10;Carregador&#10;Garrafa de água">${esc(NL.itensTxt)}</textarea>
     <label class="it2" style="margin-top:12px"><input type="checkbox" id="lc" ${NL.comp ? 'checked' : ''}> <span>Compartilhar com ${NOMES[me === 'ed' ? 'ac' : 'ed']}</span></label>
     <div class="acts"><button class="btn pri">${l ? 'Salvar' : 'Criar lembrete'}</button></div></form>`);
    const keep = () => { NL.titulo = $('#lt').value; NL.itensTxt = $('#li').value; NL.comp = $('#lc').checked; if ($('#ld')) NL.data = $('#ld').value; if ($('#lh')) NL.hora = $('#lh').value; if ($('#lr')) NL.rep = $('#lr').value; if ($('#lv')) NL.valor = parseBRL($('#lv').value); };
    const pick = (id, k) => $(id).onclick = e => { const b = e.target.closest('button'); if (b) { keep(); NL[k] = b.dataset.v; pinta(); } };
    pick('#lcat', 'cat'); pick('#lq', 'quando');
    $('#lf2').onsubmit = e => {
      e.preventDefault(); keep(); const titulo = NL.titulo.trim(); if (!titulo) return;
      const data = NL.quando === 'sem' ? null : NL.quando === 'hoje' ? todayISO() : NL.quando === 'amanha' ? addDays(todayISO(), 1) : (NL.data || todayISO());
      const velhos = l ? l.itens || [] : [], itens = NL.itensTxt.split('\n').map(t => t.trim()).filter(Boolean).slice(0, 40).map(t => ({t: t.slice(0, 80), ok: !!velhos.find(v => v.t === t && v.ok)}));
      const obj = {titulo: titulo.slice(0, 80), cat: NL.cat, data, hora: data ? (NL.hora || '') : '', rep: data ? (NL.rep || 'nao') : 'nao', dia: data ? +data.slice(8) : null, valor: NL.cat === 'pagar' ? (NL.valor || 0) : 0, itens, comp: !!NL.comp};
      if (l) Object.assign(l, obj); else D.lembretes.push({id: uid(), dono: me, feito: false, feitoEm: null, criadoEm: Date.now(), ...obj});
      NL = null; save(); fechar(); render(); toast(l ? 'Lembrete atualizado' : 'Lembrete criado. Pode esquecer: o app lembra.');
    };
  };
  pinta();
}
let avisados = {};
function relogioLb() { // com o app aberto, avisa na hora marcada
  if (!me || !D) return; const agoraHM = pad(new Date().getHours()) + ':' + pad(new Date().getMinutes());
  for (const l of D.lembretes) if (visivel(l) && !l.feito && l.data === todayISO() && l.hora && l.hora <= agoraHM && !avisados[l.id + l.data]) {
    avisados[l.id + l.data] = 1; if (l.hora < agoraHM && Date.now() - (window.__abriu || 0) < 60e3) continue; // já tinha passado quando o app abriu: o banner mostra
    toast('Lembrete: ' + l.titulo);
    if ('Notification' in window && Notification.permission === 'granted') try { new Notification('Juntas — lembrete', {body: l.titulo, icon: 'icons/icon-192.png'}); } catch (e) {}
  }
}

const NAV = [['dividas', 'Dívidas', '<path d="M4 7h16v11H4zM4 11h16"/>'], ['calendario', 'Calendário', '<rect x="4" y="5" width="16" height="15" rx="2"/><path d="M4 10h16M9 3v4M15 3v4"/>'], ['lembretes', 'Lembretes', '<path d="M9 6h11M9 12h11M9 18h11"/><path d="M4 6l1 1 2-2M4 12l1 1 2-2M4 18l1 1 2-2"/>'], ['orcamento', 'Orçamento', '<circle cx="12" cy="12" r="8"/><path d="M12 4v8l6 4"/>'], ['checkin', 'Cuidado', '<path d="M12 20s-7-4.5-7-10a4 4 0 017-2.6A4 4 0 0119 10c0 5.5-7 10-7 10z"/>']];
function render() {
  if (!me) return;
  if (view === 'avisos') { corteAv = D.lido[me] || 0; if (naoLidos()) { D.lido[me] = Date.now(); save(); } }
  const tela = {dividas: () => sub2 === 'progresso' ? telaProgresso() : telaDividas(), calendario: telaCalendario, lembretes: telaLembretes, orcamento: telaOrcamento, checkin: telaCuidado, avisos: telaAvisos}[view]();
  $('#app').innerHTML = nmH(`<main class="wrap">${tela}</main>
   ${eu() ? `<button class="aperto" data-act="aperto">Estou apertada</button>` : ''}${edita() ? `${view === 'dividas' && sub2 === 'painel' ? '<button class="add" data-act="nova" aria-label="Adicionar dívida">+</button>' : ''}` : ''}${view === 'lembretes' ? `<button class="add ${edita() ? '' : 'solo'}" data-act="novo-lb" aria-label="Novo lembrete">+</button>` : ''}
   <nav>${NAV.map(([k, l, s]) => `<button data-v="${k}" aria-current="${view === k ? 'page' : 'false'}"><svg viewBox="0 0 24 24">${s}</svg>${l}${k === 'checkin' && (pendenteCk() || pendTrat()) ? '<span class="badge dot" aria-label="check-in pendente"></span>' : ''}${k === 'lembretes' && pendentesLb().length ? `<span class="badge">${pendentesLb().length}</span>` : ''}</button>`).join('')}</nav>`);
}

/* ---------- folhas (sheets) ---------- */
function abrir(html) { $('#sheetBody').innerHTML = nmH(html); $('#sheet').classList.add('on'); $('#sheet').setAttribute('aria-hidden', 'false'); setTimeout(() => $('#sheetBody').querySelector('input,button')?.focus(), 60); }
function fechar() { $('#sheet').classList.remove('on'); $('#sheet').setAttribute('aria-hidden', 'true'); }
$('#sheet').addEventListener('click', e => { if (e.target.id === 'sheet') fechar(); });
document.addEventListener('keydown', e => { if (e.key === 'Escape') fechar(); });
const topo = t => `<div class="row"><h2 style="margin:0">${t}</h2><button class="ib" data-act="fechar" aria-label="Fechar">×</button></div>`;

function detalhe(id) {
  const dv = D.dividas.find(d => d.id === id); if (!dv) return;
  const its = itens(dv);
  abrir(topo(esc(dv.credor)) + `<p class="lbl" style="margin:4px 0 8px">${TIPOS[dv.tipo]} · ${dv.modelo === 'juros' ? 'juros sobre capital' : dv.modelo === 'definir' ? 'condições a combinar' : 'quita em parcelas'}</p>
   ${dv.nota ? `<p style="margin:0 0 8px">${esc(dv.nota)}</p>` : ''}
   ${dv.modelo !== 'parcelas' ? `<p><span class="lbl">Capital</span><br><b class="num">${brl(dv.capital)}</b></p>` : ''}
   ${its.length ? its.map(i => `<div class="parc"><div class="m"><div class="num">${br(i.date)}</div><div class="lbl">${i.kind === 'juros' ? 'Juros' : 'Parcela'} · ${i.pago ? 'paga' : diff(i.date) < 0 ? 'atrasada' : 'em aberto'}</div></div><b class="num">${brl(i.valor)}</b>
     ${edita() ? `<button class="pay ${i.pago ? 'done' : ''}" data-pay="${esc(dv.id)}|${esc(i.ref)}" aria-pressed="${i.pago}">${i.pago ? '✓ Pago' : 'Pagar'}</button>` : ''}</div>`).join('') : ''}
   ${edita() ? `<details style="margin-top:14px"><summary class="lbl" style="cursor:pointer;min-height:32px">Corrigir dados</summary>
     <form id="ef"><label for="en">Observação</label><textarea id="en" maxlength="300">${esc(dv.nota)}</textarea>
     ${dv.modelo !== 'parcelas' ? `<label for="ec">Capital (R$)</label><input id="ec" inputmode="decimal" value="${String(dv.capital).replace('.', ',')}">` : ''}
     ${dv.modelo === 'parcelas' ? dv.parcelas.map((p, k) => `<div class="two"><div><label for="pd${k}">Data ${k + 1}</label><input id="pd${k}" type="date" value="${p.date}"></div><div><label for="pv${k}">Valor ${k + 1}</label><input id="pv${k}" inputmode="decimal" value="${String(p.valor).replace('.', ',')}"></div></div>`).join('') : ''}
     <div class="acts"><button type="button" class="btn danger" data-act="apagar" data-id="${esc(dv.id)}">Excluir dívida</button><button class="btn pri">Salvar</button></div></form></details>` : ''}`);
  const ef = $('#ef'); if (ef) ef.onsubmit = e => {
    e.preventDefault(); dv.nota = $('#en').value.trim();
    if (dv.modelo !== 'parcelas') dv.capital = parseBRL($('#ec').value);
    else dv.parcelas.forEach((p, k) => { p.date = $('#pd' + k).value || p.date; p.valor = parseBRL($('#pv' + k).value) || p.valor; });
    save(); fechar(); render(); toast('Dados atualizados');
  };
}

let ND = {};
function novaDivida() {
  ND = {tipo: 'agiota', modelo: 'parcelas', freq: 'mensal'};
  const seg = (id, opts, v) => `<div class="seg" id="${id}">${opts.map(([k, l]) => `<button type="button" data-v="${k}" aria-pressed="${k === v}">${l}</button>`).join('')}</div>`;
  const pinta = () => {
    abrir(topo('Nova dívida') + `<p class="lbl">Registrar é um passo de honestidade. A ${NOMES[me === 'ed' ? 'ac' : 'ed']} vai ver um aviso.</p><form id="nf">
     <label for="nc">Com quem</label><input id="nc" maxlength="40" required value="${esc(ND.credor || '')}">
     <label>Tipo</label>${seg('ntipo', [['agiota', 'Agiota'], ['app', 'Aplicativo'], ['conhecido', 'Conhecido']], ND.tipo)}
     <label>Como se paga</label>${seg('nmod', [['parcelas', 'Parcelas'], ['juros', 'Juros mensais'], ['definir', 'A combinar']], ND.modelo)}
     ${ND.modelo === 'parcelas' ? `<div class="two"><div><label for="nv">Valor da parcela</label><input id="nv" inputmode="decimal" placeholder="R$" required></div><div><label for="nn">Nº de parcelas</label><input id="nn" type="number" min="1" max="60" value="1" required></div></div>
       <label for="nd">Primeiro vencimento</label><input id="nd" type="date" required value="${todayISO()}">
       <label>Repetição</label>${seg('nfreq', [['semanal', 'Semanal'], ['quinzenal', 'Quinzenal'], ['mensal', 'Mensal']], ND.freq)}`
     : `<label for="ncap">Capital (R$)</label><input id="ncap" inputmode="decimal" required>
       ${ND.modelo === 'juros' ? `<div class="two"><div><label for="nj">Juros por mês (R$)</label><input id="nj" inputmode="decimal" required></div><div><label for="ndia">Todo dia</label><input id="ndia" type="number" min="1" max="31" value="10" required></div></div>` : ''}`}
     <label for="nobs">Observação (opcional)</label><input id="nobs" maxlength="200">
     <label class="it2" style="margin-top:12px"><input type="checkbox" id="nant"> <span>Já existia antes (não é um empréstimo novo)</span></label>
     <div class="acts"><button class="btn pri">Registrar dívida</button></div></form>`);
    const keep = () => { ND.credor = $('#nc').value; };
    $('#ntipo').onclick = e => { const b = e.target.closest('button'); if (b) { keep(); ND.tipo = b.dataset.v; pinta(); } };
    $('#nmod').onclick = e => { const b = e.target.closest('button'); if (b) { keep(); ND.modelo = b.dataset.v; pinta(); } };
    if ($('#nfreq')) $('#nfreq').onclick = e => { const b = e.target.closest('button'); if (b) { ND.freq = b.dataset.v; $('#nfreq').querySelectorAll('button').forEach(x => x.setAttribute('aria-pressed', x === b)); } };
    $('#nf').onsubmit = e => {
      e.preventDefault();
      const credor = $('#nc').value.trim(), nota = $('#nobs').value.trim(); let dv;
      if (ND.modelo === 'parcelas') {
        const v = parseBRL($('#nv').value), n = Math.max(1, Math.min(60, +$('#nn').value || 1)), d0 = $('#nd').value; if (v <= 0) return $('#nv').focus();
        const datas = []; for (let i = 0; i < n; i++) datas.push(ND.freq === 'mensal' ? addMonths(d0, i) : addDays(d0, i * (ND.freq === 'semanal' ? 7 : 14)));
        dv = {id: uid(), credor, tipo: ND.tipo, modelo: 'parcelas', parcelas: parcelas(v, datas), nota, criadaEm: Date.now()};
      } else {
        const cap = parseBRL($('#ncap').value); if (cap <= 0) return $('#ncap').focus();
        dv = {id: uid(), credor, tipo: ND.tipo, modelo: ND.modelo, capital: cap, parcelas: [], nota, criadaEm: Date.now()};
        if (ND.modelo === 'juros') Object.assign(dv, {jurosMes: parseBRL($('#nj').value), diaJuros: Math.max(1, Math.min(31, +$('#ndia').value || 1)), inicioJuros: todayISO().slice(0, 8) + '01', jurosPagos: {}});
      }
      dv.por = me; if ($('#nant').checked) dv.inicial = true; D.dividas.push(dv);
      evento('nova-divida', `A ${NOMES[me]} registrou uma dívida ${dv.inicial ? 'que já existia' : 'nova'}: ${credor} (${TIPOS[dv.tipo]}), ${brl(original(dv))}.${eu() && !dv.inicial ? ' Ela escolheu contar — isso é coragem.' : ''}`);
      save(); fechar(); render(); toast('Dívida registrada. Obrigada por manter tudo às claras.');
    };
  };
  pinta();
}

function aperto() {
  let contou = null;
  const pinta = () => abrir(topo('Tudo bem sentir aperto') + `<div class="breath" aria-hidden="true"></div>
   <p style="text-align:center;margin:0 0 6px">Respira com o círculo. Antes de qualquer empréstimo, vamos dar <b>48 horas</b>.</p>
   <p class="lbl" style="text-align:center;margin:0 0 14px">Nada fica bloqueado. É só uma pausa para decidir com calma, acompanhada.</p>
   <label>Já contei para alguém hoje?</label>
   <div class="seg" id="ac"><button type="button" data-v="1" aria-pressed="${contou === true}">Sim, já contei</button><button type="button" data-v="0" aria-pressed="${contou === false}">Ainda não</button></div>
   ${contou === false ? '<p class="lbl" style="margin:8px 0 0">Que tal mandar uma mensagem curta para a ⟨B⟩ ou para alguém de confiança? Não precisa explicar tudo, só “estou num momento difícil”.</p>' : ''}
   <label for="an">Quer anotar algo? (opcional, a ⟨B⟩ vai ver)</label><textarea id="an" maxlength="280"></textarea>
   <div class="acts"><button class="btn co" data-act="reg-aperto" ${contou === null ? 'disabled style="opacity:.5"' : ''}>Registrar e começar a pausa</button></div>`);
  pinta();
  $('#sheetBody').onclick = e => {
    const b = e.target.closest('#ac button'); if (b) { const n = $('#an').value; contou = b.dataset.v === '1'; pinta(); $('#an').value = n; return; }
    if (e.target.closest('[data-act=reg-aperto]') && contou !== null) {
      const nota = $('#an').value.trim(), at = Date.now();
      D.apertos.unshift({id: uid(), at, contou, nota});
      evento('aperto', `A ⟨A⟩ apertou “Estou apertada” e começou uma pausa de 48 horas. ${contou ? 'Ela já tinha contado para alguém.' : 'Ela ainda não tinha contado para ninguém — talvez seja um bom momento para uma mensagem de apoio.'}`);
      save(); $('#sheetBody').onclick = null; fechar(); render(); toast('Pausa registrada. Você fez uma coisa importante agora.');
    }
  };
}

function menu() {
  abrir(topo('Mais opções') + `<p class="lbl">Os dados ficam só neste aparelho. Façam backups de vez em quando.</p>
   <div style="display:grid;gap:8px">
   <button class="btn wide" data-act="pdf">Gerar PDF (imprimir / salvar)</button>
   ${eu() ? `<button class="btn wide" data-act="exportar">Exportar backup (JSON)</button>
   <button class="btn wide" data-act="importar">Importar backup</button><input type="file" id="imp" accept=".txt,.json,text/plain,application/json" class="hide">
   <button class="btn wide" data-act="lista">Carregar lista inicial de dívidas</button>
   <button class="btn wide" data-act="contas">Importar contas</button><input type="file" id="cts" accept=".txt,.json,text/plain,application/json" class="hide"><input type="file" id="lst" accept=".txt,.json,text/plain,application/json" class="hide">` : ''}
   <div class="card" style="margin:4px 0"><h2>Juntar os dois celulares</h2><p class="lbl" style="margin:0 0 10px">Quem mexer manda o arquivo; quem recebe abre. As mudanças das duas se juntam.</p>
    <div style="display:grid;gap:8px"><button class="btn pri wide" data-act="pacote">Enviar para a ${NOMES[outra()]}</button><button class="btn wide" data-act="atualizar">Receber da ${NOMES[outra()]} (arquivo)</button>
     <p class="lbl" style="margin:6px 0 0">O arquivo não foi? Use texto:</p><div class="two" style="gap:8px"><button class="btn" data-act="copiar">Copiar para enviar</button><button class="btn" data-act="colar">Colar texto recebido</button></div><input type="file" id="pac2" accept=".txt,.json,text/plain,application/json" class="hide"></div></div>
   ${'Notification' in window ? `<button class="btn wide" data-act="notif">${Notification.permission === 'granted' ? 'Avisos do celular ativados' : 'Ativar avisos no celular'}</button>` : ''}
   <button class="btn wide ghost" data-act="sair">Sair (${NOMES[me]})</button></div>`);
  const pac2 = $('#pac2'); if (pac2) pac2.onchange = async () => { const f = pac2.files[0]; if (!f) return;
    try { const x = lerTexto(await f.text()); receberPacote(x); fechar(); render(); toast(`Pronto: o que a ${NOMES[x.de || 'ed']} mandou em ${br(iso(new Date(x.geradoEm)))} está junto com o daqui.`); }
    catch (e) { toast(e === 'mesmo' ? 'Esse arquivo saiu deste mesmo celular. Abra o que veio da outra.' : 'Esse arquivo não é do Juntas.'); } };
  const cts = $('#cts'); if (cts) cts.onchange = async () => {
    const f = cts.files[0]; if (!f) return;
    try { const x = JSON.parse(await f.text()); if (!x || x.tipo !== 'juntas-contas' || !Array.isArray(x.fixas)) throw 0;
      const ja = new Set(D.orcamento.fixas.map(c => c.nome.toLowerCase())), m0 = todayISO().slice(0, 7);
      const add = x.fixas.filter(c => c && c.nome && !ja.has(String(c.nome).toLowerCase())).slice(0, 100).map(c => ({id: uid(), nome: String(c.nome).slice(0, 40), valor: Number(c.valor) || 0, dia: c.dia >= 1 && c.dia <= 31 ? Math.round(c.dia) : null, pagos: c.paga ? {[x.mes || m0]: Date.now()} : {}}));
      D.orcamento.fixas.push(...add); save(); fechar(); view = 'orcamento'; mes = x.mes || m0; render(); scrollTo(0, 0);
      toast(add.length ? add.length + ' contas importadas. Confira os valores.' : 'Essas contas já estavam cadastradas.'); }
    catch (e) { toast('Não consegui ler esse arquivo de contas.'); }
  };
  const lst = $('#lst'); if (lst) lst.onchange = async () => {
    const f = lst.files[0]; if (!f) return;
    try { const novas = lerIniciais(JSON.parse(await f.text())), ja = new Set(D.dividas.map(d => d.credor.toLowerCase()));
      const add = novas.filter(d => !ja.has(d.credor.toLowerCase())); D.dividas.push(...add); save(); fechar(); render();
      toast(add.length ? add.length + ' dívidas carregadas.' : 'Essas dívidas já estavam cadastradas.'); }
    catch (e) { toast('Não consegui ler esse arquivo. Confira se é o juntas-dados-iniciais.json.'); }
  };
  const imp = $('#imp'); if (imp) imp.onchange = async () => {
    const f = imp.files[0]; if (!f) return;
    try { const x = JSON.parse(await f.text()); if (!x || x.tipo === 'juntas-pacote' || !Array.isArray(x.dividas) || !x.usuarios) throw 0; D = x; migrar(); save(); fechar(); render(); toast('Backup importado'); }
    catch (e) { toast('Esse arquivo não parece um backup do Juntas.'); }
  };
}
function exportar() {
  const blob = new Blob([JSON.stringify(D, null, 2)], {type: 'application/json'}), a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = 'juntas-backup-' + todayISO() + '.json'; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  toast('Backup salvo nos downloads');
}
/* ---------- juntar os dois celulares por arquivo (sem nuvem) ---------- */
const papel = () => D.modo === 'ac' ? 'ac' : 'ed', outra = () => papel() === 'ed' ? 'ac' : 'ed';
function pacote(comoTexto) {
  const base = {tipo: 'juntas-pacote', versao: 2, de: papel(), geradoEm: Date.now(), nomes: D.nomes, criadoEm: D.criadoEm,
    dividas: D.dividas, orcamento: {rendas: D.orcamento.rendas, fixas: D.orcamento.fixas}, lembretes: D.lembretes.filter(l => l.comp), eventos: D.eventos, apagados: D.apagados};
  if (papel() === 'ed') { // só o que a ⟨B⟩ pode ver; nunca a senha da ⟨A⟩, a quantia pessoal nem as faltas
    const sh = D.tratamento.compartilhar, agoraTs = agora();
    const cons = sh === 'nada' ? [] : D.tratamento.consultas.filter(c => c.status === 'fui' || (sh === 'datas' && c.status === 'marcada' && quando(c) > agoraTs))
      .map(c => sh === 'datas' ? {id: c.id, tipo: c.tipo, date: c.date, hora: c.hora || '', status: c.status} : {id: c.id, tipo: c.tipo, date: c.date, status: 'fui'});
    Object.assign(base, {usuarios: {ac: D.usuarios.ac}, apertos: D.apertos, checkins: D.checkins, progresso: D.progresso, tratamento: {compartilhar: sh, consultas: cons}});
  }
  if (comoTexto) return copiarTexto(JSON.stringify(base));
  fechar(); const nome = 'juntas-de-' + nmT(NOMES[papel()]).toLowerCase().replace(/[^a-z0-9]+/g, '') + '-' + todayISO() + '.txt', txt = JSON.stringify(base);
  let file = null; try { file = new File([txt], nome, {type: 'text/plain'}); } catch (e) {}
  const dica = `No celular da ${NOMES[outra()]}: ⋯ → Receber da ${NOMES[papel()]}.`;
  const baixar = () => { // plano B: salva em Downloads para mandar pelo WhatsApp como documento
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([txt], {type: 'text/plain'})); a.download = nome; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    abrir(topo('Arquivo salvo') + `<p>O arquivo <b>${esc(nome)}</b> foi para a pasta <b>Downloads</b> do celular.</p><p class="lbl">No WhatsApp, abra a conversa com a ${NOMES[outra()]}, toque no clipe 📎 → <b>Documento</b> e escolha esse arquivo.</p><p class="lbl">${esc(dica)}</p><div class="acts"><button class="btn pri" data-act="fechar">Entendi</button></div>`);
  };
  let pode = false; try { pode = !!(file && navigator.canShare && navigator.canShare({files: [file]})); } catch (e) {}
  if (pode) { navigator.share({files: [file], title: 'Juntas'}).then(() => toast('Enviado. ' + dica)).catch(e => { if (!e || e.name !== 'AbortError') baixar(); }); return; }
  baixar();
}
const lerTexto = t => { const a = String(t).indexOf('{'), b = String(t).lastIndexOf('}'); if (a < 0 || b < a) throw 0; return JSON.parse(String(t).slice(a, b + 1)); };
function copiarTexto(txt) { // caminho sem arquivo: copia, cola no WhatsApp, e a outra cola no Juntas dela
  const msg = 'Juntas: dados para juntar os celulares (não precisa ler). ' + txt, o = NOMES[outra()], eu2 = NOMES[papel()];
  const passo = `<ol class="lbl" style="padding-left:20px;margin:8px 0"><li>No WhatsApp, abra a conversa com a ${o}, <b>toque e segure</b> no campo de mensagem, toque em <b>Colar</b> e envie.</li><li>No celular da ${o}: toque e segure na mensagem → <b>Copiar</b>.</li><li>No Juntas dela: ⋯ → <b>Colar texto recebido</b> → Colar → Juntar.</li></ol>`;
  const manual = () => { abrir(topo('Copie o texto') + `<p class="lbl">Toque e segure no texto abaixo → <b>Selecionar tudo</b> → <b>Copiar</b>.</p><textarea id="cpt" readonly rows="6" style="width:100%;font-size:12px">${esc(msg)}</textarea>${passo}<div class="acts"><button class="btn pri" data-act="fechar">Pronto</button></div>`); const t = $('#cpt'); t.focus(); t.select(); };
  if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(msg).then(() => abrir(topo('Copiado ✓') + `<p>Os dados foram copiados.</p>${passo}<div class="acts"><button class="btn pri" data-act="fechar">Entendi</button></div>`)).catch(manual);
  else manual();
}
function colar(primeiraVez) {
  abrir(topo('Colar texto recebido') + `<p class="lbl">Copie a mensagem que começa com <b>“Juntas: dados…”</b> no WhatsApp (toque e segure → Copiar). Depois toque e segure no campo abaixo → <b>Colar</b>.</p>
   <textarea id="colt" rows="6" style="width:100%;font-size:12px" placeholder="Cole aqui"></textarea><div class="err" id="colerr"></div><div class="acts"><button class="btn pri" id="colok">Juntar</button></div>`);
  $('#colok').onclick = () => {
    let x; try { x = lerTexto($('#colt').value); } catch (e) { $('#colerr').textContent = 'Não reconheci esse texto. Confira se copiou a mensagem inteira.'; return; }
    try { if (primeiraVez) D = null; receberPacote(x); } catch (e) { if (primeiraVez) D = null; $('#colerr').textContent = e === 'mesmo' ? 'Esse texto saiu deste mesmo celular. Cole o que veio da outra.' : primeiraVez ? 'Esse texto precisa ter vindo do celular da primeira pessoa (⋯ → Enviar).' : 'Não reconheci esse texto.'; return; }
    fechar(); if (primeiraVez) { telaLogin(false); $('#pw').focus(); toast('Dados recebidos. Agora é só entrar.'); } else { render(); toast(`Pronto: o que a ${NOMES[x.de || 'ed']} mandou está junto com o daqui.`); }
  };
}
function receberPacote(x) { // junta o que veio do outro celular com o que já está aqui: em cada item, vale a mudança mais recente
  if (!x || x.tipo !== 'juntas-pacote' || !Array.isArray(x.dividas)) throw 0;
  const de = x.de || 'ed';
  if (!D) { if (de !== 'ed' || !x.usuarios || !x.usuarios.ac) throw 0; D = {versao: 1, modo: 'ac', nomes: x.nomes, usuarios: {ac: x.usuarios.ac}, dividas: [], eventos: [], apertos: [], lido: {}, criadoEm: x.criadoEm}; migrar(); }
  if (de === papel()) throw 'mesmo';
  const tomb = {...D.apagados}; for (const k in x.apagados || {}) tomb[k] = Math.max(tomb[k] || 0, x.apagados[k]);
  const junta = (c, meus, deles) => { const m = new Map(meus.map(y => [y.id, y])); for (const y of deles || []) { const a = m.get(y.id); if (!a || (y.em || 0) > (a.em || 0)) m.set(y.id, y); } return [...m.values()].filter(y => !(tomb[c + ':' + y.id] > (y.em || 0))); };
  D.dividas = junta('dividas', D.dividas, x.dividas);
  D.orcamento.rendas = junta('rendas', D.orcamento.rendas, x.orcamento && x.orcamento.rendas);
  D.orcamento.fixas = junta('fixas', D.orcamento.fixas, x.orcamento && x.orcamento.fixas);
  D.lembretes = junta('lembretes', D.lembretes.filter(l => l.dono !== de || (x.lembretes || []).some(y => y.id === l.id)), x.lembretes);
  D.eventos = junta('eventos', D.eventos, x.eventos).sort((a, b) => b.at - a.at).slice(0, 300);
  const velho = Date.now() - 180 * 864e5; for (const k in tomb) if (tomb[k] < velho) delete tomb[k]; D.apagados = tomb;
  if (de === 'ed') Object.assign(D, {nomes: x.nomes, usuarios: {ac: x.usuarios.ac}, apertos: x.apertos || [], checkins: x.checkins || [], progresso: x.progresso || {inicio: null}, tratamento: x.tratamento, pessoal: {semanal: 0, semanas: {}}, criadoEm: x.criadoEm});
  migrar(); try { localStorage.setItem(KEY, JSON.stringify(D)); } catch (e) {}
}
function pdf() {
  const t = totais(), ab = todos().filter(i => !i.pago);
  $('#print').innerHTML = nmH(`<h1>Juntas — resumo de dívidas</h1><div>Gerado em ${br(todayISO())}</div>
   <p>Total que falta: <b>${brl(t.devido)}</b> · Já pago: <b>${brl(t.pago)}</b> · Próximos 30 dias: <b>${brl(t.prox30)}</b></p>
   <p>Dias sem empréstimo novo: <b>${Math.max(0, -diff(ultimoEmprestimo().data))}</b> · Dívidas encerradas: <b>${quitadas().length} de ${D.dividas.length}</b></p><h2>Dívidas</h2><table><tr><th>Credor</th><th>Tipo</th><th class="r">Original</th><th class="r">Falta</th><th>Próx. venc.</th><th>Status</th></tr>
   ${D.dividas.map(dv => `<tr><td>${esc(dv.credor)}${dv.modelo === 'juros' ? ' (juros sobre capital)' : dv.modelo === 'definir' ? ' (a combinar)' : ''}</td><td>${TIPOS[dv.tipo]}</td><td class="r">${brl(original(dv))}</td><td class="r">${brl(falta(dv))}</td><td>${br(proximo(dv)?.date)}</td><td>${stTxt[status(dv)]}</td></tr>`).join('')}</table>
   <h2>Orçamento de ${esc(nomeMes(todayISO().slice(0, 7)))}</h2>${(o => `<p>Renda ${brl(o.renda)} · Contas fixas ${brl(o.fixas)} · Parcelas ${brl(o.dividas)} · ${o.antes < 0 ? 'Falta para fechar o mês' : 'Sobra'} (antes da quantia pessoal) ${brl(Math.abs(o.antes))}</p>`)(orc(todayISO().slice(0, 7)))}<h2>Vencimentos em aberto</h2><table><tr><th>Data</th><th>Credor</th><th class="r">Valor</th></tr>${ab.map(i => `<tr><td>${br(i.date)}</td><td>${esc(i.dv.credor)}${i.kind === 'juros' ? ' (juros)' : ''}</td><td class="r">${brl(i.valor)}</td></tr>`).join('')}</table>`);
  fechar(); setTimeout(() => window.print(), 100);
}

/* ---------- pagar ---------- */
function pagar(ref) {
  const [id, r] = ref.split('|'), dv = D.dividas.find(d => d.id === id); if (!dv) return;
  let antes;
  if (dv.modelo === 'parcelas') {
    const p = dv.parcelas.find(x => x.id === r); if (!p) return; antes = {...p};
    p.pago = !p.pago; p.pagoEm = p.pago ? Date.now() : null;
    if (p.pago) evento('pago', `A ${NOMES[me]} marcou como paga: ${dv.credor}, ${brl(p.valor)} (vencimento ${br(p.date)}).${dv.parcelas.every(x => x.pago) ? ' Essa dívida foi quitada!' : ''}`);
    save(); render(); if ($('#sheet').classList.contains('on')) detalhe(id);
    toast(p.pago ? (dv.parcelas.every(x => x.pago) ? `${dv.credor} quitada. Que conquista!` : 'Marcado como pago. Mais um passo.') : 'Pagamento desfeito', () => { Object.assign(p, antes); save(); render(); if ($('#sheet').classList.contains('on')) detalhe(id); });
  } else {
    const o = jurosOcorrencias(dv).find(x => x.k === r); if (!o) return;
    if (dv.jurosPagos[r]) { antes = dv.jurosPagos[r]; delete dv.jurosPagos[r]; }
    else { dv.jurosPagos[r] = {k: r, valor: o.valor, pagoEm: Date.now()}; evento('pago', `A ${NOMES[me]} pagou os juros de ${dv.credor}: ${brl(o.valor)} (${br(o.date)}).`); }
    save(); render(); if ($('#sheet').classList.contains('on')) detalhe(id);
    toast(dv.jurosPagos[r] ? 'Juros marcados como pagos.' : 'Pagamento desfeito', () => { if (antes) dv.jurosPagos[r] = antes; else delete dv.jurosPagos[r]; save(); render(); if ($('#sheet').classList.contains('on')) detalhe(id); });
  }
}

/* ---------- avisos do sistema (só com o app aberto, sem servidor) ---------- */
function lembretesSistema() {
  if (!('Notification' in window) || Notification.permission !== 'granted' || !me) return;
  const k = 'juntas-notif-' + todayISO(); try { if (localStorage.getItem(k)) return; localStorage.setItem(k, '1'); } catch (e) {}
  const l = me === 'ed' ? todos().filter(i => !i.pago && [0, 3].includes(diff(i.date))) : [];
  const lh = D.lembretes.filter(x => visivel(x) && !x.feito && x.data === todayISO());
  if (lh.length) try { new Notification('Juntas — para hoje', {body: lh.map(x => (x.hora ? x.hora + ' ' : '') + x.titulo).join('\n'), icon: 'icons/icon-192.png'}); } catch (e) {}
  if (l.length) try { new Notification('Juntas — lembrete', {body: l.map(i => `${diff(i.date) ? 'Em 3 dias' : 'Hoje'}: ${i.dv.credor} ${brl(i.valor)}`).join('\n'), icon: 'icons/icon-192.png'}); } catch (e) {}
}

/* ---------- toast ---------- */
let tt, desfazer;
function toast(m, fn) { $('#tmsg').textContent = nmT(m); desfazer = fn; $('#undo').classList.toggle('hide', !fn); $('#toast').classList.add('on'); clearTimeout(tt); tt = setTimeout(() => $('#toast').classList.remove('on'), 4500); }
$('#undo').onclick = () => { desfazer && desfazer(); $('#toast').classList.remove('on'); };

/* ---------- eventos ---------- */
document.addEventListener('click', e => {
  const t = e.target;
  const v2 = t.closest('[data-v2]'); if (v2) { view = v2.dataset.v2; render(); scrollTo(0, 0); return; }
  const v = t.closest('nav [data-v], .bell'); if (v) { view = v.dataset.v; render(); scrollTo(0, 0); return; }
  const ck = t.closest('[data-ck] button'); if (ck && CK) { const k = ck.parentElement.dataset.ck, raw = ck.dataset.v, v = k === 'humor' ? +raw : k === 'emprestimo' ? raw === 'true' : raw; CK[k] = (k === 'humor' && CK.humor === v) ? null : v; render(); return; }
  const lok = t.closest('[data-lbok]'); if (lok) { feitoLb(lok.dataset.lbok); return; }
  const lbv = t.closest('[data-lb]'); if (lbv) { verLb(lbv.dataset.lb); return; }
  const flb = t.closest('[data-flb]'); if (flb) { fLb = flb.dataset.flb; render(); return; }
  const sb2 = t.closest('[data-sub2]'); if (sb2) { sub2 = sb2.dataset.sub2; render(); return; }
  const sb = t.closest('[data-sub]'); if (sb) { sub = sb.dataset.sub; render(); return; }
  const tt = t.closest('#ttipo button'); if (tt && NT) { NT.tipo = tt.dataset.v; t.closest('#ttipo').querySelectorAll('button').forEach(x => x.setAttribute('aria-pressed', x === tt)); return; }
  const tsh = t.closest('#tshare button'); if (tsh && eu()) { D.tratamento.compartilhar = tsh.dataset.v; save(); render(); toast('Preferência salva'); return; }
  const tr = t.closest('[data-tr]'); if (tr && eu()) { marcarTrat(tr.dataset.tr); return; }
  const trx = t.closest('[data-trx]'); if (trx && eu()) { editarTrat(trx.dataset.trx); return; }
  const ms = t.closest('[data-mes]'); if (ms) { mes = addMonths(mes + '-01', +ms.dataset.mes).slice(0, 7); render(); return; }
  const fk = t.closest('[data-fxok]'); if (fk && edita()) { const x = D.orcamento.fixas.find(y => y.id === fk.dataset.fxok); if (!x) return; x.pagos ||= {}; const era = x.pagos[mes]; if (era) delete x.pagos[mes]; else x.pagos[mes] = Date.now(); save(); render(); toast(era ? x.nome + ': desmarcada' : x.nome + ': paga. Mais uma!', () => { if (era) x.pagos[mes] = era; else delete x.pagos[mes]; save(); render(); }); return; }
  const oi = t.closest('[data-oi]'); if (oi && edita()) { itemOrc(oi.dataset.oi); return; }
  const sm = t.closest('[data-sem]'); if (sm && eu()) { semanaSheet(sm.dataset.sem); return; }
  const f = t.closest('[data-f]'); if (f) { filtro = f.dataset.f; render(); return; }
  const p = t.closest('[data-pay]'); if (p) { if (edita()) pagar(p.dataset.pay); return; }
  const a = t.closest('[data-act]');
  if (a) {
    const act = a.dataset.act;
    if (act === 'fechar') fechar(); else if (act === 'menu') menu(); else if (act === 'aperto') aperto(); else if (act === 'nova') novaDivida(); else if (act === 'novo-lb') formLb(null);
    else if (act === 'sair') sair(); else if (act === 'salvar-ck' && CK && CK.contou && CK.emprestimo !== null) salvarCk(); else if (act === 'editar-ck') { const c = ckDe(segundaDe(todayISO())); CK = {contou: c.contou, emprestimo: c.emprestimo, humor: c.humor}; render(); } else if (act === 'exportar') exportar(); else if (act === 'importar') $('#imp').click(); else if (act === 'lista') $('#lst').click(); else if (act === 'contas') $('#cts').click(); else if (act === 'pdf') pdf();
    else if (act === 'pacote') pacote(); else if (act === 'copiar') pacote(true); else if (act === 'colar') colar(!me); else if (act === 'atualizar') $('#pac2').click(); else if (act === 'notif') Notification.requestPermission().then(() => { menu(); lembretesSistema(); });
    else if (act === 'apagar' && edita()) {
      const i = D.dividas.findIndex(d => d.id === a.dataset.id); if (i < 0) return; const [dv] = D.dividas.splice(i, 1);
      save(); fechar(); render(); toast(`${dv.credor} excluída`, () => { D.dividas.splice(i, 0, dv); save(); render(); });
    }
    return;
  }
  const d = t.closest('[data-d]'); if (d) detalhe(d.dataset.d);
  if (t.closest('[data-oi],[data-sem],[data-trx]')) return;
});
document.addEventListener('keydown', e => { if ((e.key === 'Enter' || e.key === ' ') && e.target.matches('[data-d],[data-oi],[data-sem],[data-trx],[data-lb]')) { e.preventDefault(); e.target.click(); } });
document.addEventListener('submit', e => {
  const f = e.target.closest('[data-add]'); if (f && edita()) { e.preventDefault(); const v = parseBRL(f.v.value); if (v <= 0) return f.v.focus(); D.orcamento[f.dataset.add].push({id: uid(), nome: f.n.value.trim(), valor: v}); save(); render(); toast('Adicionado'); return; }
  if (e.target.id === 'tf' && eu()) { e.preventDefault(); const d0 = $('#tdt').value, n = +$('#trep').value || 1; if (!d0) return;
    for (let i = 0; i < n; i++) D.tratamento.consultas.push({id: uid(), tipo: NT.tipo, date: addDays(d0, 7 * i), hora: $('#thr').value || '', status: 'marcada'});
    save(); render(); toast(n > 1 ? n + ' consultas marcadas' : 'Consulta marcada'); return; }
  if (e.target.id === 'pf' && eu()) { e.preventDefault(); const v = $('#pdi').value; if (v && v <= todayISO()) { D.progresso.inicio = v; save(); render(); toast('Data ajustada'); } return; }
  if (e.target.id === 'qs' && eu()) { e.preventDefault(); D.pessoal.semanal = parseBRL($('#qsv').value); save(); render(); toast('Quantia semanal salva'); }
});
window.addEventListener('storage', e => { if (e.key === KEY) { load(); render(); } });

/* ---------- início ---------- */
setInterval(relogioLb, 30e3); window.__abriu = Date.now();
load();
let s = null; try { s = sessionStorage.getItem(SKEY); } catch (e) {}
if (!D) telaLogin(true); else if (s && D.usuarios[s]) entrar(s); else telaLogin(false);
if ('serviceWorker' in navigator && location.protocol !== 'file:') navigator.serviceWorker.register('sw.js').catch(() => {});
})();
