// =====================================================================
// Cartões e faturas, importação de extrato com revisão e tela Revisar.
// Carregado depois do script principal: usa allTxns, allPurchases, userDoc,
// saveTransactions, savePurchases, fmtCurrency, parseDate, addMonths, esc,
// _toTitlePt, _normalizeKey, normalizeStatus, getCats, showToast...
// =====================================================================

const MESES_CURTOS = ['jan','fev','mar','abr','mai','jun','jul','ago','set','out','nov','dez'];
const pad2 = n => String(n).padStart(2, '0');
const r2 = v => Math.round((Number(v) || 0) * 100) / 100;
const escA = s => esc(String(s ?? '')).replace(/"/g, '&quot;');
const FONTES_BASE = [...SOURCES];

// ---------------------------------------------------------------------
// Ajustes guardados no Firestore (users/<uid>/data/settings)
// ---------------------------------------------------------------------
let ajustes = { cartoes: null, faturasPagas: {}, legadoExcluido: [], regras: {}, meusNomes: [] };

const CARTOES_PADRAO = [
  { id: 'neon', nome: 'Neon Crédito', fechamento: null, vencimento: null },
  { id: 'nubank', nome: 'Nubank Crédito', fechamento: null, vencimento: null },
];

async function carregarAjustes() {
  try {
    const snap = await userDoc('settings').get();
    if (snap.exists) ajustes = { ...ajustes, ...snap.data() };
  } catch {}
  if (!Array.isArray(ajustes.cartoes)) ajustes.cartoes = CARTOES_PADRAO.map(c => ({ ...c }));
  ajustes.faturasPagas = ajustes.faturasPagas || {};
  ajustes.legadoExcluido = ajustes.legadoExcluido || [];
  ajustes.regras = ajustes.regras || {};
  ajustes.meusNomes = ajustes.meusNomes || [];
  atualizarFontes();
}

async function salvarAjustes() {
  await userDoc('settings').set(JSON.parse(JSON.stringify(ajustes)));
}

function dedupePorId(lista) {
  const porId = new Map();
  lista.forEach(t => porId.set(t.id, t)); // o último salvo vale
  return [...porId.values()];
}

function atualizarFontes() {
  const nomes = [...FONTES_BASE];
  ajustes.cartoes.forEach(c => { if (c.nome && !nomes.includes(c.nome)) nomes.splice(0, 0, c.nome); });
  SOURCES.splice(0, SOURCES.length, ...nomes);
  if (document.getElementById('txn-source')) populateSourceSelects();
}

// Fontes da lista + as que aparecem nos lançamentos (ex.: "Nubank Ju" do histórico)
function fontesTodas() {
  const extras = new Set();
  allTxns.forEach(t => { if (t.source && !SOURCES.includes(t.source)) extras.add(t.source); });
  return [...SOURCES, ...[...extras].sort()];
}
function opcoesFonte(atual, comVazio = true) {
  const lista = fontesTodas();
  if (atual && !lista.includes(atual)) lista.push(atual);
  return (comVazio ? '<option value="">—</option>' : '') +
    lista.map(s => `<option value="${escA(s)}"${s === atual ? ' selected' : ''}>${esc(s)}</option>`).join('');
}

function preencherAnos() {
  const anos = new Set([String(new Date().getFullYear())]);
  allTxns.forEach(t => { const y = (t.date || '').split('/')[2]; if (y && /^\d{4}$/.test(y)) anos.add(y); });
  const lista = [...anos].sort();
  const fy = document.getElementById('filter-year');
  if (fy) {
    const vfy = fy.value;
    fy.innerHTML = '<option value="">Ano</option>' + lista.map(y => `<option value="${y}">${y}</option>`).join('');
    fy.value = vfy;
  }
}

function abaAtiva(nome) { return document.getElementById('panel-' + nome)?.classList.contains('active'); }
function atualizarTelas() {
  preencherAnos();
  updateHeader();
  renderHistory();
  renderPurchasesList();
  if (abaAtiva('faturas')) renderFaturas();
  if (abaAtiva('revisar')) renderRevisar(true);
  if (abaAtiva('analise') && typeof renderAnalise === 'function') renderAnalise();
  if (abaAtiva('orcamento') && typeof renderOrcamento === 'function') renderOrcamento();
  if (abaAtiva('saldo') && typeof renderSaldo === 'function') renderSaldo();
}

// Lançamento do histórico embutido vira lançamento salvo ao ser alterado.
function promover(t) { if (t.legacy) t.legacy = false; }

async function excluirLancamentos(lista) {
  const remover = new Set(lista);
  const antes = allTxns;
  const antesLeg = [...ajustes.legadoExcluido];
  allTxns = allTxns.filter(t => !remover.has(t));
  const legados = lista.filter(t => String(t.id || '').startsWith('legacy_')).map(t => t.id);
  try {
    await saveTransactions(allTxns);
    if (legados.length) {
      ajustes.legadoExcluido = [...new Set([...ajustes.legadoExcluido, ...legados])];
      await salvarAjustes();
    }
    // Compra parcelada sem nenhuma parcela sobrando sai da lista
    const comParcela = new Set(allTxns.map(t => t.purchase_id).filter(Boolean));
    const sobra = allPurchases.filter(p => !p.id || comParcela.has(p.id));
    if (sobra.length !== allPurchases.length) { allPurchases = sobra; await savePurchases(allPurchases); }
  } catch (e) {
    allTxns = antes;
    ajustes.legadoExcluido = antesLeg;
    throw e;
  }
  atualizarTelas();
}

async function excluirCompra(id) {
  const p = allPurchases.find(x => x.id === id);
  if (!p) return;
  const parc = allTxns.filter(t => t.purchase_id === id);
  if (!confirm(`Excluir a compra "${p.description}" e as ${parc.length} parcelas dela? Não dá para desfazer.`)) return;
  const antesT = allTxns, antesP = allPurchases;
  allTxns = allTxns.filter(t => t.purchase_id !== id);
  allPurchases = allPurchases.filter(x => x.id !== id);
  try {
    await saveTransactions(allTxns);
    await savePurchases(allPurchases);
  } catch (e) {
    allTxns = antesT; allPurchases = antesP;
    showToast('Erro ao excluir. Tente novamente.', 'error');
    return;
  }
  atualizarTelas();
  showToast('Compra e parcelas excluídas.', 'success');
}

// ---------------------------------------------------------------------
// Cartões e faturas
// Fatura = mês em que ela VENCE ("2026-12"). Compra a partir do dia de
// fechamento vai para a fatura seguinte. Vencimento antes do fechamento
// (ex.: fecha 25, vence 5) = vence no mês seguinte ao fechamento.
// ---------------------------------------------------------------------
function cartaoDaFonte(fonte) { return fonte ? ajustes.cartoes.find(c => c.nome === fonte) || null : null; }
function cartaoConfigurado(c) { return !!(c && c.fechamento >= 1 && c.fechamento <= 31 && c.vencimento >= 1 && c.vencimento <= 31); }
function chaveMes(y, m) { const d = new Date(y, m - 1, 1); return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}`; }
function somarMeses(chave, n) { const [y, m] = chave.split('-').map(Number); return chaveMes(y, m + n); }
function diaNoMes(y, m, dia) { return Math.min(dia, new Date(y, m, 0).getDate()); }
function nomeFatura(chave) { if (!chave) return ''; const [y, m] = chave.split('-'); return `${MESES_CURTOS[+m - 1]}/${y}`; }
function chaveHoje() { const h = new Date(); return chaveMes(h.getFullYear(), h.getMonth() + 1); }
function hojeStr() { return fmtDate(new Date()); }

function faturaPelaData(c, dataStr) {
  const [d, m, y] = (dataStr || '').split('/').map(Number);
  if (!y) return null;
  if (!cartaoConfigurado(c)) return chaveMes(y, m);
  let mesFech = m + (d >= diaNoMes(y, m, c.fechamento) ? 1 : 0);
  if (c.vencimento <= c.fechamento) mesFech += 1;
  return chaveMes(y, mesFech);
}
// Fatura do lançamento: a gravada (parcela ou movida à mão) ou a calculada pela data.
function faturaDe(t) {
  const c = cartaoDaFonte(t.source);
  if (!c) return null;
  return t.fatura || faturaPelaData(c, t.date);
}
function fechamentoDe(c, chave) {
  let [y, m] = chave.split('-').map(Number);
  if (c.vencimento <= c.fechamento) m -= 1;
  const k = chaveMes(y, m).split('-').map(Number);
  return new Date(k[0], k[1] - 1, diaNoMes(k[0], k[1], c.fechamento));
}
function vencimentoDe(c, chave) {
  const [y, m] = chave.split('-').map(Number);
  return new Date(y, m - 1, diaNoMes(y, m, c.vencimento));
}
function pagamentoFatura(c, chave) { return (ajustes.faturasPagas[c.id] || {})[chave] || null; }
function situacaoFatura(c, chave) {
  if (pagamentoFatura(c, chave)) return 'paga';
  const hoje = startOfDay(new Date());
  if (!cartaoConfigurado(c)) return chave < chaveHoje() ? 'fechada' : chave === chaveHoje() ? 'aberta' : 'futura';
  if (hoje >= fechamentoDe(c, chave)) return vencimentoDe(c, chave) < hoje ? 'vencida' : 'fechada';
  return hoje >= fechamentoDe(c, somarMeses(chave, -1)) ? 'aberta' : 'futura';
}
const ROTULO_SITUACAO = { paga: 'Paga', vencida: 'Vencida', fechada: 'Fechada · a pagar', aberta: 'Aberta', futura: 'Próxima' };

// Parcelas: centavos certos (a sobra vai nas primeiras) e mês sem pular.
function dividirParcelas(total, n) {
  const centavos = Math.round(total * 100);
  const base = Math.floor(centavos / n);
  const resto = centavos - base * n;
  return Array.from({ length: n }, (_, i) => (base + (i < resto ? 1 : 0)) / 100);
}
function gerarParcelas({ desc, total, n, dataISO, cat, source, purchaseId }) {
  const [y, m, d] = dataISO.split('-').map(Number);
  const valores = dividirParcelas(total, n);
  const cartao = cartaoDaFonte(source);
  const primeira = cartaoConfigurado(cartao) ? faturaPelaData(cartao, `${pad2(d)}/${pad2(m)}/${y}`) : null;
  const hoje = startOfDay(new Date());
  const agora = Date.now();
  return valores.map((v, i) => {
    const dt = addMonths(new Date(y, m - 1, d), i);
    const t = {
      id: `txn_${agora}_${i}`, date: fmtDate(dt), description: desc, category: cat, value: v,
      source, type: 'despesa', status: 'pendente', purchase_id: purchaseId,
      installment: `${i + 1}/${n}`, legacy: false,
    };
    if (primeira) {
      t.fatura = somarMeses(primeira, i);
      if (pagamentoFatura(cartao, t.fatura)) t.status = 'efetivado';
    } else if (!cartao && dt <= hoje) {
      t.status = 'efetivado';
    }
    return t;
  });
}

// Parcelas antigas com o mês pulado (compra do dia 29 a 31) ou centavos quebrados
function parcelasParaCorrigir() {
  const lista = [];
  allPurchases.filter(p => p.id && p.date && p.installments).forEach(p => {
    const [d, m, y] = p.date.split('/').map(Number);
    const valores = dividirParcelas(p.total_value, p.installments);
    allTxns.filter(t => t.purchase_id === p.id).forEach(t => {
      const k = parseInt((t.installment || '').split('/')[0], 10);
      if (!k || k > valores.length) return;
      const data = fmtDate(addMonths(new Date(y, m - 1, d), k - 1));
      const valor = valores[k - 1];
      if (t.date !== data || Math.abs(t.value - valor) > 0.0001) lista.push({ t, data, valor });
    });
  });
  return lista;
}
function renderAvisoParcelas() {
  const el = document.getElementById('parcelas-aviso');
  if (!el) return;
  const lista = parcelasParaCorrigir();
  el.innerHTML = lista.length ? `
    <div class="fx-aviso">
      <div><b>${lista.length} parcela(s) com data ou centavos errados</b> (erro antigo: compra do dia 29 a 31 pulava um mês, e o valor não era arredondado).</div>
      <button class="btn btn-primary btn-sm" onclick="corrigirParcelasAntigas()">Corrigir</button>
    </div>` : '';
}
async function corrigirParcelasAntigas() {
  const lista = parcelasParaCorrigir();
  if (!lista.length) return;
  const antes = lista.map(x => ({ t: x.t, date: x.t.date, value: x.t.value }));
  lista.forEach(x => { x.t.date = x.data; x.t.value = x.valor; });
  try { await saveTransactions(allTxns); }
  catch (e) {
    antes.forEach(a => { a.t.date = a.date; a.t.value = a.value; });
    showToast('Erro ao salvar. Tente novamente.', 'error'); return;
  }
  atualizarTelas();
  showToast(`${lista.length} parcela(s) corrigida(s).`, 'success');
}

// Dica no Novo lançamento: em qual fatura a compra entra
function aoMudarFonteLancamento(soData) {
  const fonte = document.getElementById('txn-source').value;
  const data = document.getElementById('txn-date').value;
  const el = document.getElementById('txn-fatura-hint');
  const c = cartaoDaFonte(fonte);
  if (!soData) document.getElementById('txn-status').value = c ? 'pendente' : 'efetivado';
  if (!c || !data) { el.innerHTML = ''; return; }
  if (!cartaoConfigurado(c)) {
    el.innerHTML = `<span class="fx-dica-alerta">Sem os dias de fechamento e vencimento do ${esc(c.nome)}: configure na aba Faturas.</span>`;
    return;
  }
  const [y, m, d] = data.split('-');
  const f = faturaPelaData(c, `${d}/${m}/${y}`);
  el.innerHTML = `💳 Entra na fatura de <b>${nomeFatura(f)}</b> · vence ${fmtDate(vencimentoDe(c, f))}. Fica pendente até você marcar a fatura como paga.`;
}

// ---------------------------------------------------------------------
// Aba Faturas
// ---------------------------------------------------------------------
let fxCartao = null;
let fxAbertas = new Set();

function itensDaFatura(c, chave) {
  return allTxns.filter(t => t.source === c.nome && faturaDe(t) === chave)
    .sort((a, b) => parseDate(a.date) - parseDate(b.date));
}
function totalItens(lista) {
  return r2(lista.reduce((s, t) => s + (t.type === 'receita' ? -t.value : t.value), 0));
}

function renderFaturas() {
  const root = document.getElementById('faturas-root');
  if (!ajustes.cartoes.length) {
    root.innerHTML = `<div class="card"><div class="empty">Nenhum cartão cadastrado.<br><br>
      <button class="btn btn-primary btn-sm" onclick="abrirCartoes()">Cadastrar cartão</button></div></div>`;
    return;
  }
  if (!fxCartao || !ajustes.cartoes.some(c => c.id === fxCartao)) fxCartao = ajustes.cartoes[0].id;
  const c = ajustes.cartoes.find(x => x.id === fxCartao);

  const chips = ajustes.cartoes.map(x =>
    `<button class="chip-btn ${x.id === fxCartao ? 'chip-active' : ''}" onclick="fxCartao='${x.id}';fxAbertas=new Set();renderFaturas()">${esc(x.nome)}</button>`).join('');

  const meses = new Set();
  allTxns.forEach(t => { if (t.source === c.nome) { const f = faturaDe(t); if (f) meses.add(f); } });
  const hoje = chaveHoje();
  [0, 1].forEach(i => meses.add(somarMeses(hoje, i)));
  const faturas = [...meses].sort().reverse().map(chave => {
    const itens = itensDaFatura(c, chave);
    return { chave, itens, total: totalItens(itens), situacao: situacaoFatura(c, chave) };
  });

  const config = cartaoConfigurado(c)
    ? `<span class="fx-cfg">Fecha dia ${c.fechamento} · vence dia ${c.vencimento}</span>`
    : '';
  const aviso = cartaoConfigurado(c) ? '' : `
    <div class="fx-aviso">
      <div><b>Falta informar o dia de fechamento e o de vencimento do ${esc(c.nome)}.</b> Sem isso, cada compra fica na fatura do mês em que foi feita, o que pode não ser o mês em que você paga.</div>
      <button class="btn btn-primary btn-sm" onclick="abrirCartoes()">Informar agora</button>
    </div>`;

  const aPagar = faturas.filter(f => f.situacao === 'fechada' || f.situacao === 'vencida').reduce((s, f) => s + f.total, 0);
  const aberta = faturas.find(f => f.situacao === 'aberta');
  const futuras = faturas.filter(f => f.situacao === 'futura').reduce((s, f) => s + f.total, 0);
  const kpi = (rot, val, sub) => `<div class="metric-card"><div class="mc-label">${rot}</div><div class="mc-val">${fmtCurrency(val)}</div><div class="mc-sub">${sub || ''}</div></div>`;

  // Abre a fatura em aberto (ou a primeira a pagar) na primeira vez
  if (!fxAbertas.size) {
    const alvo = faturas.find(f => f.situacao === 'fechada' || f.situacao === 'vencida') || aberta;
    if (alvo) fxAbertas.add(alvo.chave);
  }

  const linhas = faturas.map(f => {
    const aberto = fxAbertas.has(f.chave);
    const venc = cartaoConfigurado(c) ? `vence ${fmtDate(vencimentoDe(c, f.chave))}` : '';
    const periodo = cartaoConfigurado(c)
      ? `compras de ${fmtDate(fechamentoDe(c, somarMeses(f.chave, -1)))} a ${fmtDate(addDays(fechamentoDe(c, f.chave), -1))}` : '';
    const pago = pagamentoFatura(c, f.chave);
    const corpo = aberto ? `
      <div class="fx-itens">
        ${f.itens.length ? `<table><thead><tr><th>Data</th><th>Descrição</th><th>Categoria</th><th style="text-align:right">Valor</th><th style="text-align:center">Mover</th></tr></thead><tbody>
        ${f.itens.map(t => `<tr>
          <td style="white-space:nowrap">${t.date}</td>
          <td>${t.installment ? `<span class="badge badge-parcelado">${t.installment}</span> ` : ''}${esc(t.description || '')}${t.fatura && !t.purchase_id ? ' <span class="badge badge-legacy" title="Fatura escolhida à mão">movida</span>' : ''}</td>
          <td style="font-size:12px;color:var(--text-2)">${esc(t.category || '')}</td>
          <td style="text-align:right" class="${t.type === 'receita' ? 'val-pos' : 'val-neg'}">${t.type === 'receita' ? '−' : ''}${fmtCurrency(t.value)}</td>
          <td style="text-align:center;white-space:nowrap">
            <button class="btn-action btn-edit" title="Fatura anterior" onclick="moverFatura('${t.id}',-1)">‹</button>
            <button class="btn-action btn-edit" title="Fatura seguinte" onclick="moverFatura('${t.id}',1)">›</button>
          </td></tr>`).join('')}
        </tbody></table>` : '<div class="empty" style="padding:16px">Nada nesta fatura.</div>'}
        <div class="fx-rodape">
          ${pago ? `<span>Paga em ${pago.em}${pago.valor != null ? ' · ' + fmtCurrency(pago.valor) : ''}</span>
            <button class="btn btn-outline btn-sm" onclick="desfazerPagamento('${f.chave}')">Desfazer pagamento</button>`
          : f.itens.length ? `<span>Ao marcar como paga, os ${f.itens.length} itens ficam efetivados. O pagamento não entra como gasto (as compras já contam).</span>
            <button class="btn btn-primary btn-sm" onclick="marcarFaturaPaga('${f.chave}')">Marcar como paga</button>` : ''}
        </div>
      </div>` : '';
    return `<div class="fx-fatura fx-${f.situacao} ${aberto ? 'aberta' : ''}">
      <div class="fx-cab" onclick="alternarFatura('${f.chave}')">
        <div><div class="fx-mes">${nomeFatura(f.chave)}</div><div class="fx-sub">${[venc, periodo].filter(Boolean).join(' · ')}</div></div>
        <div class="fx-dir"><span class="fx-tag">${ROTULO_SITUACAO[f.situacao]}</span>
          <span class="fx-total">${fmtCurrency(f.total)}</span><span class="fx-qtd">${f.itens.length} itens</span></div>
      </div>${corpo}</div>`;
  }).join('');

  root.innerHTML = `
    <div class="fx-topo"><div class="fx-chips">${chips}</div>${config}
      <button class="btn btn-outline btn-sm" onclick="abrirCartoes()">⚙ Cartões</button></div>
    ${aviso}
    <div class="summary-grid">
      ${kpi('Fechadas a pagar', aPagar, 'faturas fechadas sem pagamento')}
      ${kpi('Fatura aberta', aberta ? aberta.total : 0, aberta ? `${nomeFatura(aberta.chave)} · ainda recebe compras` : '')}
      ${kpi('Próximas faturas', futuras, 'parcelas já lançadas')}
      ${kpi('Compras no cartão este ano', allTxns.filter(t => t.source === c.nome && t.type === 'despesa' && (t.date || '').endsWith('/' + new Date().getFullYear())).reduce((s, t) => s + t.value, 0), 'pela data da compra')}
    </div>
    <div class="fx-lista">${linhas}</div>`;
}

function alternarFatura(chave) {
  if (fxAbertas.has(chave)) fxAbertas.delete(chave); else fxAbertas.add(chave);
  renderFaturas();
}

async function moverFatura(id, delta) {
  const t = allTxns.find(x => x.id === id);
  if (!t) return;
  const antes = t.fatura, antesLeg = t.legacy;
  const nova = somarMeses(faturaDe(t), delta);
  t.fatura = nova; promover(t);
  try { await saveTransactions(allTxns); }
  catch (e) { if (antes) t.fatura = antes; else delete t.fatura; t.legacy = antesLeg; showToast('Erro ao salvar.', 'error'); return; }
  fxAbertas.add(nova);
  atualizarTelas();
  showToast(`Movido para a fatura de ${nomeFatura(nova)}.`, 'success');
}

async function marcarFaturaPaga(chave) {
  const c = ajustes.cartoes.find(x => x.id === fxCartao);
  const itens = itensDaFatura(c, chave);
  const total = totalItens(itens);
  const resp = prompt(`Fatura de ${nomeFatura(chave)} do ${c.nome}: ${fmtCurrency(total)}.\nData do pagamento (dd/mm/aaaa):`, hojeStr());
  if (resp === null) return;
  if (!/^\d{2}\/\d{2}\/\d{4}$/.test(resp.trim())) { showToast('Data inválida. Use dd/mm/aaaa.', 'error'); return; }
  const antes = itens.map(t => ({ t, status: t.status, legacy: t.legacy }));
  itens.forEach(t => { t.status = 'efetivado'; promover(t); });
  ajustes.faturasPagas[c.id] = { ...(ajustes.faturasPagas[c.id] || {}), [chave]: { em: resp.trim(), valor: total } };
  try { await saveTransactions(allTxns); await salvarAjustes(); }
  catch (e) {
    antes.forEach(a => { a.t.status = a.status; a.t.legacy = a.legacy; });
    delete ajustes.faturasPagas[c.id][chave];
    showToast('Erro ao salvar.', 'error'); return;
  }
  atualizarTelas();
  showToast(`Fatura de ${nomeFatura(chave)} marcada como paga.`, 'success');
}

async function desfazerPagamento(chave) {
  const c = ajustes.cartoes.find(x => x.id === fxCartao);
  if (!confirm(`Desfazer o pagamento da fatura de ${nomeFatura(chave)}? Os itens voltam para pendente.`)) return;
  const itens = itensDaFatura(c, chave);
  const pago = ajustes.faturasPagas[c.id][chave];
  itens.forEach(t => { t.status = 'pendente'; promover(t); });
  delete ajustes.faturasPagas[c.id][chave];
  try { await saveTransactions(allTxns); await salvarAjustes(); }
  catch (e) { ajustes.faturasPagas[c.id][chave] = pago; itens.forEach(t => { t.status = 'efetivado'; }); showToast('Erro ao salvar.', 'error'); return; }
  atualizarTelas();
}

// Cadastro de cartões (modal)
let cartoesEdicao = [];
function abrirCartoes() {
  cartoesEdicao = ajustes.cartoes.map(c => ({ ...c, nomeAntigo: c.nome }));
  desenharCartoes();
  document.getElementById('cartoes-modal').classList.add('open');
}
function fecharCartoes() { document.getElementById('cartoes-modal').classList.remove('open'); }
function desenharCartoes() {
  document.getElementById('cartoes-body').innerHTML = `
    <p class="fx-sub" style="margin-bottom:12px">O nome do cartão é a <b>Fonte</b> dos lançamentos. Fechamento = dia em que a fatura fecha (compra nesse dia já vai para a próxima). Vencimento = dia de pagar.</p>
    <table class="cx-tab"><thead><tr><th>Cartão (fonte)</th><th>Fecha dia</th><th>Vence dia</th><th></th></tr></thead><tbody>
    ${cartoesEdicao.map((c, i) => `<tr>
      <td><input list="cx-fontes" value="${escA(c.nome)}" oninput="cartoesEdicao[${i}].nome=this.value"/></td>
      <td><input type="number" min="1" max="31" value="${c.fechamento ?? ''}" oninput="cartoesEdicao[${i}].fechamento=this.value?+this.value:null" style="width:80px"/></td>
      <td><input type="number" min="1" max="31" value="${c.vencimento ?? ''}" oninput="cartoesEdicao[${i}].vencimento=this.value?+this.value:null" style="width:80px"/></td>
      <td><button class="btn-action btn-delete" onclick="cartoesEdicao.splice(${i},1);desenharCartoes()">Tirar</button></td>
    </tr>`).join('')}
    </tbody></table>
    <datalist id="cx-fontes">${fontesTodas().map(f => `<option value="${escA(f)}">`).join('')}</datalist>
    <button class="btn btn-outline btn-sm" style="margin-top:10px" onclick="cartoesEdicao.push({id:'c'+Date.now(),nome:'',fechamento:null,vencimento:null});desenharCartoes()">+ Cartão</button>
    <div class="form-footer">
      <button class="btn btn-outline btn-sm" onclick="fecharCartoes()">Cancelar</button>
      <button class="btn btn-primary" onclick="salvarCartoes()">Salvar cartões</button>
    </div>`;
}
async function salvarCartoes() {
  const lista = cartoesEdicao.map(c => ({ ...c, nome: _normalizeWhitespace(c.nome) }));
  if (lista.some(c => !c.nome)) { showToast('Dê um nome a cada cartão.', 'error'); return; }
  if (new Set(lista.map(c => c.nome)).size !== lista.length) { showToast('Dois cartões com o mesmo nome.', 'error'); return; }
  for (const c of lista) {
    const ok = v => v == null || (Number.isInteger(v) && v >= 1 && v <= 31);
    if (!ok(c.fechamento) || !ok(c.vencimento)) { showToast(`Dias inválidos em ${c.nome} (use 1 a 31).`, 'error'); return; }
    if ((c.fechamento == null) !== (c.vencimento == null)) { showToast(`Informe fechamento e vencimento do ${c.nome}.`, 'error'); return; }
  }
  // Renomear um cartão troca a fonte dos lançamentos dele
  const renomes = lista.filter(c => c.nomeAntigo && c.nomeAntigo !== c.nome);
  let mexidos = [];
  for (const c of renomes) {
    const deles = allTxns.filter(t => t.source === c.nomeAntigo);
    if (deles.length && !confirm(`Renomear "${c.nomeAntigo}" para "${c.nome}" muda a fonte de ${deles.length} lançamentos. Continuar?`)) return;
    deles.forEach(t => { mexidos.push({ t, source: t.source, legacy: t.legacy }); t.source = c.nome; promover(t); });
  }
  const antes = ajustes.cartoes;
  ajustes.cartoes = lista.map(({ nomeAntigo, ...c }) => c);
  try {
    if (mexidos.length) await saveTransactions(allTxns);
    await salvarAjustes();
  } catch (e) {
    ajustes.cartoes = antes;
    mexidos.forEach(m => { m.t.source = m.source; m.t.legacy = m.legacy; });
    showToast('Erro ao salvar.', 'error'); return;
  }
  atualizarFontes();
  fecharCartoes();
  aoMudarFonteLancamento(true);
  atualizarTelas();
  renderFaturas();
  showToast('Cartões salvos.', 'success');
}

// ---------------------------------------------------------------------
// Importação de extrato/fatura com revisão
// ---------------------------------------------------------------------
let imp = null;

const PISTAS_COLUNA = {
  data: ['data', 'date', 'data lancamento', 'data da compra', 'data de lancamento', 'data movimento', 'data transacao', 'dt'],
  descricao: ['descricao', 'description', 'title', 'titulo', 'historico', 'estabelecimento', 'lancamento', 'detalhes', 'memo', 'descricao lancamento', 'nome'],
  valor: ['valor', 'amount', 'value', 'valor r', 'valor rs', 'quantia', 'valor brl', 'valor em r'],
  entrada: ['entrada', 'credito', 'entradas', 'creditos', 'valor credito'],
  saida: ['saida', 'debito', 'saidas', 'debitos', 'valor debito'],
  categoria: ['categoria', 'category'],
  tipo: ['tipo'], fonte: ['fonte'], status: ['status'], parcela: ['parcela'], id_compra: ['id compra'],
  identificador: ['identificador', 'id', 'fitid', 'id transacao'],
  apelido: ['nome no cartao', 'apelido', 'apelido do cartao'],
};
const normCab = s => _normalizeKey(s).replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
function acharColuna(cab, chave) {
  const pistas = PISTAS_COLUNA[chave];
  let i = cab.findIndex(h => pistas.includes(h));
  if (i < 0 && ['data', 'descricao', 'valor'].includes(chave)) i = cab.findIndex(h => pistas.some(p => p.length > 3 && h.startsWith(p)));
  return i;
}

function lerCSV(texto) {
  texto = texto.replace(/^﻿/, '');
  const primeira = texto.split(/\r?\n/).find(l => l.trim()) || '';
  const conta = c => primeira.split(c).length - 1;
  const sep = [';', ',', '\t'].sort((a, b) => conta(b) - conta(a))[0];
  const linhas = [];
  let campo = '', linha = [], aspas = false;
  const fecharLinha = () => { linha.push(campo); campo = ''; if (linha.some(c => c.trim())) linhas.push(linha.map(c => c.trim())); linha = []; };
  for (let i = 0; i < texto.length; i++) {
    const ch = texto[i];
    if (aspas) {
      if (ch === '"') { if (texto[i + 1] === '"') { campo += '"'; i++; } else aspas = false; }
      else campo += ch;
    } else if (ch === '"') aspas = true;
    else if (ch === sep) { linha.push(campo); campo = ''; }
    else if (ch === '\n' || ch === '\r') { if (ch === '\r' && texto[i + 1] === '\n') i++; fecharLinha(); }
    else campo += ch;
  }
  fecharLinha();
  return linhas;
}

function lerData(s) {
  s = String(s || '').trim();
  let m;
  if ((m = s.match(/^(\d{4})-(\d{2})-(\d{2})/))) return `${m[3]}/${m[2]}/${m[1]}`;
  if ((m = s.match(/^(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{2,4})/))) { let y = m[3]; if (y.length === 2) y = '20' + y; return `${pad2(m[1])}/${pad2(m[2])}/${y}`; }
  if ((m = s.match(/^(\d{4})(\d{2})(\d{2})/))) return `${m[3]}/${m[2]}/${m[1]}`;
  return null;
}
function lerValor(s) {
  s = String(s ?? '').trim();
  if (!s) return NaN;
  const neg = s.includes('-') || /^\(.*\)$/.test(s) || /\bD$/i.test(s);
  s = s.replace(/[^\d.,]/g, '');
  if (s.includes(',') && s.includes('.')) {
    s = s.lastIndexOf(',') > s.lastIndexOf('.') ? s.replace(/\./g, '').replace(',', '.') : s.replace(/,/g, '');
  } else if (s.includes(',')) {
    s = s.replace(/\./g, '').replace(',', '.');
  } else if ((s.match(/\./g) || []).length > 1 || /^\d{1,3}\.\d{3}$/.test(s)) {
    s = s.replace(/\./g, '');
  }
  const v = parseFloat(s);
  return isNaN(v) ? NaN : (neg ? -v : v);
}
function lerOFX(texto) {
  const dec = s => s.replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"');
  return texto.split(/<STMTTRN>/i).slice(1).map(b => {
    const tag = n => { const m = b.match(new RegExp('<' + n + '>([^<\\r\\n]*)', 'i')); return m ? dec(m[1].trim()) : ''; };
    return { data: lerData(tag('DTPOSTED')), descricao: tag('MEMO') || tag('NAME'), valor: lerValor(tag('TRNAMT')), idExterno: tag('FITID') };
  }).filter(b => b.data && !isNaN(b.valor));
}

// Lê as linhas do CSV com o mapa de colunas escolhido
function linhasDoCSV() {
  const { tabela, inicio, col } = imp.csv;
  const out = [];
  for (let i = inicio + 1; i < tabela.length; i++) {
    const r = tabela[i];
    const data = lerData(r[col.data]);
    let valor = col.valor >= 0 ? lerValor(r[col.valor]) : NaN;
    if (isNaN(valor) && (col.entrada >= 0 || col.saida >= 0)) {
      const e = col.entrada >= 0 ? lerValor(r[col.entrada]) : NaN;
      const s = col.saida >= 0 ? lerValor(r[col.saida]) : NaN;
      if (!isNaN(e) && e !== 0) valor = Math.abs(e);
      else if (!isNaN(s) && s !== 0) valor = -Math.abs(s);
    }
    const descricao = r[col.descricao] || '';
    if (!data || isNaN(valor) || valor === 0 || !descricao) continue;
    const b = { data, descricao, valor, idExterno: col.identificador >= 0 ? r[col.identificador] || '' : '' };
    if (col.apelido >= 0 && r[col.apelido]) b.apelido = r[col.apelido];
    if (imp.csv.proprio) {
      const tipo = (r[col.tipo] || '').toLowerCase();
      b.tipo = tipo === 'receita' ? 'receita' : 'despesa';
      b.valor = Math.abs(valor) * (b.tipo === 'receita' ? 1 : -1);
      b.categoria = r[col.categoria] || '';
      b.fonte = r[col.fonte] || '';
      b.status = normalizeStatus(r[col.status] || '');
      b.parcela = r[col.parcela] || '';
      b.purchase_id = r[col.id_compra] || '';
    }
    out.push(b);
  }
  return out;
}

const RE_PAGAMENTO_FATURA = /pagamento (recebido|de fatura|da fatura|fatura|cartao|do cartao)|pgto fatura|pag fatura|fatura (do |de )?cartao|pagamento cartao/;
const RE_PARCELA = /\s*[-–]?\s*(?:parcela\s*)?(\d{1,2})\s*(?:\/|de)\s*(\d{1,2})\s*$/i;

function chaveDesc(s) {
  return _normalizeKey(s).replace(RE_PARCELA, '').replace(/\d+/g, ' ').replace(/[^a-z ]/g, ' ').replace(/\s+/g, ' ').trim();
}

const PALAVRAS_CATEGORIA = [
  [/uber|\b99\b|99 ?(app|pop|taxi|ride)|\bcabify\b/, 'Uber'],
  [/ifood|\bifd\b|rappi|restaurante|lanchonete|padaria|pizza|burger|hamburg|mc ?donald|subway|\bcafe\b|acai|sorvete|supermercado|mercadinho|pronto mercado|atacad|assai|carrefour|pao de acucar|churrasc|\bbar\b|lanche|cacau show|bacio di latte|parrileiro/, 'Alimentação'],
  [/farmacia|drogaria|drogasil|pague menos|extra ?farma|\braia\b/, 'Remédio'],
  [/netflix|spotify|youtube|google\W*one|apple ?com|icloud|openai|chatgpt|anthropic|claude|cursor|prime video|disney|\bhbo\b|deezer|canva|notion|bolt|globo|tinder|vivo (easy|lite)|produtosuol/, 'Assinaturas'],
  [/hostinger|hostgator|vercel|godaddy|registro ?br|digitalocean|amazon web|\baws\b|contabo|hetzner|locaweb|google ads|facebk|meta ads/, 'Negócios'],
  [/posto|combustivel|\bshell\b|ipiranga|petrobras|estacionamento|pedagio|zona azul/, 'Transporte'],
  [/barbearia|barber/, 'Barbearia'],
  [/cinema|cinemark|ingresso|ticketmaster|sympla|teatro/, 'Lazer'],
  [/academia|smart ?fit|decathlon|centauro|volei|arena|beach/, 'Esportes'],
  [/clinica|laboratorio|hospital|consulta|exame|unimed|hapvida/, 'Saúde'],
  [/aluguel|condominio|\benel\b|cagece|internet/, 'Moradia'],
  [/faculdade|udemy|alura|rocketseat|livraria|kiwify|hotmart|editora/, 'Estudos'],
  [/mercado ?livre|mercado\W*mercadol|magalu|amazon|shopee|temu|shein|aliexpress|zara|renner|riachuelo/, 'Bens Materiais'],
];

// Tira do texto do banco o que não ajuda: "Compra no débito - ", CPF, banco, agência...
function limparDescricaoBanco(s) {
  let t = _normalizeWhitespace(s);
  let estorno = false, m;
  if ((m = t.match(/^Estorno\s*-\s*(?:Ajuste de\s*)?(.*)$/i))) { estorno = true; t = m[1]; }
  if ((m = t.match(/^Transfer[eê]ncia (enviada|recebida)(?: pelo Pix)?\s*-\s*(.+?)(?:\s+-\s+.*)?$/i))) {
    const pessoa = m[2].trim();
    return { limpa: 'Pix · ' + pessoa, pessoa, estorno }; // a direção já está no tipo (despesa/receita)
  }
  if ((m = t.match(/^(?:Compra no d[ée]bito|Compra no cr[ée]dito|Compra|Pagamento de boleto efetuado|Pagamento efetuado)\s*-\s*(.+)$/i))) return { limpa: m[1].trim(), pessoa: '', estorno };
  return { limpa: t, pessoa: '', estorno };
}
// O que não é pessoal fica fora do controle: gasto ou receita da empresa, ou dinheiro de outra pessoa que só passou pela conta
const NATUREZAS = { empresa: 'Empresa', terceiro: 'De terceiro' };
const NOTA_NATUREZA = { empresa: 'Da empresa: fica fora do controle pessoal', terceiro: 'De outra pessoa: só passou pela conta' };
function aplicarNatureza(l, nat) {
  l.natureza = nat || '';
  if (nat) { l.situacao = 'fora'; l.incluir = false; l.nota = NOTA_NATUREZA[nat]; }
  else if (l.situacao === 'fora') { l.situacao = 'novo'; l.incluir = true; l.nota = ''; }
}

function ehMeuNome(pessoa) {
  const p = _normalizeKey(pessoa);
  return !!p && (ajustes.meusNomes || []).some(n => { const k = _normalizeKey(n); return k.length >= 5 && p.startsWith(k); });
}

function montarIndiceCategorias() {
  const exato = {}, primeira = {};
  const somar = (obj, k, cat) => { (obj[k] = obj[k] || {})[cat] = (obj[k][cat] || 0) + 1; };
  allTxns.forEach(t => {
    if (!t.category) return;
    const k = chaveDesc(t.description);
    if (!k) return;
    somar(exato, t.type + '|' + k, t.category);
    const p = k.split(' ').find(w => w.length > 2);
    if (p) somar(primeira, t.type + '|' + p, t.category);
  });
  return { exato, primeira };
}
function maisVotada(cont, minimo, parcela) {
  if (!cont) return null;
  const tot = Object.values(cont).reduce((a, b) => a + b, 0);
  const [cat, n] = Object.entries(cont).sort((a, b) => b[1] - a[1])[0];
  return n >= minimo && n / tot >= parcela ? cat : null;
}
function sugerirCategoria(desc, tipo, indice) {
  const cats = getCats(tipo);
  const k = chaveDesc(desc);
  const regra = ajustes.regras[tipo + '|' + k];
  if (regra && cats.includes(regra.c)) return { categoria: regra.c, descricao: regra.d || '', motivo: 'você já classificou assim' };
  const ex = maisVotada(indice.exato[tipo + '|' + k], 1, 0.5);
  if (ex && cats.includes(ex)) return { categoria: ex, descricao: '', motivo: 'igual a lançamentos anteriores' };
  const p = k.split(' ').find(w => w.length > 2);
  const pr = p && maisVotada(indice.primeira[tipo + '|' + p], 2, 0.7);
  if (pr && cats.includes(pr)) return { categoria: pr, descricao: '', motivo: 'parecido com lançamentos anteriores' };
  const nd = _normalizeKey(desc);
  for (const [re, cat] of PALAVRAS_CATEGORIA) if (re.test(nd) && cats.includes(cat)) return { categoria: cat, descricao: '', motivo: 'pela palavra no extrato' };
  return { categoria: '', descricao: '', motivo: '' };
}

function acharExistente(l) {
  return allTxns.find(t =>
    (l.idExterno && t.ext_id === l.idExterno) ||
    (t.type === l.tipo && Math.abs(t.value - l.valor) < 0.005 && (
      (t.date === l.data && (_normalizeKey(t.description) === _normalizeKey(l.descricao) || (t.source && t.source === l.fonte))) ||
      (l.installment && t.installment === l.installment && t.source === l.fonte)
    ))) || null;
}

// Mesmo dia, mesmo valor e mesmo tipo, mas com outro nome ou fonte: provavelmente já lançado à mão
function acharParecido(l) {
  return allTxns.find(t => t.type === l.tipo && t.date === l.data && Math.abs(t.value - l.valor) < 0.005) || null;
}

function abrirImportacao() {
  imp = { fonte: SOURCES[0] || '', fatura: '', brutos: [], linhas: [], lembrar: true, arquivo: '', csv: null };
  desenharImportacao();
  document.getElementById('imp-modal').classList.add('open');
}
function fecharImportacao() { document.getElementById('imp-modal').classList.remove('open'); imp = null; }

async function lerArquivoImportacao(input) {
  const file = input.files[0];
  if (!file) return;
  input.value = '';
  let texto = await file.text();
  if (texto.includes('�')) { // não era UTF-8: tenta Latin-1 (comum em banco)
    try { texto = new TextDecoder('windows-1252').decode(await file.arrayBuffer()); } catch {}
  }
  imp.arquivo = file.name;
  imp.csv = null;
  if (/<OFX>|<STMTTRN>/i.test(texto)) {
    imp.brutos = lerOFX(texto);
  } else {
    const tabela = lerCSV(texto);
    let inicio = 0;
    for (let i = 0; i < Math.min(tabela.length, 15); i++) {
      const cab = tabela[i].map(normCab);
      if (acharColuna(cab, 'data') >= 0 && (acharColuna(cab, 'valor') >= 0 || acharColuna(cab, 'saida') >= 0)) { inicio = i; break; }
    }
    const cab = (tabela[inicio] || []).map(normCab);
    const col = {};
    Object.keys(PISTAS_COLUNA).forEach(k => { col[k] = acharColuna(cab, k); });
    const proprio = col.tipo >= 0 && col.categoria >= 0 && col.fonte >= 0;
    imp.csv = { tabela, inicio, col, proprio, cabecalho: tabela[inicio] || [] };
    imp.brutos = linhasDoCSV();
  }
  classificarImportacao();
  if (!imp.brutos.length) showToast('Não achei lançamentos no arquivo. Confira as colunas abaixo.', 'error');
}

function classificarImportacao() {
  const indice = montarIndiceCategorias();
  const cartaoGeral = cartaoDaFonte(imp.fonte);
  const proprio = !!imp.csv?.proprio;
  imp.linhas = imp.brutos.map((b, k) => {
    const fonte = proprio ? (b.fonte || '') : imp.fonte;
    const cartao = proprio ? cartaoDaFonte(fonte) : cartaoGeral;
    const limpo = proprio ? { limpa: b.descricao, pessoa: '', estorno: false } : limparDescricaoBanco(b.descricao);
    let descricao = limpo.limpa;
    let installment = b.parcela || null;
    const mp = descricao.match(RE_PARCELA);
    if (!installment && mp && +mp[1] >= 1 && +mp[1] <= +mp[2] && +mp[2] <= 48 && +mp[2] > 1) {
      installment = `${+mp[1]}/${+mp[2]}`;
      descricao = descricao.replace(RE_PARCELA, '').trim() || descricao;
    }
    const nd = _normalizeKey(descricao);
    const tipo = b.tipo || (cartao ? (b.valor >= 0 ? 'despesa' : 'receita') : (b.valor < 0 ? 'despesa' : 'receita'));
    const l = {
      k, incluir: true, natureza: '', apelido: b.apelido || '', data: b.data, descricaoOriginal: b.descricao, descricaoBase: descricao, descricao: proprio ? descricao : _toTitlePt(descricao),
      valor: r2(Math.abs(b.valor)), tipo, fonte, installment, idExterno: b.idExterno || '', estorno: limpo.estorno,
      categoria: '', motivo: '', situacao: 'novo', nota: '', fatura: '', status: b.status || null, purchase_id: b.purchase_id || null,
    };
    // Parcela na fatura vem com a data da compra: a parcela k fica k-1 meses depois (como na Compra Parcelada)
    if (cartao && installment && !proprio) {
      const n = +installment.split('/')[0];
      if (n > 1) { l.data = fmtDate(addMonths(parseDate(b.data), n - 1)); l.nota = `compra em ${b.data}`; }
    }
    if (cartao) {
      if (imp.fatura) l.fatura = imp.fatura;
      else if (installment && cartaoConfigurado(cartao)) l.fatura = somarMeses(faturaPelaData(cartao, b.data), +installment.split('/')[0] - 1);
    }
    if (b.categoria) { l.categoria = b.categoria; l.motivo = 'do arquivo'; }
    else {
      const s = sugerirCategoria(descricao, tipo, indice);
      l.categoria = s.categoria; l.motivo = s.motivo;
      if (s.descricao) l.descricao = s.descricao;
    }
    if (limpo.pessoa && ehMeuNome(limpo.pessoa)) {
      l.situacao = 'propria'; l.incluir = false; l.nota = 'Transferência entre suas contas: não é gasto nem receita';
    } else if (!proprio && RE_PAGAMENTO_FATURA.test(nd)) {
      l.situacao = 'pagamento'; l.incluir = false;
      l.nota = cartao ? 'Pagamento da fatura: não é gasto' : 'Pagamento de fatura: as compras já contam no cartão';
    } else if (!proprio) {
      const regra = ajustes.regras[tipo + '|' + chaveDesc(descricao)];
      if (regra && NATUREZAS[regra.fora]) { aplicarNatureza(l, regra.fora); l.motivo = 'você já marcou assim'; }
    }
    return l;
  });
  if (!proprio) casarEstornos(imp.linhas);
  imp.linhas.forEach(l => {
    if (l.situacao !== 'novo') return;
    const ex = acharExistente(l);
    if (ex) { l.situacao = 'existe'; l.incluir = false; l.nota = `Já lançado: ${ex.date} · ${ex.description}${ex.installment ? ' ' + ex.installment : ''}`; return; }
    const pa = acharParecido(l);
    if (pa) { l.situacao = 'talvez'; l.incluir = false; l.nota = `Mesmo dia e valor de: ${pa.description} (${pa.source || 'sem fonte'})`; }
  });
}

// Estorno: com a compra no mesmo arquivo, a compra some (valor igual) ou diminui (estorno parcial).
// No cartão, valor negativo é estorno/crédito; na conta, a linha começa com "Estorno -".
function casarEstornos(linhas) {
  const usadas = new Set();
  const chave = l => chaveDesc(l.descricaoBase);
  const estornos = linhas.filter(l => l.situacao === 'novo' && l.tipo === 'receita' && (l.estorno || cartaoDaFonte(l.fonte)));
  estornos.forEach(e => {
    const de = parseDate(e.data);
    const igual = c => Math.abs(c.valor - e.valor) < 0.005;
    const cands = linhas.filter(c => c !== e && !usadas.has(c) && c.tipo === 'despesa' && (c.situacao === 'novo' || c.situacao === 'fora') && chave(c) === chave(e)
      && c.valor >= e.valor - 0.005 && parseDate(c.data) <= de && de - parseDate(c.data) <= 31 * 86400000)
      .sort((a, b) => (igual(a) ? 0 : 1) - (igual(b) ? 0 : 1) || parseDate(b.data) - parseDate(a.data));
    const c = cands[0];
    if (!c) {
      e.nota = e.estorno ? 'Estorno sem a compra neste arquivo' : 'Estorno ou crédito: abate da fatura';
      if (!e.categoria) { e.categoria = 'Outros'; e.motivo = 'estorno'; }
      return;
    }
    usadas.add(c);
    if (c.situacao === 'fora') { aplicarNatureza(e, c.natureza); e.nota = `Estorno de compra que não é pessoal (${c.data})`; return; }
    e.situacao = 'estornada'; e.incluir = false;
    if (igual(c)) {
      c.situacao = 'estornada'; c.incluir = false;
      c.nota = `Cobrança devolvida em ${e.data}`; e.nota = `Devolve a cobrança de ${c.data}`;
    } else {
      c.valorCheio = c.valor;
      c.valor = r2(c.valor - e.valor);
      c.nota = [c.nota, `já com o estorno de ${fmtCurrency(e.valor)} (era ${fmtCurrency(c.valorCheio)})`].filter(Boolean).join(' · ');
      e.nota = `Abatido da compra de ${c.data}`;
    }
  });
}

function mudarMeusNomes(v) {
  ajustes.meusNomes = v.split(',').map(x => _normalizeWhitespace(x)).filter(Boolean);
  salvarAjustes().catch(() => {});
  preservarEdicoes(() => classificarImportacao());
  desenharImportacao();
}

function mudarFonteImportacao(v) { imp.fonte = v; if (!cartaoDaFonte(v)) imp.fatura = ''; preservarEdicoes(() => classificarImportacao()); desenharImportacao(); }
function mudarFaturaImportacao(v) { imp.fatura = v; preservarEdicoes(() => classificarImportacao()); desenharImportacao(); }
function mudarColunaImportacao(campo, v) {
  imp.csv.col[campo] = +v;
  imp.brutos = linhasDoCSV();
  classificarImportacao();
  desenharImportacao();
}
// Ao trocar fonte/fatura, mantém o que a pessoa já mudou na linha
function preservarEdicoes(fn) {
  const antes = new Map(imp.linhas.filter(l => l.editada).map(l => [l.k, l]));
  fn();
  imp.linhas.forEach(l => {
    const a = antes.get(l.k);
    if (a) {
      l.categoria = a.categoria; l.descricao = a.descricao; l.tipo = a.tipo; l.editada = true;
      if (a.naturezaEditada) { aplicarNatureza(l, a.natureza); l.naturezaEditada = true; }
    }
  });
}

function editarLinhaImp(k, campo, valor) {
  const l = imp.linhas.find(x => x.k === k);
  if (!l) return;
  if (campo === 'incluir') l.incluir = valor;
  else if (campo === 'natureza') {
    aplicarNatureza(l, valor);
    l.naturezaEditada = true; l.editada = true; l.motivo = '';
    desenharImportacao(); return;
  } else {
    l.editada = true;
    if (campo === 'valor') l.valor = r2(Math.abs(parseFloat(valor) || 0));
    else if (campo === 'tipo') { l.tipo = valor; if (!getCats(valor).includes(l.categoria)) l.categoria = ''; desenharImportacao(); return; }
    else l[campo] = valor;
    if (campo === 'categoria') l.motivo = '';
  }
  desenharRodapeImp();
  const tr = document.querySelector(`#imp-tabela tr[data-k="${k}"]`);
  if (tr) { tr.classList.toggle('imp-fora', !l.incluir); tr.classList.toggle('imp-semcat', l.incluir && !l.categoria); }
}

