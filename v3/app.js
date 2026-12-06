// =====================================================================
// Controle Financeiro v3
// Mesmos dados da versão anterior (Firestore users/<uid>/data/*):
//   transactions {items}, settings (ajustes), orcamento {limites, receitas}, saldos {items}, purchases {items}
// O extrato do banco é a fonte; lançar à mão é exceção.
// =====================================================================

// ---------- Utilitários ----------
const $ = sel => document.querySelector(sel);
const pad2 = n => String(n).padStart(2, '0');
const r2 = v => Math.round((Number(v) || 0) * 100) / 100;
const BRL = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
const BRL0 = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 0 });
const moeda = v => BRL.format(v || 0);
const moeda0 = v => BRL0.format(Math.round(v || 0));
const esc = s => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
const MESES_CURTOS = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
const DIAS_SEMANA = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'];

function parseDate(str) { if (!str) return new Date(0); const [d, m, y] = str.split('/'); return new Date(+y, +m - 1, +d); }
function fmtDate(d) { return `${pad2(d.getDate())}/${pad2(d.getMonth() + 1)}/${d.getFullYear()}`; }
function isoDe(str) { const [d, m, y] = str.split('/'); return `${y}-${m}-${d}`; }
function deIso(iso) { const [y, m, d] = iso.split('-'); return `${d}/${m}/${y}`; }
function inicioDia(d) { const x = new Date(d); x.setHours(0, 0, 0, 0); return x; }
function somarDias(d, n) { const x = new Date(d); x.setDate(x.getDate() + n); return x; }
function addMonths(date, n) {
  const d = new Date(date); const dia = d.getDate();
  d.setDate(1); d.setMonth(d.getMonth() + n);
  d.setDate(Math.min(dia, new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate()));
  return d;
}
function chaveMes(y, m) { const d = new Date(y, m - 1, 1); return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}`; }
function somarMeses(chave, n) { const [y, m] = chave.split('-').map(Number); return chaveMes(y, m + n); }
function chaveHoje() { const h = new Date(); return chaveMes(h.getFullYear(), h.getMonth() + 1); }
function chaveDaData(str) { const [, m, y] = (str || '').split('/'); return y ? `${y}-${m}` : ''; }
function nomeMes(chave, curto) { const [y, m] = chave.split('-'); return curto ? `${MESES_CURTOS[+m - 1]}/${y.slice(2)}` : `${MESES[+m - 1]} ${y}`; }
function diaNoMes(y, m, dia) { return Math.min(dia, new Date(y, m, 0).getDate()); }
function hojeStr() { return fmtDate(new Date()); }
function espacos(s) { return String(s || '').replace(/\s+/g, ' ').trim(); }
function chaveTexto(s) { return espacos(s).toLocaleLowerCase('pt-BR').normalize('NFD').replace(/[̀-ͯ]/g, ''); }
function titulo(s) {
  const peq = new Set(['da', 'de', 'do', 'das', 'dos', 'e']);
  return espacos(s).split(' ').map((w, i) => {
    if (!w) return w;
    const l = w.toLocaleLowerCase('pt-BR');
    if (i > 0 && peq.has(l)) return l;
    if (/^[A-Z]{2,3}$/.test(w)) return w;
    return l.split('-').map(p => p.replace(/^([^\p{L}]*)(\p{L})/u, (m, a, b) => a + b.toLocaleUpperCase('pt-BR'))).join('-');
  }).join(' ');
}
function capitalizar(s) { return s ? s.charAt(0).toLocaleUpperCase('pt-BR') + s.slice(1) : s; }

// ---------- Categorias e fontes (as mesmas da versão anterior) ----------
const CATS_DESPESA = ['Alimentação', 'Lazer', 'Uber', 'Bens Materiais', 'Esportes', 'Assinaturas', 'Barbearia', 'Negócios', 'Estudos', 'Remédio', 'Saúde', 'Moradia', 'Transporte', 'Familia', 'Outros'];
const CATS_RECEITA = ['GMAD', 'Apoio JG', 'Agência', 'Imediata Planejados', 'Outros'];
const ICONE_CAT = { 'Alimentação': '🍽️', 'Lazer': '🎟️', 'Uber': '🚗', 'Bens Materiais': '🛍️', 'Esportes': '🏐', 'Assinaturas': '🔁', 'Barbearia': '💈', 'Negócios': '💼',
  'Estudos': '📚', 'Remédio': '💊', 'Saúde': '🩺', 'Moradia': '🏠', 'Transporte': '⛽', 'Familia': '👨‍👩‍👧', 'Outros': '•', 'GMAD': '🏢', 'Apoio JG': '🤝', 'Agência': '📣', 'Imediata Planejados': '🪚' };
Object.assign(ICONE_CAT, { 'Transporte': '🚗', 'Lazer e Esportes': '🏐', 'Compras e Cuidados': '🛍️', 'Trabalho e Estudos': '💼', 'Saúde': '🩺', 'Casa': '🏠', 'Viagem': '✈️', 'Pets': '🐾', 'Presentes': '🎁', 'Investimentos': '📈' });
const icone = c => ICONE_CAT[c] || '•';
// Categoria que foi juntada em outra: devolve a atual ("Uber" → "Transporte")
function categoriaAtual(c, tipo) {
  const ap = S.ajustes?.apelidosCategoria || {};
  for (let i = 0; i < 6 && c && ap[tipo + '|' + c]; i++) c = ap[tipo + '|' + c];
  return c;
}
// Lista de categorias: a sua (salva nos ajustes) ou a padrão
function catsDo(tipo) {
  const c = S.ajustes?.categorias?.[tipo];
  return Array.isArray(c) && c.length ? c : (tipo === 'receita' ? CATS_RECEITA : CATS_DESPESA);
}
const FONTES_BASE = ['Neon Crédito', 'Neon Débito', 'Nubank Crédito', 'Nubank Débito', 'iFood Benefícios', 'Pix', 'Dinheiro', 'Outro'];
const CARTOES_PADRAO = [
  { id: 'neon', nome: 'Neon Crédito', fechamento: null, vencimento: null },
  { id: 'nubank', nome: 'Nubank Crédito', fechamento: null, vencimento: null },
];

// ---------- Estado ----------
const DEMO = new URLSearchParams(location.search).has('demo');
const S = {
  user: null, carregado: false, tab: 'inicio',
  txns: [], compras: [], saldos: [], fora: [],
  ajustes: { cartoes: null, faturasPagas: {}, legadoExcluido: [], regras: {}, meusNomes: [] },
  orc: { limites: null, receitas: [] },
  ana: { modo: 'mes', mes: chaveHoje(), ano: new Date().getFullYear(), filtro: 'todos', cat: '', busca: '', limite: 60, catAberta: '' },
  cart: { id: null, abertas: new Set() },
  imp: null,
};

// ---------- Firebase ----------
let db = null, auth = null;
if (!DEMO && typeof firebase !== 'undefined') {
  firebase.initializeApp({
    apiKey: 'AIzaSyBo7SXAhC03DQxmhzVcsVLRpNS2-32uR0M',
    authDomain: 'novocontrolefinanceiro-d25e2.firebaseapp.com',
    projectId: 'novocontrolefinanceiro-d25e2',
    storageBucket: 'novocontrolefinanceiro-d25e2.firebasestorage.app',
    messagingSenderId: '476495319915',
    appId: '1:476495319915:web:0f7a29268817e27448b22e',
  });
  auth = firebase.auth();
  db = firebase.firestore();
}
const docDo = nome => db.collection('users').doc(S.user.uid).collection('data').doc(nome);
async function ler(nome) { if (DEMO) return null; const s = await docDo(nome).get(); return s.exists ? s.data() : null; }
async function gravar(nome, dados) { if (DEMO) return; await docDo(nome).set(JSON.parse(JSON.stringify(dados))); }
const salvarTxns = () => gravar('transactions', { items: S.txns.filter(t => !t.legacy) });
const salvarAjustes = () => gravar('settings', S.ajustes);
const salvarSaldos = () => gravar('saldos', { items: S.saldos });
const salvarOrc = () => gravar('orcamento', { limites: S.orc.limites || limitesPadrao(), receitas: S.orc.receitas || [] });
const salvarCompras = () => gravar('purchases', { items: S.compras });
// O que não é pessoal (empresa ou de outra pessoa) fica guardado à parte: fora das contas, mas dá para revisar e trazer de volta
const salvarFora = () => gravar('fora', { items: S.fora });

function entrar() {
  const p = new firebase.auth.GoogleAuthProvider();
  auth.signInWithPopup(p).catch(e => toast(e.code === 'auth/popup-blocked' ? 'Pop-up bloqueado: permita pop-ups para este site.' : 'Erro ao entrar: ' + e.code));
}
function sair() { if (auth) auth.signOut(); }

async function carregar() {
  const [tx, aj, orc, sal, comp, fora] = await Promise.all([ler('transactions'), ler('settings'), ler('orcamento'), ler('saldos'), ler('purchases'), ler('fora')]);
  S.ajustes = { ...S.ajustes, ...(aj || {}) };
  if (!Array.isArray(S.ajustes.cartoes)) S.ajustes.cartoes = CARTOES_PADRAO.map(c => ({ ...c }));
  ['faturasPagas', 'regras', 'arquivos', 'ultimaImportacao'].forEach(k => { S.ajustes[k] = S.ajustes[k] || {}; });
  ['legadoExcluido', 'meusNomes'].forEach(k => { S.ajustes[k] = S.ajustes[k] || []; });
  const porId = new Map();
  (tx?.items || []).forEach(t => porId.set(t.id, t));
  const novos = [...porId.values()];
  const salvos = new Set(novos.map(t => t.id));
  const excl = new Set(S.ajustes.legadoExcluido);
  const legado = (typeof LEGACY_DATA !== 'undefined' ? LEGACY_DATA : []).map((t, i) => ({ ...t, id: t.id || `legacy_${i}` }))
    .filter(l => !salvos.has(l.id) && !excl.has(l.id));
  S.txns = [...legado, ...novos];
  S.orc = { limites: orc?.limites || null, receitas: orc?.receitas || [] };
  S.saldos = sal?.items || [];
  S.compras = comp?.items || [];
  S.fora = fora?.items || [];
  S.carregado = true;
}

// ---------- Regras de negócio ----------
function fontes() {
  const nomes = [...FONTES_BASE];
  S.ajustes.cartoes.forEach(c => { if (c.nome && !nomes.includes(c.nome)) nomes.unshift(c.nome); });
  S.txns.forEach(t => { if (t.source && !nomes.includes(t.source)) nomes.push(t.source); });
  return nomes;
}
function cartaoDaFonte(f) { return f ? S.ajustes.cartoes.find(c => c.nome === f) || null : null; }
function cartaoConfigurado(c) { return !!(c && c.fechamento >= 1 && c.fechamento <= 31 && c.vencimento >= 1 && c.vencimento <= 31); }
function faturaPelaData(c, dataStr) {
  const [d, m, y] = (dataStr || '').split('/').map(Number);
  if (!y) return null;
  if (!cartaoConfigurado(c)) return chaveMes(y, m);
  let mf = m + (d >= diaNoMes(y, m, c.fechamento) ? 1 : 0);
  if (c.vencimento <= c.fechamento) mf += 1;
  return chaveMes(y, mf);
}
function faturaDe(t) { const c = cartaoDaFonte(t.source); return c ? (t.fatura || faturaPelaData(c, t.date)) : null; }
function fechamentoDe(c, chave) {
  let [y, m] = chave.split('-').map(Number);
  if (c.vencimento <= c.fechamento) m -= 1;
  const k = chaveMes(y, m).split('-').map(Number);
  return new Date(k[0], k[1] - 1, diaNoMes(k[0], k[1], c.fechamento));
}
function vencimentoDe(c, chave) { const [y, m] = chave.split('-').map(Number); return new Date(y, m - 1, diaNoMes(y, m, c.vencimento)); }
function pagamentoFatura(c, chave) { return (S.ajustes.faturasPagas[c.id] || {})[chave] || null; }
function situacaoFatura(c, chave) {
  if (pagamentoFatura(c, chave)) return 'paga';
  const hoje = inicioDia(new Date());
  if (!cartaoConfigurado(c)) return chave < chaveHoje() ? 'fechada' : chave === chaveHoje() ? 'aberta' : 'futura';
  if (hoje >= fechamentoDe(c, chave)) return vencimentoDe(c, chave) < hoje ? 'vencida' : 'fechada';
  return hoje >= fechamentoDe(c, somarMeses(chave, -1)) ? 'aberta' : 'futura';
}
const ROTULO_FATURA = { paga: 'Paga', vencida: 'Vencida', fechada: 'A pagar', aberta: 'Aberta', futura: 'Próxima' };
function itensDaFatura(c, chave) { return S.txns.filter(t => t.source === c.nome && faturaDe(t) === chave).sort((a, b) => parseDate(a.date) - parseDate(b.date)); }
function totalItens(l) { return r2(l.reduce((s, t) => s + (t.type === 'receita' ? -t.value : t.value), 0)); }

const efetivado = t => ['efetivado', 'efetivada', 'liquidado'].includes(String(t.status || '').toLowerCase());
// Conta nos números: não é "Ajuste", já aconteceu, e foi efetivado (compra no cartão conta pela data da compra)
// Categorias que não são gasto pessoal (investimento no trabalho/negócio): ficam registradas, mas fora das contas
function catsFora() { return Array.isArray(S.ajustes.categoriasFora) ? S.ajustes.categoriasFora : ['Negócios', 'Trabalho e Estudos']; }
function aconteceu(t) {
  if (t.category === 'Ajuste') return false;
  if (inicioDia(parseDate(t.date)) > inicioDia(new Date())) return false;
  return efetivado(t) || !!cartaoDaFonte(t.source);
}
const investimento = t => t.type === 'despesa' && catsFora().includes(t.category);
function conta(t) { return aconteceu(t) && !investimento(t); }
// Quanto foi para as categorias "fora do pessoal" num intervalo
function investidoEntre(ini, fim) {
  const a = inicioDia(ini), b = inicioDia(fim);
  return r2(S.txns.filter(t => { const d = inicioDia(parseDate(t.date)); return d >= a && d <= b && aconteceu(t) && investimento(t); }).reduce((s, t) => s + t.value, 0));
}
function promover(t) { if (t.legacy) t.legacy = false; }
function limitesPadrao() {
  // Média dos 3 meses completos mais recentes que têm dados (mês sem dados não entra como "gastou zero")
  const h = new Date(), com = mesesComDados(), meses = [];
  for (let i = 1; i <= 12 && meses.length < 3; i++) { const k = chaveMes(h.getFullYear(), h.getMonth() + 1 - i); if (com.has(k)) meses.push(k); }
  const tot = {};
  S.txns.filter(t => t.type === 'despesa' && conta(t) && meses.includes(chaveDaData(t.date))).forEach(t => { tot[t.category] = (tot[t.category] || 0) + t.value; });
  const l = {}; catsDo('despesa').forEach(c => { l[c] = meses.length ? Math.round((tot[c] || 0) / meses.length) : 0; }); return l;
}
const limites = () => S.orc.limites || limitesPadrao();

// Resumo de um intervalo de datas
function noIntervalo(ini, fim) {
  const a = inicioDia(ini), b = inicioDia(fim);
  return S.txns.filter(t => { const d = inicioDia(parseDate(t.date)); return d >= a && d <= b && conta(t); });
}
function somar(l, tipo) { return r2(l.filter(t => t.type === tipo).reduce((s, t) => s + (t.value || 0), 0)); }
function porCategoria(l) {
  const o = {}; l.filter(t => t.type === 'despesa').forEach(t => { const c = t.category || 'Sem categoria'; o[c] = (o[c] || 0) + t.value; });
  return Object.entries(o).sort((a, b) => b[1] - a[1]);
}
// Receita líquida: do que entrou, abate os custos da empresa pagos com esse dinheiro (natureza "empresa")
// e o que você devolveu para a conta salário (natureza "devolucao"). "De terceiro" não abate: entra e sai fora.
function abatimentosEntre(ini, fim) {
  const a = inicioDia(ini), b = inicioDia(fim), o = { empresa: 0, devolucao: 0 };
  S.fora.forEach(t => { const d = inicioDia(parseDate(t.date)); if (t.type === 'despesa' && d >= a && d <= b && t.natureza in o) o[t.natureza] += t.value; });
  return { empresa: r2(o.empresa), devolucao: r2(o.devolucao), total: r2(o.empresa + o.devolucao) };
}
function receitaEntre(ini, fim, lista) {
  const bruta = somar(lista || noIntervalo(ini, fim), 'receita'), ab = abatimentosEntre(ini, fim);
  return { bruta, ...ab, liquida: r2(bruta - ab.total) };
}
function mesesComDados() {
  const s = new Set(); S.txns.forEach(t => { if (conta(t)) s.add(chaveDaData(t.date)); }); return s;
}

// ---------- Interface: utilidades ----------
function toast(msg) {
  const el = $('#toast'); el.textContent = msg; el.classList.add('on');
  clearTimeout(toast._t); toast._t = setTimeout(() => el.classList.remove('on'), 3200);
}
function abrirFolha(tituloTxt, corpo, { acao = '', aoFechar } = {}) {
  fecharFolha();
  const veu = document.createElement('div');
  veu.className = 'veu'; veu.id = 'veu';
  veu.innerHTML = `<div class="folha" role="dialog" aria-modal="true"><div class="puxador"></div>
    <div class="folha-cab"><button class="link-btn" onclick="fecharFolha()">Cancelar</button><h2>${esc(tituloTxt)}</h2><div>${acao}</div></div>
    <div class="folha-corpo">${corpo}</div></div>`;
  veu.addEventListener('click', e => { if (e.target === veu) fecharFolha(); });
  document.body.appendChild(veu);
  requestAnimationFrame(() => veu.classList.add('on'));
  veu._aoFechar = aoFechar;
}
function fecharFolha() { const v = $('#veu'); if (!v) return; v._aoFechar?.(); v.remove(); }
document.addEventListener('keydown', e => { if (e.key === 'Escape') fecharFolha(); });
window.addEventListener('scroll', () => $('#topbar').classList.toggle('rolou', scrollY > 4), { passive: true });

const ICONES_TAB = {
  inicio: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/></svg>',
  importar: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M12 3v12m0 0-4.5-4.5M12 15l4.5-4.5M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2"/></svg>',
  analise: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M5 20V11m7 9V4m7 16v-6"/></svg>',
  cartoes: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="2.5" y="5" width="19" height="14" rx="2.5"/><path d="M2.5 10h19"/></svg>',
};
const TABS = [['inicio', 'Início'], ['importar', 'Importar'], ['analise', 'Análise'], ['cartoes', 'Cartões']];
function irPara(tab) {
  if (tab !== S.tab) S.ana.revisao = false;
  S.tab = tab;
  try { localStorage.setItem('cf3_tab', tab); } catch {}
  desenhar();
  scrollTo({ top: 0 });
}
function desenharNav() {
  $('#nav').innerHTML = TABS.map(([k, r]) => `<button class="${S.tab === k ? 'ativo' : ''}" onclick="irPara('${k}')">${r}</button>`).join('');
  $('#tabbar').innerHTML = TABS.map(([k, r]) => `<button class="${S.tab === k ? 'ativo' : ''}" onclick="irPara('${k}')">${ICONES_TAB[k]}${r}</button>`).join('');
  $('#usuario').innerHTML = S.user ? `${S.user.photoURL ? `<img src="${esc(S.user.photoURL)}" alt=""/>` : ''}<button class="link-btn" onclick="sair()">Sair</button>` : '';
}
function desenhar() {
  desenharNav();
  const app = $('#app');
  if (!S.user) {
    $('#fab').classList.add('hide');
    app.innerHTML = `<div class="login"><div><div class="marca-ico">$</div><h1>Controle Financeiro</h1>
      <p class="muted">Seus gastos pessoais, direto do extrato do banco.</p><br><button class="btn pri" onclick="entrar()">Entrar com Google</button></div></div>`;
    return;
  }
  if (!S.carregado) { app.innerHTML = '<div class="login"><div class="muted">Carregando seus dados…</div></div>'; return; }
  $('#fab').classList.toggle('hide', S.tab === 'importar');
  ({ inicio: telaInicio, importar: telaImportar, analise: telaAnalise, cartoes: telaCartoes })[S.tab]();
}