function aplicarCategoriaImp() {
  const cat = document.getElementById('imp-cat-lote').value;
  if (!cat) return;
  let n = 0;
  imp.linhas.forEach(l => { if (l.incluir && !l.categoria && getCats(l.tipo).includes(cat)) { l.categoria = cat; l.editada = true; n++; } });
  desenharImportacao();
  showToast(n ? `${n} linhas sem categoria ficaram com ${cat}.` : 'Nenhuma linha sem categoria desse tipo.', n ? 'success' : '');
}
function marcarTodasImp(v) { imp.linhas.forEach(l => { if (l.situacao === 'novo') l.incluir = v; }); desenharImportacao(); }

function desenharRodapeImp() {
  const el = document.getElementById('imp-rodape');
  if (!el) return;
  const sel = imp.linhas.filter(l => l.incluir);
  const desp = sel.filter(l => l.tipo === 'despesa').reduce((s, l) => s + l.valor, 0);
  const rec = sel.filter(l => l.tipo === 'receita').reduce((s, l) => s + l.valor, 0);
  const semCat = sel.filter(l => !l.categoria).length;
  const fora = imp.linhas.filter(l => l.situacao === 'fora');
  const marcadas = imp.linhas.some(l => l.naturezaEditada);
  el.innerHTML = `
    <span><b>${sel.length}</b> para importar · despesas ${fmtCurrency(desp)} · receitas ${fmtCurrency(rec)}${semCat ? ` · <span class="val-neg">${semCat} sem categoria</span>` : ''}${fora.length ? ` · ${fora.length} fora (empresa ou terceiro)` : ''}</span>
    <label class="imp-lembrar"><input type="checkbox" ${imp.lembrar ? 'checked' : ''} onchange="imp.lembrar=this.checked"/> Lembrar categoria e nome para os próximos extratos</label>
    <button class="btn btn-outline btn-sm" onclick="fecharImportacao()">Cancelar</button>
    <button class="btn btn-primary" onclick="confirmarImportacao()" ${sel.length || marcadas ? '' : 'disabled'}>${sel.length ? `Importar ${sel.length}` : 'Salvar marcações'}</button>`;
}

function desenharImportacao() {
  const body = document.getElementById('imp-body');
  const cartao = cartaoDaFonte(imp.fonte);
  const meses = [];
  for (let i = -3; i <= 3; i++) meses.push(somarMeses(chaveHoje(), i));
  if (imp.fatura && !meses.includes(imp.fatura)) meses.push(imp.fatura);

  const passo1 = `
    <div class="imp-passo">
      ${imp.csv?.proprio ? `<div class="field"><label>Fonte</label><div class="fx-sub" style="padding:9px 0">a de cada linha (arquivo exportado daqui)</div></div>` : `
      <div class="field"><label>1. De onde é o arquivo?</label>
        <select onchange="mudarFonteImportacao(this.value)">${opcoesFonte(imp.fonte, false)}</select></div>`}
      ${cartao && !imp.csv?.proprio ? `<div class="field"><label>Fatura</label>
        <select onchange="mudarFaturaImportacao(this.value)">
          <option value="">Calcular pela data de cada compra</option>
          ${meses.sort().map(m => `<option value="${m}" ${m === imp.fatura ? 'selected' : ''}>Tudo na fatura de ${nomeFatura(m)}</option>`).join('')}
        </select></div>` : ''}
      ${cartao || imp.csv?.proprio ? '' : `<div class="field"><label>Seus nomes, separados por vírgula (Pix entre suas contas não conta)</label>
        <input value="${escA((ajustes.meusNomes || []).join(', '))}" placeholder="Ex.: Fulano de Tal" onchange="mudarMeusNomes(this.value)"/></div>`}
      <div class="field"><label>${imp.csv?.proprio ? '' : '2. '}Arquivo do banco (CSV ou OFX)</label>
        <input type="file" accept=".csv,.ofx,.txt" onchange="lerArquivoImportacao(this).then(desenharImportacao)"/>
        ${imp.arquivo ? `<span class="fx-sub">${esc(imp.arquivo)} · ${imp.brutos.length} linhas lidas</span>` : ''}</div>
    </div>
    <p class="fx-sub" style="margin:6px 0 12px">No app do banco, exporte o extrato ou a fatura em CSV ou OFX. Valor negativo na conta vira despesa; no cartão, valor positivo é compra e negativo é estorno. Pagamento de fatura e o que já está lançado vêm desmarcados.</p>`;

  let mapa = '';
  if (imp.csv && !imp.csv.proprio && imp.arquivo) {
    const opts = sel => `<option value="-1">—</option>` + imp.csv.cabecalho.map((h, i) => `<option value="${i}" ${i === sel ? 'selected' : ''}>${esc(h || 'coluna ' + (i + 1))}</option>`).join('');
    mapa = `<details class="imp-mapa" ${imp.brutos.length ? '' : 'open'}><summary>Colunas do arquivo</summary>
      <div class="imp-passo">
        ${['data', 'descricao', 'valor', 'entrada', 'saida'].map(c => `<div class="field"><label>${{ data: 'Data', descricao: 'Descrição', valor: 'Valor', entrada: 'Entrada (se separada)', saida: 'Saída (se separada)' }[c]}</label>
          <select onchange="mudarColunaImportacao('${c}',this.value)">${opts(imp.csv.col[c])}</select></div>`).join('')}
      </div></details>`;
  }

  let tabela = '';
  if (imp.linhas.length) {
    const todasCats = [...new Set([...CATEGORIES_DESPESA, ...CATEGORIES_RECEITA])].sort();
    const SIT = { novo: '', existe: '<span class="imp-sit imp-sit-existe">já lançado</span>', talvez: '<span class="imp-sit imp-sit-existe">talvez já lançado</span>',
      pagamento: '<span class="imp-sit imp-sit-pag">pagamento de fatura</span>', propria: '<span class="imp-sit imp-sit-pag">entre suas contas</span>',
      estornada: '<span class="imp-sit imp-sit-pag">estorno</span>', fora: '<span class="imp-sit imp-sit-fora">não é pessoal</span>' };
    const podeMarcar = l => !imp.csv?.proprio && (l.situacao === 'novo' || l.situacao === 'fora' || l.situacao === 'talvez');
    tabela = `
      <div class="imp-lote">
        <button class="btn btn-outline btn-sm" onclick="marcarTodasImp(true)">Marcar todos os novos</button>
        <button class="btn btn-outline btn-sm" onclick="marcarTodasImp(false)">Desmarcar todos</button>
        <span class="fx-sub">Sem categoria →</span>
        <select id="imp-cat-lote"><option value="">categoria…</option>${todasCats.map(c => `<option>${c}</option>`).join('')}</select>
        <button class="btn btn-outline btn-sm" onclick="aplicarCategoriaImp()">Aplicar</button>
      </div>
      <div class="table-wrap imp-wrap"><table id="imp-tabela"><thead><tr>
        <th></th><th>Data</th><th>Descrição</th><th>Categoria</th><th>Tipo</th><th style="text-align:right">Valor</th>${cartao ? '<th>Fatura</th>' : ''}<th>De quem é</th><th>Obs.</th>
      </tr></thead><tbody>
      ${imp.linhas.map(l => `<tr data-k="${l.k}" class="${l.incluir ? '' : 'imp-fora'} ${l.incluir && !l.categoria ? 'imp-semcat' : ''}">
        <td><input type="checkbox" ${l.incluir ? 'checked' : ''} onchange="editarLinhaImp(${l.k},'incluir',this.checked)"/></td>
        <td style="white-space:nowrap">${l.data}</td>
        <td><input class="rv-in" value="${escA(l.descricao)}" onchange="editarLinhaImp(${l.k},'descricao',this.value)" title="No extrato: ${escA(l.descricaoOriginal)}"/>
          ${l.installment ? `<span class="badge badge-parcelado">${l.installment}</span>` : ''}</td>
        <td><select class="rv-in" onchange="editarLinhaImp(${l.k},'categoria',this.value)">
          <option value="">— escolher —</option>${getCats(l.tipo).map(c => `<option ${c === l.categoria ? 'selected' : ''}>${c}</option>`).join('')}
          ${l.categoria && !getCats(l.tipo).includes(l.categoria) ? `<option selected>${esc(l.categoria)}</option>` : ''}</select>
          ${l.motivo ? `<div class="imp-motivo">${l.motivo}</div>` : ''}</td>
        <td><select class="rv-in" onchange="editarLinhaImp(${l.k},'tipo',this.value)">
          <option value="despesa" ${l.tipo === 'despesa' ? 'selected' : ''}>Despesa</option>
          <option value="receita" ${l.tipo === 'receita' ? 'selected' : ''}>${cartao ? 'Estorno' : 'Receita'}</option></select></td>
        <td style="text-align:right"><input class="rv-in rv-valor" type="number" step="0.01" value="${l.valor}" onchange="editarLinhaImp(${l.k},'valor',this.value)"/></td>
        ${cartao ? `<td style="white-space:nowrap;font-size:12px">${l.fatura ? nomeFatura(l.fatura) : nomeFatura(faturaPelaData(cartao, l.data))}</td>` : ''}
        <td>${podeMarcar(l) ? `<select class="rv-in imp-nat imp-nat-${l.natureza || 'pessoal'}" onchange="editarLinhaImp(${l.k},'natureza',this.value)">
          <option value="" ${l.natureza ? '' : 'selected'}>Pessoal</option>
          ${Object.entries(NATUREZAS).map(([v, r]) => `<option value="${v}" ${l.natureza === v ? 'selected' : ''}>${r}</option>`).join('')}</select>` : ''}</td>
        <td style="font-size:12px;color:var(--text-2)">${SIT[l.situacao]} ${esc(l.nota)}${l.apelido ? ` <span class="imp-apelido">cartão ${esc(l.apelido)}</span>` : ''}</td>
      </tr>`).join('')}
      </tbody></table></div>
      <div class="imp-rodape" id="imp-rodape"></div>`;
  }
  body.innerHTML = passo1 + mapa + tabela;
  desenharRodapeImp();
}

async function confirmarImportacao() {
  const sel = imp.linhas.filter(l => l.incluir);
  const semCat = sel.filter(l => !l.categoria);
  const marcadas = imp.linhas.filter(l => l.naturezaEditada);
  if (!sel.length && !marcadas.length) return;
  if (semCat.length) {
    showToast(`Escolha a categoria de ${semCat.length} linha(s) (em amarelo) ou desmarque.`, 'error');
    document.querySelector('#imp-tabela tr.imp-semcat')?.scrollIntoView({ block: 'center' });
    return;
  }
  const agora = Date.now();
  const novos = sel.map((l, i) => {
    const cartao = cartaoDaFonte(l.fonte);
    const t = {
      id: `txn_imp_${agora}_${i}`, date: l.data, description: _toTitlePt(l.descricao), category: l.categoria,
      value: l.valor, source: l.fonte, type: l.tipo, status: 'efetivado',
      purchase_id: l.purchase_id || null, installment: l.installment || null, legacy: false,
    };
    if (l.idExterno) t.ext_id = l.idExterno;
    if (cartao && l.fatura) t.fatura = l.fatura;
    if (l.status) t.status = l.status;
    else if (cartao) t.status = pagamentoFatura(cartao, faturaDe(t)) ? 'efetivado' : 'pendente';
    return t;
  });

  const regrasAntes = JSON.stringify(ajustes.regras);
  if (imp.lembrar && !imp.csv?.proprio) {
    sel.filter(l => l.situacao === 'novo').forEach(l => {
      const k = chaveDesc(l.descricaoBase);
      if (!k) return;
      const nomePadrao = _toTitlePt(l.descricaoBase);
      const regra = { c: l.categoria };
      if (_toTitlePt(l.descricao) !== nomePadrao) regra.d = _toTitlePt(l.descricao);
      ajustes.regras[l.tipo + '|' + k] = regra;
    });
  }
  // "Empresa" e "De terceiro" valem para os próximos extratos (sempre: é isso que poupa trabalho)
  if (!imp.csv?.proprio) {
    marcadas.forEach(l => {
      const k = chaveDesc(l.descricaoBase);
      if (!k) return;
      const chave = l.tipo + '|' + k;
      if (l.natureza) ajustes.regras[chave] = { fora: l.natureza };
      else if (ajustes.regras[chave]?.fora) delete ajustes.regras[chave];
    });
  }

  const antes = allTxns.length;
  allTxns.push(...novos);
  try {
    await saveTransactions(allTxns);
    if (JSON.stringify(ajustes.regras) !== regrasAntes) await salvarAjustes();
  } catch (e) {
    allTxns.splice(antes);
    ajustes.regras = JSON.parse(regrasAntes);
    showToast('Erro ao salvar. Tente novamente.', 'error');
    return;
  }
  const nFora = imp.linhas.filter(l => l.situacao === 'fora').length;
  fecharImportacao();
  atualizarTelas();
  showToast(`${novos.length} lançamentos importados${nFora ? ` · ${nFora} ficaram fora (empresa ou terceiro)` : ''}.`, 'success');
}

// ---------------------------------------------------------------------
// Aba Revisar: tabela editável para conferir e ajustar rápido
// ---------------------------------------------------------------------
const rv = { mes: null, fonte: '', cat: '', tipo: '', busca: '', atencao: '', limite: 150, sel: new Set() };
let rvTimer = null, rvSalvando = false, rvPendente = false;

function mesesComDados() {
  const s = new Set([chaveHoje()]);
  allTxns.forEach(t => { const [, m, y] = (t.date || '').split('/'); if (y && m) s.add(`${y}-${m}`); });
  return [...s].sort().reverse();
}
function alertasRevisao() {
  const cont = {};
  allTxns.forEach(t => { const k = `${t.date}|${r2(t.value)}|${t.type}`; cont[k] = (cont[k] || 0) + 1; });
  return t => {
    const a = [];
    if (!t.category) a.push('sem categoria');
    if (!t.source) a.push('sem fonte');
    if (cont[`${t.date}|${r2(t.value)}|${t.type}`] > 1) a.push('duplicado?');
    if (t.type === 'despesa' && RE_PAGAMENTO_FATURA.test(_normalizeKey(t.description || '')) && !cartaoDaFonte(t.source)) a.push('pagamento de cartão');
    return a;
  };
}
function filtrarRevisao() {
  const alertas = alertasRevisao();
  const busca = _normalizeKey(rv.busca);
  return allTxns.filter(t => {
    const [, m, y] = (t.date || '').split('/');
    if (rv.mes && `${y}-${m}` !== rv.mes) return false;
    if (rv.fonte && (t.source || '') !== (rv.fonte === '__vazia' ? '' : rv.fonte)) return false;
    if (rv.cat && t.category !== rv.cat) return false;
    if (rv.tipo && t.type !== rv.tipo) return false;
    if (busca && !_normalizeKey(t.description || '').includes(busca) && !_normalizeKey(t.category || '').includes(busca)) return false;
    if (rv.atencao) {
      const a = alertas(t);
      if (rv.atencao === 'pendente' && normalizeStatus(t.status) !== 'pendente') return false;
      if (rv.atencao === 'faltando' && !a.some(x => x.startsWith('sem'))) return false;
      if (rv.atencao === 'duplicado' && !a.includes('duplicado?')) return false;
      if (rv.atencao === 'pagcartao' && !a.includes('pagamento de cartão')) return false;
      if (rv.atencao === 'qualquer' && !a.length) return false;
    }
    return true;
  }).sort((a, b) => parseDate(b.date) - parseDate(a.date) || String(a.description).localeCompare(String(b.description)));
}

function renderRevisar(manterRolagem) {
  if (rv.mes === null) rv.mes = chaveHoje();
  const root = document.getElementById('revisar-root');
  const y0 = window.scrollY;
  const lista = filtrarRevisao();
  const alertas = alertasRevisao();
  const vis = lista.slice(0, rv.limite);
  rv.sel = new Set([...rv.sel].filter(id => lista.some(t => t.id === id)));
  const todasCats = [...new Set([...CATEGORIES_DESPESA, ...CATEGORIES_RECEITA])].sort();
  const usadas = [...new Set(allTxns.map(t => t.category).filter(Boolean))].sort();
  const desp = lista.filter(t => t.type === 'despesa').reduce((s, t) => s + t.value, 0);
  const rec = lista.filter(t => t.type === 'receita').reduce((s, t) => s + t.value, 0);
  const qtdAlerta = allTxns.filter(t => { const [, m, y] = (t.date || '').split('/'); return (!rv.mes || `${y}-${m}` === rv.mes) && alertas(t).length; }).length;

  root.innerHTML = `
  <div class="card">
    <div class="table-toolbar rv-barra">
      <select onchange="rv.mes=this.value;rv.limite=150;renderRevisar()">
        <option value="">Todos os meses</option>
        ${mesesComDados().map(m => `<option value="${m}" ${m === rv.mes ? 'selected' : ''}>${nomeFatura(m)}</option>`).join('')}
      </select>
      <input type="text" placeholder="Buscar…" value="${escA(rv.busca)}" oninput="rv.busca=this.value;clearTimeout(window._rvB);window._rvB=setTimeout(()=>{renderRevisar();const i=document.querySelector('.rv-barra input[type=text]');i.focus();i.setSelectionRange(i.value.length,i.value.length)},250)" style="flex:1;min-width:140px"/>
      <select onchange="rv.fonte=this.value;renderRevisar()"><option value="">Fonte</option><option value="__vazia" ${rv.fonte === '__vazia' ? 'selected' : ''}>(sem fonte)</option>
        ${fontesTodas().map(f => `<option value="${escA(f)}" ${f === rv.fonte ? 'selected' : ''}>${esc(f)}</option>`).join('')}</select>
      <select onchange="rv.cat=this.value;renderRevisar()"><option value="">Categoria</option>
        ${usadas.map(c => `<option ${c === rv.cat ? 'selected' : ''}>${esc(c)}</option>`).join('')}</select>
      <select onchange="rv.tipo=this.value;renderRevisar()"><option value="">Tipo</option>
        <option value="despesa" ${rv.tipo === 'despesa' ? 'selected' : ''}>Despesas</option><option value="receita" ${rv.tipo === 'receita' ? 'selected' : ''}>Receitas</option></select>
      <span class="rv-salvo" id="rv-salvo"></span>
    </div>
    <div class="rv-chips">
      ${[['', 'Tudo'], ['qualquer', `⚠ Precisa de atenção${qtdAlerta ? ` (${qtdAlerta})` : ''}`], ['pendente', 'Pendentes'], ['faltando', 'Sem categoria ou fonte'], ['duplicado', 'Possíveis duplicados'], ['pagcartao', 'Pagamento de cartão (conta em dobro?)']]
        .map(([v, r]) => `<button class="chip-btn ${rv.atencao === v ? 'chip-active' : ''}" onclick="rv.atencao='${v}';renderRevisar()">${r}</button>`).join('')}
    </div>
    <div class="rv-lote ${rv.sel.size ? 'ativo' : ''}">
      <b>${rv.sel.size} selecionado(s)</b>
      <select id="rv-lote-cat"><option value="">Categoria…</option>${todasCats.map(c => `<option>${c}</option>`).join('')}</select>
      <button class="btn btn-outline btn-sm" onclick="loteRevisar('category')">Aplicar</button>
      <select id="rv-lote-fonte">${opcoesFonte('', true).replace('<option value="">—</option>', '<option value="">Fonte…</option>')}</select>
      <button class="btn btn-outline btn-sm" onclick="loteRevisar('source')">Aplicar</button>
      <button class="btn btn-outline btn-sm" onclick="loteRevisar('status','efetivado')">Efetivar</button>
      <button class="btn btn-outline btn-sm" onclick="loteRevisar('status','pendente')">Pendente</button>
      <button class="btn-action btn-delete" onclick="excluirSelecionados()">Excluir</button>
      <button class="btn btn-outline btn-sm" onclick="rv.sel.clear();renderRevisar(true)">Limpar seleção</button>
    </div>
    <div class="table-wrap"><table class="rv-tab"><thead><tr>
      <th><input type="checkbox" title="Selecionar todos da lista" ${vis.length && vis.every(t => rv.sel.has(t.id)) ? 'checked' : ''} onchange="selecionarTodosRv(this.checked)"/></th>
      <th>Data</th><th>Descrição</th><th>Categoria</th><th>Fonte</th><th>Status</th><th style="text-align:right">Valor</th><th></th>
    </tr></thead><tbody>
    ${vis.length ? vis.map(t => {
      const a = alertas(t);
      const [d, m, y] = (t.date || '').split('/');
      const cats = getCats(t.type);
      const fat = faturaDe(t);
      const st = normalizeStatus(t.status);
      return `<tr data-id="${escA(t.id)}" class="${rv.sel.has(t.id) ? 'rv-marcada' : ''} ${t.type === 'receita' ? 'rv-receita' : ''}">
        <td><input type="checkbox" ${rv.sel.has(t.id) ? 'checked' : ''} onchange="selecionarRv('${escA(t.id)}',this.checked)"/></td>
        <td><input class="rv-in rv-data" data-campo="date" type="date" value="${y}-${m}-${d}" onchange="mudarRv('${escA(t.id)}','date',this.value)"/></td>
        <td><input class="rv-in rv-desc" data-campo="description" value="${escA(t.description || '')}" onchange="mudarRv('${escA(t.id)}','description',this.value)"/>
          <div class="rv-marcas">${t.installment ? `<span class="badge badge-parcelado">${t.installment}</span>` : ''}${fat ? `<span class="badge badge-legacy">fatura ${nomeFatura(fat)}</span>` : ''}${a.map(x => `<span class="rv-alerta">${x}</span>`).join('')}</div></td>
        <td><select class="rv-in" data-campo="category" onchange="mudarRv('${escA(t.id)}','category',this.value)">
          <option value="">—</option>${cats.map(c => `<option ${c === t.category ? 'selected' : ''}>${c}</option>`).join('')}
          ${t.category && !cats.includes(t.category) ? `<option selected>${esc(t.category)}</option>` : ''}</select></td>
        <td><select class="rv-in" data-campo="source" onchange="mudarRv('${escA(t.id)}','source',this.value)">${opcoesFonte(t.source || '')}</select></td>
        <td><select class="rv-in rv-st rv-st-${st}" data-campo="status" onchange="mudarRv('${escA(t.id)}','status',this.value)">
          <option value="efetivado" ${st === 'efetivado' ? 'selected' : ''}>Efetivado</option><option value="pendente" ${st === 'pendente' ? 'selected' : ''}>Pendente</option></select></td>
        <td style="text-align:right;white-space:nowrap"><span class="rv-sinal ${t.type === 'receita' ? 'val-pos' : 'val-neg'}" title="Clique para trocar despesa/receita" onclick="mudarRv('${escA(t.id)}','type','${t.type === 'receita' ? 'despesa' : 'receita'}')">${t.type === 'receita' ? '+' : '−'}</span><input class="rv-in rv-valor" data-campo="value" type="number" step="0.01" value="${r2(t.value)}" onchange="mudarRv('${escA(t.id)}','value',this.value)"/></td>
        <td><button class="btn-action btn-delete" title="Excluir" onclick="excluirUmRv('${escA(t.id)}')">✕</button></td>
      </tr>`;
    }).join('') : '<tr><td colspan="8" class="empty" style="padding:24px">Nada com esses filtros.</td></tr>'}
    </tbody></table></div>
    <div class="pagination">
      <span>${lista.length} lançamentos · despesas <b class="val-neg">${fmtCurrency(desp)}</b> · receitas <b class="val-pos">${fmtCurrency(rec)}</b> · saldo <b>${fmtCurrency(rec - desp)}</b></span>
      ${lista.length > rv.limite ? `<button class="btn btn-outline btn-sm" onclick="rv.limite+=300;renderRevisar(true)">Mostrar mais (${lista.length - rv.limite})</button>` : ''}
    </div>
    <p class="fx-sub" style="margin-top:8px">Cada mudança salva sozinha. Enter desce para a mesma coluna da linha de baixo. Clique no − / + para trocar despesa e receita.</p>
  </div>`;
  if (manterRolagem) window.scrollTo(0, y0);
  mostrarSalvo();
}

// Enter desce para a mesma coluna
document.addEventListener('keydown', e => {
  const el = e.target;
  if (e.key !== 'Enter' || !el.classList?.contains('rv-in') || !el.closest('.rv-tab')) return;
  e.preventDefault();
  el.dispatchEvent(new Event('change', { bubbles: true }));
  const tr = el.closest('tr');
  const prox = (e.shiftKey ? tr.previousElementSibling : tr.nextElementSibling)?.querySelector(`[data-campo="${el.dataset.campo}"]`);
  if (prox) { prox.focus(); prox.select?.(); }
});

function mostrarSalvo() {
  const el = document.getElementById('rv-salvo');
  if (!el) return;
  el.textContent = rvSalvando || rvPendente ? 'Salvando…' : '';
}

function mudarRv(id, campo, valor) {
  const t = allTxns.find(x => x.id === id);
  if (!t) return;
  if (campo === 'date') { if (!valor) return; const [y, m, d] = valor.split('-'); valor = `${d}/${m}/${y}`; }
  if (campo === 'value') { valor = r2(Math.abs(parseFloat(valor))); if (!valor) { showToast('Valor inválido.', 'error'); renderRevisar(true); return; } }
  if (campo === 'description') { valor = _toTitlePt(valor); if (!valor) { renderRevisar(true); return; } }
  if (t[campo] === valor) return;
  t[campo] = valor;
  if (campo === 'type' && !getCats(valor).includes(t.category)) t.category = '';
  if (campo === 'source' && t.fatura && !cartaoDaFonte(valor)) delete t.fatura;
  promover(t);
  agendarSalvarRv();
  if (campo === 'type' || campo === 'status' || campo === 'source' || campo === 'date') renderRevisar(true);
}

function agendarSalvarRv() {
  rvPendente = true; mostrarSalvo();
  clearTimeout(rvTimer);
  rvTimer = setTimeout(salvarRv, 600);
}
async function salvarRv() {
  if (rvSalvando) { rvTimer = setTimeout(salvarRv, 400); return; }
  rvSalvando = true; rvPendente = false; mostrarSalvo();
  try {
    await saveTransactions(allTxns);
    const el = document.getElementById('rv-salvo');
    if (el && !rvPendente) { el.textContent = 'Salvo ✓'; setTimeout(() => { if (el.textContent === 'Salvo ✓') el.textContent = ''; }, 1800); }
  } catch (e) {
    showToast('Erro ao salvar a revisão. Tente de novo.', 'error');
    rvPendente = true;
  }
  rvSalvando = false;
  updateHeader(); renderHistory();
  if (rvPendente) agendarSalvarRv();
}

function selecionarRv(id, v) {
  if (v) rv.sel.add(id); else rv.sel.delete(id);
  const tr = document.querySelector(`.rv-tab tr[data-id="${CSS.escape(id)}"]`);
  tr?.classList.toggle('rv-marcada', v);
  const lote = document.querySelector('.rv-lote');
  lote.classList.toggle('ativo', rv.sel.size > 0);
  lote.querySelector('b').textContent = `${rv.sel.size} selecionado(s)`;
}
function selecionarTodosRv(v) {
  filtrarRevisao().slice(0, rv.limite).forEach(t => { if (v) rv.sel.add(t.id); else rv.sel.delete(t.id); });
  renderRevisar(true);
}
function loteRevisar(campo, valorFixo) {
  const valor = valorFixo ?? document.getElementById(campo === 'category' ? 'rv-lote-cat' : 'rv-lote-fonte').value;
  if (!valor) { showToast('Escolha o valor primeiro.', 'error'); return; }
  const alvos = allTxns.filter(t => rv.sel.has(t.id));
  let n = 0, pulados = 0;
  alvos.forEach(t => {
    if (campo === 'category' && !getCats(t.type).includes(valor)) { pulados++; return; }
    if (campo === 'source' && t.fatura && !cartaoDaFonte(valor)) delete t.fatura;
    t[campo] = valor; promover(t); n++;
  });
  agendarSalvarRv();
  renderRevisar(true);
  showToast(`${n} alterado(s)${pulados ? ` · ${pulados} pulado(s): categoria de outro tipo` : ''}.`, 'success');
}
async function excluirUmRv(id) {
  const t = allTxns.find(x => x.id === id);
  if (!t || !confirm(`Excluir "${t.description}" (${fmtCurrency(t.value)} em ${t.date})?`)) return;
  try { await excluirLancamentos([t]); } catch { showToast('Erro ao excluir.', 'error'); return; }
  rv.sel.delete(id);
  showToast('Excluído.', 'success');
}
async function excluirSelecionados() {
  const alvos = allTxns.filter(t => rv.sel.has(t.id));
  if (!alvos.length || !confirm(`Excluir ${alvos.length} lançamento(s)? Não dá para desfazer.`)) return;
  try { await excluirLancamentos(alvos); } catch { showToast('Erro ao excluir.', 'error'); return; }
  rv.sel.clear();
  renderRevisar(true);
  showToast(`${alvos.length} excluído(s).`, 'success');
}

// ---------------------------------------------------------------------
// Modais (importação e cartões), criados aqui para não mexer no HTML base
// ---------------------------------------------------------------------
document.body.insertAdjacentHTML('beforeend', `
<div class="modal-overlay" id="imp-modal" onclick="if(event.target===this)fecharImportacao()">
  <div class="modal-box imp-box">
    <div class="modal-header"><span class="modal-title">Importar extrato e revisar</span>
      <button class="modal-close" onclick="fecharImportacao()">&#x2715;</button></div>
    <div id="imp-body"></div>
  </div>
</div>
<div class="modal-overlay" id="cartoes-modal" onclick="if(event.target===this)fecharCartoes()">
  <div class="modal-box wide">
    <div class="modal-header"><span class="modal-title">Cartões de crédito</span>
      <button class="modal-close" onclick="fecharCartoes()">&#x2715;</button></div>
    <div id="cartoes-body"></div>
  </div>
</div>`);
