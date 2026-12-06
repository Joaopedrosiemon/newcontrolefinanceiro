// =====================================================================
// Telas: Início, Análise, Cartões e as folhas de lançamento
// =====================================================================

// ---------- Início ----------
function saldosPorConta() {
  const ult = {};
  S.saldos.forEach(s => {
    const k = s.conta || '';
    if (!ult[k] || parseDate(s.date) >= parseDate(ult[k].date)) ult[k] = s;
  });
  return Object.entries(ult).sort((a, b) => (a[0] ? 0 : 1) - (b[0] ? 0 : 1) || b[1].value - a[1].value);
}
function mesesSemDados() {
  const com = mesesComDados();
  const todos = [...com].filter(Boolean).sort();
  if (!todos.length) return [];
  const falta = [];
  for (let k = todos[0]; k < chaveHoje(); k = somarMeses(k, 1)) if (!com.has(k)) falta.push(k);
  return falta;
}
function faixaMeses(lista) {
  if (!lista.length) return '';
  const blocos = []; let ini = lista[0], ant = lista[0];
  for (let i = 1; i <= lista.length; i++) {
    const k = lista[i];
    if (k && k === somarMeses(ant, 1)) { ant = k; continue; }
    blocos.push(ini === ant ? nomeMes(ini, true) : `${nomeMes(ini, true)} a ${nomeMes(ant, true)}`);
    ini = ant = k;
  }
  return blocos.join(', ');
}

function telaInicio() {
  const hoje = new Date(), mes = chaveHoje();
  const ini = new Date(hoje.getFullYear(), hoje.getMonth(), 1);
  const l = noIntervalo(ini, hoje);
  const RL = receitaEntre(ini, hoje, l), gasto = somar(l, 'despesa'), rec = RL.liquida;
  const lims = limites(), limTot = Object.values(lims).reduce((a, b) => a + (+b || 0), 0);
  const diasMes = new Date(hoje.getFullYear(), hoje.getMonth() + 1, 0).getDate();
  const proj = hoje.getDate() >= 3 ? gasto / hoje.getDate() * diasMes : null;
  const inv = investidoEntre(ini, hoje);
  const pct = limTot ? gasto / limTot : 0;

  const avisos = [];
  const falta = mesesSemDados();
  if (falta.length) avisos.push(['📭', `<b>Sem dados em ${faixaMeses(falta)}.</b> Esses meses ficam fora das médias até você importar os extratos.`, `<button class="btn peq" onclick="irPara('importar')">Importar</button>`]);
  const pv = previstosSeparados();
  if (pv.rec.length || pv.desp.length) avisos.push(['🗓️', `<b>Pendentes antigos:</b> ${[pv.rec.length ? `${pv.rec.length} receita(s) prevista(s) (ex.: Comissão 12/12)` : '', pv.desp.length ? `${pv.desp.length} gasto(s) que ficaram pendentes` : ''].filter(Boolean).join(' e ')}. Não entram nas contas até você decidir.`, `<button class="btn peq" onclick="abrirPrevistos()">Resolver</button>`]);
  const semCat = S.txns.filter(t => conta(t) && !t.category).length;
  if (semCat) avisos.push(['🏷️', `<b>${semCat} lançamento(s) sem categoria.</b>`, `<button class="btn peq" onclick="S.ana.filtro='semcat';S.ana.modo='ano';irPara('analise')">Ver</button>`]);
  const ultimas = Object.entries(S.ajustes.ultimaImportacao || {});
  const atrasadas = ultimas.filter(([, u]) => (hoje - parseDate(u.ate)) / 86400000 > 10);
  if (atrasadas.length) avisos.push(['⏰', `<b>Extrato desatualizado:</b> ${atrasadas.map(([f, u]) => `${esc(f)} até ${u.ate.slice(0, 5)}`).join(' · ')}`, `<button class="btn peq" onclick="irPara('importar')">Importar</button>`]);

  const contas = saldosPorConta();
  const saldoHtml = contas.length ? `<div class="lista" style="box-shadow:none;margin:0 -16px -16px">${contas.map(([conta, s]) => {
    const velho = (hoje - parseDate(s.date)) / 86400000 > 15;
    return `<div class="linha"><div class="meio"><div class="t1">${esc(conta || 'Registrado à mão')}</div>
      <div class="t2">${s.origem === 'extrato' ? 'do extrato' : 'à mão'} · ${s.date}${velho ? ' · <span style="color:var(--orange)">desatualizado</span>' : ''}</div></div>
      <div class="dir num" style="font-weight:600">${moeda(s.value)}</div></div>`;
  }).join('')}</div>` : `<p class="muted small">Importe um extrato OFX: o saldo da conta vem junto, sem digitar.</p>`;

  const cats = porCategoria(l).slice(0, 6);
  const catsHtml = cats.length ? cats.map(([c, v]) => {
    const lim = +lims[c] || 0, p = lim ? v / lim : 0;
    return `<div class="cat-linha" data-cat="${esc(c)}" onclick="abrirCategoria(this.dataset.cat)">
      <div class="cat-top"><span class="cat-nome">${icone(c)} ${esc(c)}</span><span class="num">${moeda0(v)}${lim ? `<span class="tiny"> / ${moeda0(lim)}</span>` : ''}</span></div>
      ${lim ? `<div class="prog ${p > 1 ? 'estouro' : p > .85 ? 'alerta' : ''}"><i style="width:${Math.min(100, p * 100)}%"></i></div>` : ''}</div>`;
  }).join('') : '<p class="muted small" style="padding:0 16px">Nenhum gasto neste mês ainda.</p>';

  const fats = [];
  S.ajustes.cartoes.forEach(c => {
    const chaves = new Set(); S.txns.forEach(t => { if (t.source === c.nome) chaves.add(faturaDe(t)); });
    [...chaves].sort().forEach(k => {
      const sit = situacaoFatura(c, k); if (sit === 'paga' || sit === 'futura' || k < somarMeses(chaveHoje(), -2)) return;
      const tot = totalItens(itensDaFatura(c, k)); if (tot <= 0) return;
      fats.push({ c, k, sit, tot });
    });
  });
  const fatHtml = fats.length ? fats.map(f => `<div class="linha toque" onclick="S.cart.id='${f.c.id}';S.cart.abertas=new Set(['${f.k}']);irPara('cartoes')">
      <div class="ico">💳</div><div class="meio"><div class="t1">${esc(f.c.nome)} · ${nomeMes(f.k, true)}</div>
      <div class="t2">${cartaoConfigurado(f.c) ? 'vence ' + fmtDate(vencimentoDe(f.c, f.k)).slice(0, 5) : 'sem dias de fechamento'}</div></div>
      <div class="dir"><div class="num" style="font-weight:600">${moeda(f.tot)}</div><span class="tag ${f.sit}">${ROTULO_FATURA[f.sit]}</span></div></div>`).join('')
    : '<p class="muted small" style="padding:0 16px">Nenhuma fatura em aberto.</p>';

  const recentes = S.txns.filter(t => conta(t)).sort((a, b) => parseDate(b.date) - parseDate(a.date)).slice(0, 6);

  $('#app').innerHTML = `
    <h1 class="titulo-tela">Início</h1>
    <p class="sub-tela">${capitalizar(DIAS_SEMANA[hoje.getDay()])}, ${hoje.getDate()} de ${MESES[hoje.getMonth()]}</p>
    ${avisos.map(([i, t, b]) => `<div class="aviso"><div class="ico">${i}</div><div class="meio">${t}</div>${b}</div>`).join('')}
    <div class="grid">
      <div class="card c8">
        <div class="card-tit"><h3>${capitalizar(MESES[hoje.getMonth()])}</h3><button class="acao" onclick="S.ana.modo='mes';S.ana.mes='${mes}';irPara('analise')">Detalhes ›</button></div>
        <div class="kpi-rot">Gastos pessoais${inv ? ` <span class="tiny">· fora daqui: ${moeda0(inv)} em ${esc(catsFora().filter(c => catsDo('despesa').includes(c)).join(', ') || 'investimento')}</span>` : ''}</div>
        <div class="hero num">${moeda(gasto)}</div>
        ${limTot ? `<div style="margin:12px 0 6px" class="prog ${pct > 1 ? 'estouro' : pct > .85 ? 'alerta' : ''}"><i style="width:${Math.min(100, pct * 100)}%"></i></div>
        <div class="tiny">${Math.round(pct * 100)}% do orçamento de ${moeda0(limTot)}${proj ? ` · no ritmo atual, ${moeda0(proj)} até o fim do mês` : ''}</div>` : ''}
        <div class="kpis" style="grid-template-columns:repeat(3,1fr);margin-top:16px">
          <div><div class="kpi-rot">Receitas</div><div class="num pos" style="font-weight:600;font-size:17px">${moeda(rec)}</div></div>
          <div><div class="kpi-rot">Sobra</div><div class="num ${rec - gasto >= 0 ? 'pos' : 'neg'}" style="font-weight:600;font-size:17px">${moeda(rec - gasto)}</div></div>
          <div><div class="kpi-rot">Por dia</div><div class="num" style="font-weight:600;font-size:17px">${moeda(gasto / hoje.getDate())}</div></div>
        </div>
      </div>
      <div class="card c4"><div class="card-tit"><h3>Saldo nas contas</h3></div>${saldoHtml}</div>
      <div class="card c12"><div class="card-tit"><h3>Últimos 12 meses</h3><button class="acao" onclick="S.ana.modo='mes';S.ana.mes='${mes}';irPara('analise')">Mês a mês ›</button></div>${cartao12(resumo12(mes), true)}</div>
      <div class="card c6" style="padding:16px 0 8px"><div class="card-tit" style="padding:0 16px"><h3>Onde foi o dinheiro</h3><button class="acao" onclick="S.ana.modo='mes';S.ana.mes='${mes}';irPara('analise')">Tudo ›</button></div>${catsHtml}</div>
      <div class="card c6" style="padding:16px 0 4px"><div class="card-tit" style="padding:0 16px"><h3>Faturas</h3><button class="acao" onclick="irPara('cartoes')">Cartões ›</button></div>${fatHtml}</div>
    </div>
    <div class="secao">Últimos lançamentos</div>
    <div class="lista">${recentes.map(linhaTxn).join('') || '<div class="linha muted">Nada ainda. Comece importando um extrato.</div>'}</div>`;
}

// Previsto: lançado como pendente fora do cartão (simulação/recorrência antiga). Não entra nas contas.
const previsto = t => !efetivado(t) && !cartaoDaFonte(t.source);
function linhaTxn(t) {
  const rec = t.type === 'receita';
  return `<div class="linha toque" onclick="abrirEdicao('${esc(t.id)}')">
    <div class="ico">${t.category ? icone(t.category) : '🏷️'}</div>
    <div class="meio"><div class="t1">${esc(t.description || '(sem descrição)')}${t.installment ? ` <span class="tiny">${esc(t.installment)}</span>` : ''}</div>
      <div class="t2">${t.category ? esc(t.category) : '<span style="color:var(--orange)">sem categoria</span>'}${t.source ? ' · ' + esc(t.source) : ''}</div></div>
    <div class="dir num ${previsto(t) ? 'muted' : rec ? 'pos' : ''}" style="font-weight:500">${previsto(t) ? '<span class="tag">previsto</span> ' : ''}${rec ? '+' : ''}${moeda(t.value)}</div></div>`;
}
function previstosSeparados() {
  const hoje = inicioDia(new Date()), l = S.txns.filter(previsto).sort((a, b) => parseDate(a.date) - parseDate(b.date));
  return { rec: l.filter(t => t.type === 'receita'), desp: l.filter(t => t.type === 'despesa' && inicioDia(parseDate(t.date)) <= hoje) };
}
function abrirPrevistos() {
  const { rec, desp } = previstosSeparados();
  const item = (t, cls, marcado) => `<label class="linha toque"><input type="checkbox" class="${cls}" value="${esc(t.id)}" ${marcado ? 'checked' : ''}/>
      <div class="meio"><div class="t1">${esc(t.description)}</div><div class="t2">${t.date} · ${esc(t.category || '')}</div></div>
      <div class="dir num ${t.type === 'receita' ? 'pos' : ''}">${moeda(t.value)}</div></label>`;
  abrirFolha('Pendentes antigos', `
    ${rec.length ? `<div class="secao" style="margin-top:4px">Receitas previstas · ${rec.length}</div>
    <p class="small muted" style="margin:0 4px 8px">Simulações e recorrências lançadas à mão (ex.: Comissão 12/12). A receita de verdade vem do extrato: o normal é apagar.</p>
    <div class="lista">${rec.map(t => item(t, 'pv-r', true)).join('')}</div>
    <div style="display:flex;gap:8px;margin-top:10px"><button class="btn perigo" style="flex:1" onclick="previstosAcao('pv-r','apagar')">Apagar marcadas</button><button class="btn" style="flex:1" onclick="previstosAcao('pv-r','confirmar')">Aconteceram</button></div>` : ''}
    ${desp.length ? `<div class="secao">Gastos pendentes já vencidos · ${desp.length}</div>
    <p class="small muted" style="margin:0 4px 8px">Ficaram "pendentes" no sistema antigo, sem cartão informado. Muitos são compras reais (ex.: cartão de abril). Confirme os que aconteceram; hoje eles não entram nas contas.</p>
    <div class="lista">${desp.map(t => item(t, 'pv-d', true)).join('')}</div>
    <div style="display:flex;gap:8px;margin-top:10px"><button class="btn pri" style="flex:1" onclick="previstosAcao('pv-d','confirmar')">Aconteceram</button><button class="btn perigo" style="flex:1" onclick="previstosAcao('pv-d','apagar')">Apagar marcados</button></div>` : ''}
    ${!rec.length && !desp.length ? '<div class="lista"><div class="linha muted">Nada pendente.</div></div>' : ''}`);
}
async function previstosAcao(cls, acao) {
  const ids = new Set([...document.querySelectorAll('.' + cls + ':checked')].map(e => e.value));
  const lista = S.txns.filter(t => ids.has(t.id)); if (!lista.length) { toast('Marque ao menos um.'); return; }
  if (acao === 'apagar') {
    if (!confirm(`Apagar ${lista.length} lançamento(s)?`)) return;
    if (await removerTxns(lista)) { desenhar(); abrirPrevistos(); toast(`${lista.length} apagado(s).`); }
  } else {
    const antes = lista.map(t => [t, t.status, t.legacy]); lista.forEach(t => { t.status = 'efetivado'; promover(t); });
    try { await salvarTxns(); } catch { antes.forEach(([t, s, l]) => { t.status = s; t.legacy = l; }); toast('Erro ao salvar.'); return; }
    desenhar(); abrirPrevistos(); toast(`${lista.length} confirmado(s): agora entram nas contas.`);
  }
}
function abrirCategoria(cat) { S.ana.cat = cat; S.ana.catAberta = cat; irPara('analise'); }

// ---------- Análise ----------
// Receitas, gastos e quanto sobrou em cada um dos 12 meses até fimK (meses sem dados ficam marcados)
function resumo12(fimK) {
  const com = mesesComDados(), meses = [];
  for (let i = 11; i >= 0; i--) {
    const k = somarMeses(fimK, -i), [y, m] = k.split('-').map(Number);
    const l = noIntervalo(new Date(y, m - 1, 1), new Date(y, m, 0));
    meses.push({ k, rec: receitaEntre(new Date(y, m - 1, 1), new Date(y, m, 0), l).liquida, gasto: somar(l, 'despesa'), inv: investidoEntre(new Date(y, m - 1, 1), new Date(y, m, 0)), vazio: !com.has(k), parcial: k === chaveHoje() });
  }
  const ok = meses.filter(x => !x.vazio);
  const rec = r2(ok.reduce((a, x) => a + x.rec, 0)), gasto = r2(ok.reduce((a, x) => a + x.gasto, 0));
  return { meses, rec, gasto, inv: r2(ok.reduce((a, x) => a + x.inv, 0)), poupou: r2(rec - gasto), taxa: rec > 0 ? (rec - gasto) / rec : null, nMeses: ok.length };
}
function cartao12(R, compacto) {
  const pct = R.taxa == null ? '—' : Math.round(R.taxa * 100) + '%';
  const kp = (rot, v, cls, sub) => `<div><div class="kpi-rot">${rot}</div><div class="num ${cls}" style="font-weight:700;font-size:${compacto ? 19 : 22}px;letter-spacing:-.02em">${v}</div>${sub ? `<div class="tiny">${sub}</div>` : ''}</div>`;
  const maxAbs = Math.max(1, ...R.meses.filter(x => !x.vazio).map(x => Math.abs(x.rec - x.gasto)));
  return `<div class="kpis" style="grid-template-columns:repeat(4,1fr);gap:8px">
      ${kp('Receitas', moeda0(R.rec), 'pos')}${kp('Gastos', moeda0(R.gasto), '')}${kp('Poupou', moeda0(R.poupou), R.poupou >= 0 ? 'pos' : 'neg')}${kp('Poupado', pct, R.poupou >= 0 ? 'pos' : 'neg', 'da receita')}
    </div>
    <div class="tiny" style="margin:8px 0 4px">Soma dos ${R.nMeses} mês(es) com dados nos últimos 12${R.nMeses < 12 ? `. ${12 - R.nMeses} sem dados ficam fora` : ''}.${R.inv ? ` Investido no trabalho/negócio (fora dos gastos): <b class="num">${moeda0(R.inv)}</b>.` : ''}</div>
    ${compacto ? '' : `<div class="tab12">
      <div class="tab12-l cab"><span>Mês</span><span>Receitas</span><span>Gastos</span><span>Poupou</span></div>
      ${R.meses.slice().reverse().map(x => x.vazio ? `<div class="tab12-l vazio"><span>${nomeMes(x.k, true)}</span><span class="tiny" style="grid-column:span 3">sem dados</span></div>` : `
        <div class="tab12-l toque" onclick="S.ana.modo='mes';S.ana.mes='${x.k}';telaAnalise();scrollTo({top:0,behavior:'smooth'})"><span>${nomeMes(x.k, true)}${x.parcial ? ' <span class="tiny">até hoje</span>' : ''}</span>
          <span class="num pos">${moeda0(x.rec)}</span><span class="num">${moeda0(x.gasto)}</span>
          <span class="num ${x.rec - x.gasto >= 0 ? 'pos' : 'neg'}"><i class="barrinha ${x.rec - x.gasto >= 0 ? 'p' : 'n'}" style="width:${Math.round(Math.abs(x.rec - x.gasto) / maxAbs * 40)}px"></i>${moeda0(x.rec - x.gasto)}</span></div>`).join('')}
    </div>`}`;
}
function periodoAnalise() {
  const hoje = inicioDia(new Date()), a = S.ana;
  if (a.modo === '30') {
    const ini = somarDias(hoje, -29);
    return { ini, fim: hoje, pIni: somarDias(ini, -30), pFim: somarDias(ini, -1), rot: 'Últimos 30 dias' };
  }
  if (a.modo === 'ano') {
    const ini = new Date(a.ano, 0, 1), fimAno = new Date(a.ano, 11, 31);
    const fim = fimAno > hoje ? hoje : fimAno;
    const dur = Math.round((fim - ini) / 86400000);
    return { ini, fim, pIni: new Date(a.ano - 1, 0, 1), pFim: somarDias(new Date(a.ano - 1, 0, 1), dur), rot: String(a.ano) };
  }
  const [y, m] = a.mes.split('-').map(Number);
  const ini = new Date(y, m - 1, 1), fimMes = new Date(y, m, 0);
  const fim = fimMes > hoje ? hoje : fimMes;
  const dias = fim.getDate();
  const pIni = new Date(y, m - 2, 1), pFimMes = new Date(y, m - 1, 0);
  const pFim = new Date(y, m - 2, Math.min(dias, pFimMes.getDate()));
  return { ini, fim, pIni, pFim, rot: capitalizar(nomeMes(a.mes)) };
}
function navegarPeriodo(d) {
  if (S.ana.modo === 'mes') { const n = somarMeses(S.ana.mes, d); if (n <= chaveHoje()) S.ana.mes = n; }
  if (S.ana.modo === 'ano') { const n = S.ana.ano + d; if (n <= new Date().getFullYear()) S.ana.ano = n; }
  S.ana.limite = 60; telaAnalise();
}

function telaAnalise() {
  if (S.ana.revisao) { telaRevisao(); return; }
  const a = S.ana, P = periodoAnalise();
  const l = noIntervalo(P.ini, P.fim), lp = noIntervalo(P.pIni, P.pFim);
  const RL = receitaEntre(P.ini, P.fim, l), gasto = somar(l, 'despesa'), rec = RL.liquida, gastoAnt = somar(lp, 'despesa');
  const dias = Math.round((P.fim - P.ini) / 86400000) + 1;
  const varPct = gastoAnt > 0 ? (gasto - gastoAnt) / gastoAnt * 100 : null;
  const semDadosAnt = !lp.length;
  const navegavel = a.modo !== '30';
  const podeAvancar = a.modo === 'mes' ? a.mes < chaveHoje() : a.ano < new Date().getFullYear();

  // Categorias
  const lims = limites();
  const cats = porCategoria(l);
  const catsHtml = cats.map(([c, v]) => {
    const lim = a.modo === 'mes' ? +lims[c] || 0 : 0, p = lim ? v / lim : 0, aberta = a.catAberta === c;
    let det = '';
    if (aberta) {
      const porDesc = {};
      l.filter(t => t.type === 'despesa' && (t.category || 'Sem categoria') === c).forEach(t => {
        const k = titulo((t.description || '').split('|')[0]) || '(sem descrição)';
        porDesc[k] = porDesc[k] || { v: 0, n: 0 }; porDesc[k].v += t.value; porDesc[k].n++;
      });
      det = `<div class="cat-det">${Object.entries(porDesc).sort((x, y) => y[1].v - x[1].v).slice(0, 10).map(([d, o]) =>
        `<div class="linha"><div class="meio"><div class="t1">${esc(d)}</div></div><div class="dir small"><span class="tiny">${o.n}× </span><span class="num">${moeda(o.v)}</span></div></div>`).join('')}
        <div style="padding-top:6px"><button class="link-btn small" data-cat="${esc(c)}" onclick="event.stopPropagation();S.ana.cat=this.dataset.cat;telaAnalise();document.getElementById('lanc').scrollIntoView({behavior:'smooth'})">Ver os lançamentos ›</button></div></div>`;
    }
    return `<div class="cat-linha" data-cat="${esc(c)}" onclick="S.ana.catAberta=S.ana.catAberta===this.dataset.cat?'':this.dataset.cat;telaAnalise()">
      <div class="cat-top"><span class="cat-nome">${icone(c)} ${esc(c)}</span>
        <span class="num">${moeda(v)} <span class="tiny">${gasto ? Math.round(v / gasto * 100) : 0}%</span></span></div>
      <div class="prog"><i style="width:${cats[0][1] ? v / cats[0][1] * 100 : 0}%"></i></div>
      ${lim ? `<div class="tiny" style="margin-top:3px">${p > 1 ? `<span class="neg">acima do limite de ${moeda0(lim)}</span>` : `limite ${moeda0(lim)} · ${Math.round(p * 100)}% usado`}</div>` : ''}${det}</div>`;
  }).join('') || '<p class="muted small" style="padding:0 16px">Nenhum gasto no período.</p>';

  // Lançamentos
  const busca = chaveTexto(a.busca);
  const lanc = (busca ? S.txns.filter(t => t.category !== 'Ajuste') : S.txns.filter(t => { const d = inicioDia(parseDate(t.date)); return d >= P.ini && d <= P.fim && t.category !== 'Ajuste'; }))
    .filter(t => a.filtro === 'despesa' ? t.type === 'despesa' : a.filtro === 'receita' ? t.type === 'receita' : a.filtro === 'semcat' ? !t.category : true)
    .filter(t => !a.cat || (t.category || 'Sem categoria') === a.cat)
    .filter(t => !busca || chaveTexto(t.description).includes(busca) || chaveTexto(t.category).includes(busca) || chaveTexto(t.source).includes(busca))
    .sort((x, y) => parseDate(y.date) - parseDate(x.date));
  let lancHtml = '', diaAnt = '';
  lanc.slice(0, a.limite).forEach(t => {
    if (t.date !== diaAnt) { diaAnt = t.date; const d = parseDate(t.date); lancHtml += `<div class="dia-cab">${capitalizar(DIAS_SEMANA[d.getDay()])}, ${d.getDate()} de ${MESES[d.getMonth()]}${d.getFullYear() !== new Date().getFullYear() ? ' de ' + d.getFullYear() : ''}</div>`; }
    lancHtml += linhaTxn(t);
  });
  const totLanc = r2(lanc.reduce((s, t) => s + (t.type === 'receita' ? t.value : -t.value), 0));

  $('#app').innerHTML = `
    <h1 class="titulo-tela">Análise</h1>
    <div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap;margin:8px 0 16px">
      <div class="seg">${[['mes', 'Mês'], ['30', '30 dias'], ['ano', 'Ano']].map(([k, r]) => `<button class="${a.modo === k ? 'ativo' : ''}" onclick="S.ana.modo='${k}';S.ana.limite=60;telaAnalise()">${r}</button>`).join('')}</div>
      ${navegavel ? `<div style="display:flex;align-items:center;gap:4px"><button class="btn peq" onclick="navegarPeriodo(-1)" aria-label="Anterior">‹</button>
        <b style="min-width:130px;text-align:center">${P.rot}</b><button class="btn peq" onclick="navegarPeriodo(1)" ${podeAvancar ? '' : 'disabled'} aria-label="Seguinte">›</button></div>` : `<b>${P.rot}</b>`}
      <span class="tiny">${fmtDate(P.ini).slice(0, 5)} a ${fmtDate(P.fim).slice(0, 5)}</span>
      <span style="flex:1"></span>
      <button class="btn peq pri" onclick="S.ana.revisao=true;telaRevisao()">Revisar em grupos</button><button class="btn peq" onclick="abrirCategorias()">Categorias</button><button class="btn peq" onclick="abrirOrcamento()">Orçamento</button>
    </div>
    <div class="kpis">
      <div class="kpi"><div class="kpi-rot">Gastos</div><div class="kpi-val num">${moeda0(gasto)}</div>
        <div class="kpi-sub">${varPct === null ? (semDadosAnt ? 'sem dados no período anterior' : '—') : `<span class="${varPct > 0 ? 'neg' : 'pos'}">${varPct > 0 ? '▲' : '▼'} ${Math.abs(Math.round(varPct))}%</span> vs período anterior`}</div></div>
      <div class="kpi"><div class="kpi-rot">Receitas líquidas</div><div class="kpi-val num pos">${moeda0(rec)}</div><div class="kpi-sub">${RL.total ? `entrou ${moeda0(RL.bruta)} − ${moeda0(RL.total)} abatidos` : `${l.filter(t => t.type === 'receita').length} entradas`}</div></div>
      <div class="kpi"><div class="kpi-rot">Sobra</div><div class="kpi-val num ${rec - gasto >= 0 ? 'pos' : 'neg'}">${moeda0(rec - gasto)}</div><div class="kpi-sub">receitas − gastos</div></div>
      <div class="kpi"><div class="kpi-rot">Média por dia</div><div class="kpi-val num">${moeda0(gasto / dias)}</div><div class="kpi-sub">${dias} dias</div></div>
    </div>
    ${rec || RL.bruta ? `<div class="tiny" style="margin:10px 4px 0">De onde veio: ${(() => {
      const por = {}; l.filter(t => t.type === 'receita').forEach(t => { por[t.category || 'Outros'] = (por[t.category || 'Outros'] || 0) + t.value; });
      const imed = categoriaAtual('Imediata Planejados', 'receita'), sal = categoriaAtual('GMAD', 'receita');
      if (RL.empresa) por[imed] = (por[imed] || 0) - RL.empresa; if (RL.devolucao) por[sal] = (por[sal] || 0) - RL.devolucao;
      return Object.entries(por).filter(([, v]) => Math.abs(v) >= 1).sort((x, y) => y[1] - x[1]).map(([c, v]) => `${esc(c)} <b class="num">${moeda0(v)}</b>${c === imed && RL.empresa ? ` <span class="muted">(já sem ${moeda0(RL.empresa)} de custos da empresa)</span>` : ''}${c === sal && RL.devolucao ? ` <span class="muted">(já sem ${moeda0(RL.devolucao)} devolvidos)</span>` : ''}`).join(' · ');
    })()}</div>` : ''}
    ${investidoEntre(P.ini, P.fim) ? `<div class="tiny" style="margin:10px 4px 0">Fora dos gastos pessoais: <b class="num">${moeda(investidoEntre(P.ini, P.fim))}</b> em ${esc(catsFora().filter(c => catsDo('despesa').includes(c)).join(', ') || catsFora().join(', '))} (investimento). <button class="link-btn small" style="padding:0" onclick="abrirCategorias()">Mudar</button></div>` : ''}
    <div class="grid" style="margin-top:16px">
      <div class="card c12"><div class="card-tit"><h3>${a.modo === 'ano' ? 'Gastos por mês' : 'Ritmo do gasto'}</h3><span class="tiny">${a.modo === 'ano' ? '' : 'acumulado no período'}</span></div>
        <div id="ritmo-txt" class="small" style="margin:-4px 0 8px"></div><div id="g1"></div><div class="legenda-graf" id="g1-leg"></div><div id="maiores"></div></div>
      <div class="card c6" style="padding:16px 0 8px"><div class="card-tit" style="padding:0 16px"><h3>Categorias</h3><span class="tiny">toque para detalhar</span></div>${catsHtml}</div>
      <div class="card c6"><div class="card-tit"><h3>Últimos 12 meses</h3><span class="tiny">até ${nomeMes(a.modo === 'mes' ? a.mes : chaveHoje(), true)}</span></div>${cartao12(resumo12(a.modo === 'mes' ? a.mes : chaveHoje()))}</div>
    </div>
    <div class="secao" id="lanc">Lançamentos</div>
    <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-bottom:10px">
      <div class="busca" style="flex:1;min-width:200px"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>
        <input class="inp" id="busca" placeholder="Buscar em todos os lançamentos" value="${esc(a.busca)}"/></div>
      <div class="chips">${[['todos', 'Todos'], ['despesa', 'Gastos'], ['receita', 'Receitas'], ['semcat', 'Sem categoria']].map(([k, r]) => `<button class="chip ${a.filtro === k ? 'ativo' : ''}" onclick="S.ana.filtro='${k}';S.ana.limite=60;telaAnalise()">${r}</button>`).join('')}
        ${a.cat ? `<button class="chip ativo" onclick="S.ana.cat='';telaAnalise()">${esc(a.cat)} ✕</button>` : ''}</div>
    </div>
    <div class="tiny" style="margin:0 4px 6px">${lanc.length} lançamento(s)${busca ? ' em todo o histórico' : ''} · saldo ${moeda(totLanc)} · <button class="link-btn small" style="padding:0" onclick="exportarCSV()">Exportar CSV</button></div>
    <div class="lista">${lancHtml || '<div class="linha muted">Nada encontrado.</div>'}</div>
    ${lanc.length > a.limite ? `<div style="text-align:center;margin-top:12px"><button class="btn" onclick="S.ana.limite+=100;telaAnalise()">Mostrar mais</button></div>` : ''}`;

  // Busca sem perder o foco
  const inp = $('#busca');
  inp.oninput = () => { clearTimeout(inp._t); inp._t = setTimeout(() => { S.ana.busca = inp.value; S.ana.limite = 60; telaAnalise(); const n = $('#busca'); n.focus(); n.setSelectionRange(n.value.length, n.value.length); }, 250); };

  // Gráfico 1
  const com = mesesComDados();
  if (a.modo === 'ano') {
    const dados = [];
    for (let m = 1; m <= 12; m++) {
      const k = `${a.ano}-${pad2(m)}`; if (k > chaveHoje()) break;
      const v = somar(l.filter(t => chaveDaData(t.date) === k), 'despesa');
      dados.push({ rot: MESES_CURTOS[m - 1], valor: v, vazio: !com.has(k), dica: com.has(k) ? `<b>${moeda(v)}</b>${nomeMes(k)}` : `<b>Sem dados</b>${nomeMes(k)}` });
    }
    graficoBarras($('#g1'), dados);
  } else {
    // Ritmo: gasto acumulado dia a dia, contra o período anterior e o ritmo do orçamento
    const acum = (ini, nDias, lista) => { const por = {}; lista.filter(t => t.type === 'despesa').forEach(t => { por[t.date] = (por[t.date] || 0) + t.value; });
      let s2 = 0; return Array.from({ length: nDias }, (_, i) => r2(s2 += por[fmtDate(somarDias(ini, i))] || 0)); };
    const nDias = a.modo === 'mes' ? new Date(P.ini.getFullYear(), P.ini.getMonth() + 1, 0).getDate() : 30;
    const atual = acum(P.ini, dias, l), atualCheio = [...atual, ...Array(nDias - dias).fill(null)];
    const ant = acum(P.pIni, nDias, noIntervalo(P.pIni, a.modo === 'mes' ? new Date(P.pIni.getFullYear(), P.pIni.getMonth() + 1, 0) : P.pFim));
    const limTot = a.modo === 'mes' ? Object.values(lims).reduce((x, y) => x + (+y || 0), 0) : 0;
    const orc = limTot ? Array.from({ length: nDias }, (_, i) => r2(limTot / nDias * (i + 1))) : null;
    const series = [{ nome: a.modo === 'mes' ? 'Este mês' : 'Últimos 30 dias', classe: 's1', valores: atualCheio }];
    if (!semDadosAnt) series.push({ nome: a.modo === 'mes' ? 'Mês anterior' : '30 dias antes', classe: 's2', valores: ant });
    if (orc) series.push({ nome: 'Orçamento', classe: 's3', valores: orc, tracejada: true });
    const rot = Array.from({ length: nDias }, (_, i) => a.modo === 'mes' ? String(i + 1) : fmtDate(somarDias(P.ini, i)).slice(0, 5));
    graficoLinhas($('#g1'), series, rot, { dica: i => `<b>${rot[i]}${a.modo === 'mes' ? ' de ' + MESES[P.ini.getMonth()] : ''}</b>` + series.map(se => se.valores[i] == null ? '' : `<div>${esc(se.nome)}: <span class="num">${moeda0(se.valores[i])}</span></div>`).join('') });
    $('#g1-leg').innerHTML = series.map(se => `<span><i class="leg-${se.classe}"></i>${esc(se.nome)}</span>`).join('');
    const hojeAcum = atual[dias - 1] || 0, antMesmo = ant[dias - 1], orcMesmo = orc ? orc[dias - 1] : null;
    $('#ritmo-txt').innerHTML = `Até o dia ${a.modo === 'mes' ? P.fim.getDate() : fmtDate(P.fim).slice(0, 5)}: <b class="num">${moeda0(hojeAcum)}</b>` +
      (antMesmo != null && !semDadosAnt ? ` · no mesmo ponto antes: <span class="num">${moeda0(antMesmo)}</span> (<span class="${hojeAcum > antMesmo ? 'neg' : 'pos'}">${hojeAcum > antMesmo ? '+' : '−'}${moeda0(Math.abs(hojeAcum - antMesmo))}</span>)` : '') +
      (orcMesmo ? ` · orçamento até aqui: <span class="num">${moeda0(orcMesmo)}</span>` : '');
    // Os maiores gastos do período: explicam os degraus da curva
    const top = l.filter(t => t.type === 'despesa').sort((x, y) => y.value - x.value).slice(0, 3);
    $('#maiores').innerHTML = top.length ? `<div class="secao" style="margin:14px 0 6px">Maiores gastos do período</div><div class="lista" style="box-shadow:none;background:transparent">${top.map(linhaTxn).join('')}</div>` : '';
  }
}

function exportarCSV() {
  const linhas = [['Data', 'Descrição', 'Categoria', 'Valor', 'Fonte', 'Tipo', 'Status', 'Parcela']];
  S.txns.filter(t => t.category !== 'Ajuste').sort((a, b) => parseDate(a.date) - parseDate(b.date))
    .forEach(t => linhas.push([t.date, t.description, t.category, String(t.value).replace('.', ','), t.source, t.type, t.status, t.installment || '']));
  const csv = '﻿' + linhas.map(l => l.map(c => `"${String(c ?? '').replace(/"/g, '""')}"`).join(';')).join('\n');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
  a.download = `controle-financeiro-${hojeStr().replace(/\//g, '-')}.csv`; a.click();
}

// ---------- Orçamento ----------
function abrirOrcamento() {
  const lims = limites(), med = limitesPadrao();
  abrirFolha('Orçamento do mês', `
    <p class="small muted" style="margin-top:0">Limite por categoria. Em cinza, a média dos 3 últimos meses.</p>
    <div class="lista">${catsDo('despesa').map((c, i) => `<div class="linha"><div class="ico">${icone(c)}</div><div class="meio"><div class="t1">${esc(c)}</div><div class="t2">média ${moeda0(med[c])}</div></div>
      <input class="inp num" style="width:110px;text-align:right" type="number" min="0" step="10" id="lim-${i}" value="${Math.round(+lims[c] || 0)}"/></div>`).join('')}</div>`,
    { acao: `<button class="link-btn" style="font-weight:600" onclick="salvarOrcamento()">Salvar</button>` });
}
async function salvarOrcamento() {
  const antes = S.orc.limites, novo = {};
  catsDo('despesa').forEach((c, i) => { novo[c] = Math.max(0, Math.round(+$('#lim-' + i).value || 0)); });
  S.orc.limites = novo;
  try { await salvarOrc(); } catch { S.orc.limites = antes; toast('Erro ao salvar.'); return; }
  fecharFolha(); desenhar(); toast('Orçamento salvo.');
}

// ---------- Cartões ----------
function telaCartoes() {
  const cs = S.ajustes.cartoes;
  if (!S.cart.id || !cs.some(c => c.id === S.cart.id)) S.cart.id = cs[0]?.id;
  const c = cs.find(x => x.id === S.cart.id);
  if (!c) { $('#app').innerHTML = `<h1 class="titulo-tela">Cartões</h1><div class="card"><button class="btn pri" onclick="abrirCartao()">Cadastrar cartão</button></div>`; return; }
  const chaves = new Set([chaveHoje(), somarMeses(chaveHoje(), 1)]);
  S.txns.forEach(t => { if (t.source === c.nome) chaves.add(faturaDe(t)); });
  const fats = [...chaves].filter(Boolean).sort().reverse().map(k => { const it = itensDaFatura(c, k); return { k, it, tot: totalItens(it), sit: situacaoFatura(c, k) }; });
  if (!S.cart.abertas.size) { const alvo = fats.find(f => f.sit === 'fechada' || f.sit === 'vencida') || fats.find(f => f.sit === 'aberta'); if (alvo) S.cart.abertas.add(alvo.k); }
  const aPagar = fats.filter(f => f.sit === 'fechada' || f.sit === 'vencida').reduce((s, f) => s + f.tot, 0);
  const aberta = fats.find(f => f.sit === 'aberta');
  const prox = fats.filter(f => f.sit === 'futura').reduce((s, f) => s + f.tot, 0);

  const lista = fats.slice(0, 18).map(f => {
    const ab = S.cart.abertas.has(f.k), pago = pagamentoFatura(c, f.k);
    const sub = cartaoConfigurado(c) ? `vence ${fmtDate(vencimentoDe(c, f.k))} · compras de ${fmtDate(fechamentoDe(c, somarMeses(f.k, -1))).slice(0, 5)} a ${fmtDate(somarDias(fechamentoDe(c, f.k), -1)).slice(0, 5)}` : '';
    return `<div class="fat"><div class="fat-cab" onclick="alternarFatura('${f.k}')">
        <div class="meio" style="flex:1"><div style="font-weight:600">${capitalizar(nomeMes(f.k))}</div><div class="tiny">${sub}</div></div>
        <span class="tag ${f.sit}">${ROTULO_FATURA[f.sit]}</span>
        <div class="dir"><div class="num" style="font-weight:600">${moeda(f.tot)}</div><div class="tiny">${f.it.length} itens</div></div><span class="chev">${ab ? '⌄' : '›'}</span></div>
      ${ab ? `<div class="fat-itens">${f.it.map(t => `<div class="linha"><div class="meio toque" onclick="abrirEdicao('${esc(t.id)}')"><div class="t1">${esc(t.description)}${t.installment ? ` <span class="tiny">${esc(t.installment)}</span>` : ''}</div>
          <div class="t2">${t.date} · ${esc(t.category || 'sem categoria')}</div></div>
          <div class="dir num ${t.type === 'receita' ? 'pos' : ''}">${t.type === 'receita' ? '−' : ''}${moeda(t.value)}</div>
          <button class="mover" title="Fatura anterior" onclick="moverFatura('${esc(t.id)}',-1)">‹</button><button class="mover" title="Fatura seguinte" onclick="moverFatura('${esc(t.id)}',1)">›</button></div>`).join('') || '<div class="muted small" style="padding:8px 0">Nada nesta fatura.</div>'}
        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-top:10px">
          ${pago ? `<span class="small muted">Paga em ${esc(pago.em)}${pago.valor != null ? ' · ' + moeda(pago.valor) : ''}</span><button class="btn peq perigo" onclick="desfazerPagamento('${f.k}')">Desfazer</button>`
            : f.it.length ? `<span class="small muted">O pagamento da fatura não conta como gasto: as compras já contam.</span><button class="btn peq pri" onclick="abrirPagamento('${f.k}')">Marcar como paga</button>` : ''}
        </div></div>` : ''}</div>`;
  }).join('');

  $('#app').innerHTML = `
    <h1 class="titulo-tela">Cartões</h1>
    <div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap;margin:8px 0 16px">
      <div class="seg">${cs.map(x => `<button class="${x.id === c.id ? 'ativo' : ''}" onclick="S.cart.id='${x.id}';S.cart.abertas=new Set();telaCartoes()">${esc(x.nome)}</button>`).join('')}</div>
      <span class="tiny">${cartaoConfigurado(c) ? `Fecha dia ${c.fechamento} · vence dia ${c.vencimento}` : ''}</span>
      <span style="flex:1"></span>
      <button class="btn peq" onclick="abrirCartao('${c.id}')">Ajustar</button><button class="btn peq" onclick="abrirCartao()">Novo cartão</button>
    </div>
    ${cartaoConfigurado(c) ? '' : `<div class="aviso"><div class="ico">📅</div><div class="meio"><b>Informe o dia de fechamento e o de vencimento do ${esc(c.nome)}.</b> Sem isso, cada compra fica na fatura do mês em que foi feita.</div><button class="btn peq pri" onclick="abrirCartao('${c.id}')">Informar</button></div>`}
    <div class="kpis" style="grid-template-columns:repeat(3,1fr)">
      <div class="kpi"><div class="kpi-rot">A pagar</div><div class="kpi-val num">${moeda0(aPagar)}</div><div class="kpi-sub">faturas fechadas</div></div>
      <div class="kpi"><div class="kpi-rot">Fatura aberta</div><div class="kpi-val num">${moeda0(aberta ? aberta.tot : 0)}</div><div class="kpi-sub">${aberta ? nomeMes(aberta.k, true) + ' · ainda recebe compras' : '—'}</div></div>
      <div class="kpi"><div class="kpi-rot">Próximas</div><div class="kpi-val num">${moeda0(prox)}</div><div class="kpi-sub">parcelas já compradas</div></div>
    </div>
    <div class="secao">Faturas</div>
    <div class="lista">${lista}</div>`;
}
function alternarFatura(k) { if (S.cart.abertas.has(k)) S.cart.abertas.delete(k); else S.cart.abertas.add(k); telaCartoes(); }
async function moverFatura(id, d) {
  const t = S.txns.find(x => x.id === id); if (!t) return;
  const antes = t.fatura, nova = somarMeses(faturaDe(t), d);
  t.fatura = nova; promover(t);
  try { await salvarTxns(); } catch { if (antes) t.fatura = antes; else delete t.fatura; toast('Erro ao salvar.'); return; }
  S.cart.abertas.add(nova); telaCartoes(); toast(`Movido para a fatura de ${nomeMes(nova, true)}.`);
}
function abrirPagamento(k) {
  const c = cartaoDaFonte(S.ajustes.cartoes.find(x => x.id === S.cart.id).nome);
  const tot = totalItens(itensDaFatura(c, k));
  abrirFolha('Pagar fatura', `<div class="form"><div class="card"><div class="kpi-rot">${esc(c.nome)} · ${nomeMes(k)}</div><div class="hero num">${moeda(tot)}</div></div>
    <div class="campo"><label>Data do pagamento</label><input class="inp" type="date" id="pg-data" value="${isoDe(hojeStr())}"/></div></div>`,
    { acao: `<button class="link-btn" style="font-weight:600" onclick="confirmarPagamento('${k}')">Salvar</button>` });
}
async function confirmarPagamento(k) {
  const c = S.ajustes.cartoes.find(x => x.id === S.cart.id);
  const iso = $('#pg-data').value; if (!iso) return;
  const itens = itensDaFatura(c, k), tot = totalItens(itens);
  const antes = itens.map(t => [t, t.status, t.legacy]);
  itens.forEach(t => { t.status = 'efetivado'; promover(t); });
  S.ajustes.faturasPagas[c.id] = { ...(S.ajustes.faturasPagas[c.id] || {}), [k]: { em: deIso(iso), valor: tot } };
  try { await salvarTxns(); await salvarAjustes(); }
  catch { antes.forEach(([t, s, l]) => { t.status = s; t.legacy = l; }); delete S.ajustes.faturasPagas[c.id][k]; toast('Erro ao salvar.'); return; }
  fecharFolha(); telaCartoes(); toast('Fatura marcada como paga.');
}
async function desfazerPagamento(k) {
  const c = S.ajustes.cartoes.find(x => x.id === S.cart.id);
  if (!confirm(`Desfazer o pagamento da fatura de ${nomeMes(k)}?`)) return;
  const itens = itensDaFatura(c, k), pago = S.ajustes.faturasPagas[c.id][k];
  itens.forEach(t => { t.status = 'pendente'; promover(t); });
  delete S.ajustes.faturasPagas[c.id][k];
  try { await salvarTxns(); await salvarAjustes(); }
  catch { S.ajustes.faturasPagas[c.id][k] = pago; itens.forEach(t => { t.status = 'efetivado'; }); toast('Erro ao salvar.'); return; }
  telaCartoes();
}
function abrirCartao(id) {
  const c = id ? S.ajustes.cartoes.find(x => x.id === id) : { nome: '', fechamento: '', vencimento: '' };
  abrirFolha(id ? 'Ajustar cartão' : 'Novo cartão', `<div class="form">
    <div class="campo"><label>Nome (é o nome da fonte nos lançamentos)</label><input class="inp" id="ct-nome" value="${esc(c.nome)}" placeholder="Ex.: Neon Crédito"/></div>
    <div class="dupla"><div class="campo"><label>Dia do fechamento</label><input class="inp" type="number" min="1" max="31" id="ct-fech" value="${c.fechamento || ''}"/></div>
    <div class="campo"><label>Dia do vencimento</label><input class="inp" type="number" min="1" max="31" id="ct-venc" value="${c.vencimento || ''}"/></div></div>
    <p class="tiny">Compra a partir do dia do fechamento entra na fatura seguinte.</p></div>`,
    { acao: `<button class="link-btn" style="font-weight:600" onclick="salvarCartao('${id || ''}')">Salvar</button>` });
}
async function salvarCartao(id) {
  const nome = espacos($('#ct-nome').value); if (!nome) { toast('Dê um nome ao cartão.'); return; }
  const fech = parseInt($('#ct-fech').value, 10) || null, venc = parseInt($('#ct-venc').value, 10) || null;
  const antes = JSON.stringify(S.ajustes.cartoes), txAntes = [];
  if (id) {
    const c = S.ajustes.cartoes.find(x => x.id === id);
    if (c.nome !== nome) S.txns.filter(t => t.source === c.nome).forEach(t => { txAntes.push([t, t.source]); t.source = nome; promover(t); });
    Object.assign(c, { nome, fechamento: fech, vencimento: venc });
  } else {
    if (S.ajustes.cartoes.some(c => c.nome === nome)) { toast('Já existe um cartão com esse nome.'); return; }
    const nid = 'c' + Date.now(); S.ajustes.cartoes.push({ id: nid, nome, fechamento: fech, vencimento: venc }); S.cart.id = nid;
  }
  try { await salvarAjustes(); if (txAntes.length) await salvarTxns(); }
  catch { S.ajustes.cartoes = JSON.parse(antes); txAntes.forEach(([t, s]) => { t.source = s; }); toast('Erro ao salvar.'); return; }
  fecharFolha(); S.cart.abertas = new Set(); telaCartoes(); toast('Cartão salvo.');
}

// ---------- Lançamento à mão e edição ----------
function opcoesCat(tipo, sel) {
  return `<option value="">Escolher…</option>` + catsDo(tipo).map(c => `<option ${c === sel ? 'selected' : ''}>${esc(c)}</option>`).join('')
    + (sel && !catsDo(tipo).includes(sel) ? `<option selected>${esc(sel)}</option>` : '')
    + `<option value="__nova">+ Nova categoria…</option>`;
}
// Cria uma categoria nova (pergunta o nome) e devolve o nome, ou '' se cancelou
async function novaCategoria(tipo) {
  const n = titulo(espacos(prompt(`Nome da nova categoria de ${tipo === 'receita' ? 'receita' : 'gasto'}:`) || ''));
  if (!n) return '';
  const lista = [...catsDo(tipo)];
  const ja = lista.find(c => chaveTexto(c) === chaveTexto(n));
  if (ja) return ja;
  S.ajustes.categorias = { despesa: [...catsDo('despesa')], receita: [...catsDo('receita')] };
  S.ajustes.categorias[tipo] = [...lista.filter(c => c !== 'Outros'), n, ...(lista.includes('Outros') ? ['Outros'] : [])];
  try { await salvarAjustes(); } catch { toast('Erro ao salvar a categoria.'); return ''; }
  toast(`Categoria "${n}" criada.`);
  return n;
}
async function selectCategoria(el, tipo) {
  if (el.value !== '__nova') return el.value;
  const n = await novaCategoria(tipo);
  el.innerHTML = opcoesCat(tipo, n); el.value = n;
  return n;
}
function opcoesFonte(sel) { return `<option value="">—</option>` + fontes().map(f => `<option ${f === sel ? 'selected' : ''}>${esc(f)}</option>`).join(''); }
function trocarTipoForm(tipo) {
  document.querySelectorAll('#f-tipo button').forEach(b => b.classList.toggle('ativo', b.dataset.v === tipo));
  $('#f-tipo').dataset.v = tipo;
  const atual = $('#f-cat').value; $('#f-cat').innerHTML = opcoesCat(tipo, catsDo(tipo).includes(atual) ? atual : '');
  const p = $('#f-parc-campo'); if (p) p.classList.toggle('hide', tipo !== 'despesa');
}
function formLancamento(t, novo) {
  const descs = [...new Set(S.txns.map(x => x.description).filter(Boolean))].slice(-400);
  return `<div class="form">
    <div class="seg" id="f-tipo" data-v="${t.type}" style="width:100%">${[['despesa', 'Gasto'], ['receita', 'Receita']].map(([v, r]) => `<button style="flex:1" data-v="${v}" class="${t.type === v ? 'ativo' : ''}" onclick="trocarTipoForm('${v}')">${r}</button>`).join('')}</div>
    <div class="campo"><label>Valor</label><input class="inp num" id="f-valor" type="number" step="0.01" min="0" inputmode="decimal" value="${t.value || ''}" style="font-size:24px;font-weight:600"/></div>
    <div class="campo"><label>Descrição</label><input class="inp" id="f-desc" list="f-descs" value="${esc(t.description || '')}"/><datalist id="f-descs">${descs.map(d => `<option value="${esc(d)}">`).join('')}</datalist></div>
    <div class="dupla"><div class="campo"><label>Categoria</label><select class="inp" id="f-cat" onchange="selectCategoria(this,$('#f-tipo').dataset.v)">${opcoesCat(t.type, t.category)}</select></div>
      <div class="campo"><label>Data</label><input class="inp" type="date" id="f-data" value="${isoDe(t.date || hojeStr())}"/></div></div>
    <div class="dupla"><div class="campo"><label>De onde saiu</label><select class="inp" id="f-fonte">${opcoesFonte(t.source || '')}</select></div>
      ${novo ? ''
        : `<div class="campo"><label>Situação</label><select class="inp" id="f-status"><option value="efetivado" ${efetivado(t) ? 'selected' : ''}>Efetivado</option><option value="pendente" ${efetivado(t) ? '' : 'selected'}>Pendente</option></select></div>`}</div>
  </div>`;
}
function abrirNovoLancamento() {
  abrirFolha('Novo lançamento', formLancamento({ type: 'despesa', date: hojeStr() }, true) +
    `<p class="tiny" style="margin-top:12px">Só para o que não aparece em nenhum extrato, como dinheiro vivo. O resto vem do banco.</p>`,
    { acao: `<button class="link-btn" style="font-weight:600" onclick="salvarNovo()">Adicionar</button>` });
  setTimeout(() => $('#f-valor')?.focus(), 250);
}
function lerForm() {
  return { tipo: $('#f-tipo').dataset.v, valor: r2(Math.abs(parseFloat($('#f-valor').value) || 0)), desc: espacos($('#f-desc').value), cat: $('#f-cat').value, iso: $('#f-data').value, fonte: $('#f-fonte').value };
}
async function salvarNovo() {
  const f = lerForm(); const n = Math.max(1, Math.min(48, parseInt($('#f-parc')?.value, 10) || 1));
  if (!f.valor || !f.desc || !f.cat || !f.iso) { toast('Preencha valor, descrição, categoria e data.'); return; }
  const agora = Date.now(), cartao = cartaoDaFonte(f.fonte), data = deIso(f.iso), hoje = inicioDia(new Date());
  let novos;
  if (n > 1 && f.tipo === 'despesa') {
    const cent = Math.round(f.valor * 100), base = Math.floor(cent / n), resto = cent - base * n;
    const pid = `purchase_${agora}`, primeira = cartaoConfigurado(cartao) ? faturaPelaData(cartao, data) : null;
    const [y, m, d] = f.iso.split('-').map(Number);
    novos = Array.from({ length: n }, (_, i) => {
      const dt = addMonths(new Date(y, m - 1, d), i);
      const t = { id: `txn_${agora}_${i}`, date: fmtDate(dt), description: f.desc, category: f.cat, value: (base + (i < resto ? 1 : 0)) / 100, source: f.fonte, type: 'despesa', status: 'pendente', purchase_id: pid, installment: `${i + 1}/${n}`, legacy: false };
      if (primeira) { t.fatura = somarMeses(primeira, i); if (pagamentoFatura(cartao, t.fatura)) t.status = 'efetivado'; }
      else if (!cartao && dt <= hoje) t.status = 'efetivado';
      return t;
    });
    S.compras.push({ id: pid, date: data, description: f.desc, category: f.cat, total_value: f.valor, installments: n, source: f.fonte });
  } else {
    const st = cartao ? (pagamentoFatura(cartao, faturaPelaData(cartao, data)) ? 'efetivado' : 'pendente') : (parseDate(data) <= hoje ? 'efetivado' : 'pendente');
    novos = [{ id: `txn_${agora}`, date: data, description: f.desc, category: f.cat, value: f.valor, source: f.fonte, type: f.tipo, status: st, purchase_id: null, installment: null, legacy: false }];
  }
  const antes = S.txns.length; S.txns.push(...novos);
  try { await salvarTxns(); if (n > 1) await salvarCompras(); }
  catch { S.txns.splice(antes); if (n > 1) S.compras.pop(); toast('Erro ao salvar.'); return; }
  fecharFolha(); desenhar(); toast(n > 1 ? `${n} parcelas lançadas.` : 'Lançado.');
}
function abrirEdicao(id) {
  const t = S.txns.find(x => x.id === id); if (!t) return;
  abrirFolha('Lançamento', formLancamento(t, false) + `
    <div class="secao">Não é pessoal?</div>
    <div class="lista"><div class="linha toque" onclick="tirarDoControle('${esc(id)}','empresa')"><div class="ico">💼</div><div class="meio"><div class="t1">É da empresa</div><div class="t2">Sai do controle, e os próximos iguais também</div></div><span class="chev">›</span></div>
      <div class="linha toque" onclick="tirarDoControle('${esc(id)}','terceiro')"><div class="ico">🔁</div><div class="meio"><div class="t1">É de outra pessoa</div><div class="t2">Dinheiro que só passou pela conta</div></div><span class="chev">›</span></div></div>
    <div style="margin-top:16px"><button class="btn perigo" style="width:100%" onclick="excluirTxn('${esc(id)}')">Excluir lançamento</button></div>
    ${t.legacy ? '<p class="tiny">Lançamento do histórico antigo.</p>' : ''}`,
    { acao: `<button class="link-btn" style="font-weight:600" onclick="salvarEdicao('${esc(id)}')">Salvar</button>` });
}
async function salvarEdicao(id) {
  const t = S.txns.find(x => x.id === id); if (!t) return;
  const f = lerForm(); if (!f.valor || !f.iso) { toast('Valor e data são obrigatórios.'); return; }
  const antes = { ...t };
  Object.assign(t, { type: f.tipo, value: f.valor, description: f.desc, category: f.cat, date: deIso(f.iso), source: f.fonte, status: $('#f-status').value });
  promover(t);
  // Corrigir a categoria vira regra para os próximos extratos
  const regrasAntes = JSON.stringify(S.ajustes.regras);
  if (f.cat && f.cat !== antes.category && t.ext_id) { const k = chaveDesc(t.description); if (k) S.ajustes.regras[t.type + '|' + k] = { c: f.cat, manual: true }; }
  try { await salvarTxns(); if (JSON.stringify(S.ajustes.regras) !== regrasAntes) await salvarAjustes(); }
  catch { Object.keys(t).forEach(k => delete t[k]); Object.assign(t, antes); S.ajustes.regras = JSON.parse(regrasAntes); toast('Erro ao salvar.'); return; }
  fecharFolha(); desenhar(); toast('Salvo.');
}
async function removerTxns(lista) {
  const fora = new Set(lista), antes = S.txns, exclAntes = [...S.ajustes.legadoExcluido];
  S.txns = S.txns.filter(t => !fora.has(t));
  const leg = lista.filter(t => String(t.id).startsWith('legacy_')).map(t => t.id);
  if (leg.length) S.ajustes.legadoExcluido = [...new Set([...S.ajustes.legadoExcluido, ...leg])];
  try { await salvarTxns(); if (leg.length) await salvarAjustes(); return true; }
  catch { S.txns = antes; S.ajustes.legadoExcluido = exclAntes; toast('Erro ao salvar.'); return false; }
}
async function moverParaFora(lista, nat) {
  const sai = new Set(lista), antes = S.txns, foraAntes = S.fora, exclAntes = [...S.ajustes.legadoExcluido];
  S.txns = S.txns.filter(t => !sai.has(t));
  S.fora = [...S.fora, ...lista.map(t => ({ ...t, legacy: false, natureza: nat }))];
  const leg = lista.filter(t => String(t.id).startsWith('legacy_')).map(t => t.id);
  if (leg.length) S.ajustes.legadoExcluido = [...new Set([...S.ajustes.legadoExcluido, ...leg])];
  try { await salvarFora(); await salvarTxns(); await salvarAjustes(); return true; }
  catch { S.txns = antes; S.fora = foraAntes; S.ajustes.legadoExcluido = exclAntes; toast('Erro ao salvar. Nada mudou.'); return false; }
}
async function voltarParaPessoal(lista, cat) {
  const sai = new Set(lista), antes = S.txns, foraAntes = S.fora;
  S.fora = S.fora.filter(t => !sai.has(t));
  S.txns = [...S.txns, ...lista.map(t => { const n = { ...t, category: catsDo(t.type).includes(cat) ? cat : 'Outros' }; delete n.natureza; return n; })];
  try { await salvarTxns(); await salvarFora(); return true; }
  catch { S.txns = antes; S.fora = foraAntes; toast('Erro ao salvar. Nada mudou.'); return false; }
}
async function excluirTxn(id) {
  const t = S.txns.find(x => x.id === id); if (!t || !confirm(`Excluir "${t.description}"?`)) return;
  if (await removerTxns([t])) { fecharFolha(); desenhar(); toast('Excluído.'); }
}
async function tirarDoControle(id, nat) {
  const t = S.txns.find(x => x.id === id); if (!t) return;
  const k = chaveDesc(t.description);
  const iguais = S.txns.filter(x => x.type === t.type && chaveDesc(x.description) === k && !x.legacy);
  const msg = iguais.length > 1 ? `Tirar "${t.description}" e mais ${iguais.length - 1} iguais do controle pessoal? Os próximos extratos já vêm separados.` : `Tirar "${t.description}" do controle pessoal? Os próximos iguais já vêm separados.`;
  if (!confirm(msg)) return;
  if (k) S.ajustes.regras[t.type + '|' + k] = { fora: nat, manual: true };
  const lista = iguais.length > 1 ? iguais : [t];
  if (await moverParaFora(lista, nat)) { fecharFolha(); desenhar(); toast(`${lista.length} lançamento(s) fora do controle. Dá para trazer de volta em Revisar → Não é pessoal.`); }
}

// ---------- Categorias: criar, renomear, juntar ----------
// Reorganização proposta a partir do histórico (783 lançamentos antigos + extratos)
const PLANO = {
  juntar: [
    { tipo: 'despesa', de: ['Uber', 'Transporte'], para: 'Transporte' },
    { tipo: 'despesa', de: ['Remédio', 'Saúde'], para: 'Saúde' },
    { tipo: 'despesa', de: ['Bens Materiais', 'Bens Materias', 'Barbearia'], para: 'Compras e Cuidados' },
    { tipo: 'despesa', de: ['Estudos', 'Negócios'], para: 'Trabalho e Estudos' },
    { tipo: 'despesa', de: ['Moradia', 'Familia'], para: 'Casa e Família' },
    { tipo: 'despesa', de: ['Apple'], para: 'Assinaturas', nota: 'cobranças da Apple sem descrição' },
    { tipo: 'despesa', de: ['?', 'Confirmar'], para: 'Outros', nota: 'categorias provisórias' },
    { tipo: 'despesa', de: ['Localizando'], para: 'Ajuste', nota: 'acerto de saldo: fica fora das análises' },
    { tipo: 'receita', de: ['Pai Pagou'], para: 'Apoio JG' },
  ],
  corrigir: [
    { nome: 'Corridas de Uber lançadas em Lazer, Esportes ou Família', para: 'Transporte', teste: t => t.type === 'despesa' && /^(uber|99)( |$)/.test(chaveDesc(t.description)) && !['Transporte', 'Uber', 'Assinaturas'].includes(t.category) },
    { nome: 'Remédios lançados em Outros', para: 'Saúde', teste: t => t.type === 'despesa' && t.category === 'Outros' && /remedio|tosse|gripe|allegra|vonau|farmacia/.test(chaveTexto(t.description)) },
    { nome: 'Crédito de celular lançado em Outros', para: 'Assinaturas', teste: t => t.type === 'despesa' && t.category === 'Outros' && /credito.*(celular|rede movel)/.test(chaveTexto(t.description)) },
  ],
};
Object.assign(ICONE_CAT, { 'Casa e Família': '🏠' });
function usoCategorias(tipo) { const o = {}; S.txns.forEach(t => { if (t.type === tipo && t.category) o[t.category] = (o[t.category] || 0) + 1; }); return o; }
function abrirCategorias() {
  const usoD = usoCategorias('despesa'), usoR = usoCategorias('receita'), uso = { despesa: usoD, receita: usoR };
  const juntar = PLANO.juntar.map((p, i) => ({ ...p, i, presentes: p.de.filter(c => (uso[p.tipo][c] || 0) > 0 || catsDo(p.tipo).includes(c)) }))
    .filter(p => p.presentes.length && !(p.presentes.length === 1 && p.presentes[0] === p.para));
  const corrigir = PLANO.corrigir.map((c, i) => ({ ...c, i, n: S.txns.filter(c.teste).length })).filter(c => c.n);
  const linhaCat = (c, tipo, u) => `<div class="linha"><div class="ico">${icone(c)}</div><div class="meio"><div class="t1">${esc(c)}</div><div class="t2">${u[c] || 0} lançamento(s)</div></div>
    <button class="btn peq" data-c="${esc(c)}" onclick="renomearCategoria(this.dataset.c,'${tipo}')">Renomear</button>
    <select class="pill" data-c="${esc(c)}" onchange="if(this.value)juntarUma(this.dataset.c,this.value,'${tipo}')"><option value="">Juntar com…</option>${catsDo(tipo).filter(x => x !== c).map(x => `<option>${esc(x)}</option>`).join('')}</select></div>`;
  abrirFolha('Categorias', `
    ${juntar.length || corrigir.length ? `<div class="secao" style="margin-top:4px">Reorganização sugerida · desmarque o que não quiser</div>
    <div class="lista">${juntar.map(p => `<label class="linha toque"><input type="checkbox" id="pj-${p.i}" checked/>
      <div class="meio"><div class="t1">${p.presentes.map(esc).join(' + ')} → <b>${esc(p.para)}</b></div>
      <div class="t2">${p.presentes.map(c => `${esc(c)}: ${uso[p.tipo][c] || 0}`).join(' · ')}${p.nota ? ' · ' + esc(p.nota) : ''}${p.tipo === 'receita' ? ' · receita' : ''}</div></div></label>`).join('')}
    ${corrigir.map(c => `<label class="linha toque"><input type="checkbox" id="pc-${c.i}" checked/>
      <div class="meio"><div class="t1">${esc(c.nome)} → <b>${esc(c.para)}</b></div><div class="t2">${c.n} lançamento(s)</div></div></label>`).join('')}</div>
    <div style="margin-top:10px"><button class="btn pri" style="width:100%" onclick="aplicarReorganizacao()">Aplicar as marcadas</button></div>
    <p class="tiny">Esportes continua separado de Lazer: são 64 lançamentos no histórico. Lançamentos antigos, orçamento e regras da importação mudam junto.</p>` : ''}
    <div class="secao">Fora dos gastos pessoais (investimento)</div>
    <div class="lista">${catsDo('despesa').map(c => `<label class="linha toque"><input type="checkbox" ${catsFora().includes(c) ? 'checked' : ''} data-c="${esc(c)}" onchange="alternarCatFora(this.dataset.c,this.checked)"/>
      <div class="meio"><div class="t1">${icone(c)} ${esc(c)}</div></div>${catsFora().includes(c) ? '<span class="tiny">fora das contas</span>' : ''}</label>`).join('')}</div>
    <p class="tiny">Marcadas ficam registradas, mas não entram em Gastos, Sobra, Poupou, orçamento e gráficos. Aparecem à parte como investimento.</p>
    <div class="secao">Gastos · ${catsDo('despesa').length}</div><div class="lista">${catsDo('despesa').map(c => linhaCat(c, 'despesa', usoD)).join('')}</div>
    <div style="margin-top:8px"><button class="btn peq" onclick="novaCategoria('despesa').then(n=>{if(n)abrirCategorias()})">+ Nova categoria de gasto</button></div>
    <div class="secao">Receitas · ${catsDo('receita').length}</div><div class="lista">${catsDo('receita').map(c => linhaCat(c, 'receita', usoR)).join('')}</div>
    <div style="margin-top:8px"><button class="btn peq" onclick="novaCategoria('receita').then(n=>{if(n)abrirCategorias()})">+ Nova categoria de receita</button></div>`);
}
async function aplicarReorganizacao() {
  const pares = { despesa: [], receita: [] };
  PLANO.juntar.forEach((p, i) => { if ($('#pj-' + i)?.checked) p.de.forEach(c => pares[p.tipo].push([c, p.para])); });
  const cor = PLANO.corrigir.filter((c, i) => $('#pc-' + i)?.checked);
  if (!pares.despesa.length && !pares.receita.length && !cor.length) { toast('Marque ao menos uma.'); return; }
  if (pares.despesa.length && !(await juntarCategorias(pares.despesa, 'despesa'))) return;
  if (pares.receita.length && !(await juntarCategorias(pares.receita, 'receita'))) return;
  if (cor.length) {
    const antes = [];
    cor.forEach(c => S.txns.filter(c.teste).forEach(t => { antes.push([t, t.category, t.legacy]); t.category = categoriaAtual(c.para, 'despesa'); promover(t); }));
    if (antes.length) {
      try { await salvarTxns(); } catch { antes.forEach(([t, c, l]) => { t.category = c; t.legacy = l; }); toast('Erro ao salvar as correções.'); return; }
    }
  }
  fecharFolha(); desenhar(); abrirCategorias(); toast('Categorias reorganizadas.');
}
// Junta categorias: troca nos lançamentos (inclusive antigos), nas regras e no orçamento
async function juntarCategorias(pares, tipo) {
  const mapa = new Map(pares.filter(([de, para]) => de !== para));
  const nomes = [...new Set(pares.map(p => p[1]))];
  if (!mapa.size && nomes.every(n => catsDo(tipo).includes(n))) return true;
  const txAntes = [], ajAntes = JSON.stringify(S.ajustes), orcAntes = JSON.stringify(S.orc);
  S.txns.forEach(t => { if (t.type === tipo && mapa.has(t.category)) { txAntes.push([t, t.category, t.legacy]); t.category = mapa.get(t.category); promover(t); } });
  Object.entries(S.ajustes.regras).forEach(([k, r]) => { if (k.startsWith(tipo + '|') && mapa.has(r.c)) r.c = mapa.get(r.c); });
  if (tipo === 'despesa' && Array.isArray(S.ajustes.categoriasFora)) S.ajustes.categoriasFora = [...new Set(S.ajustes.categoriasFora.map(c => mapa.get(c) || c))];
  const ap = S.ajustes.apelidosCategoria = { ...(S.ajustes.apelidosCategoria || {}) };
  mapa.forEach((para, de) => { ap[tipo + '|' + de] = para; Object.keys(ap).forEach(k => { if (k.startsWith(tipo + '|') && ap[k] === de) ap[k] = para; }); });
  const lista = [];
  catsDo(tipo).forEach(c => { const n = mapa.get(c) || c; if (!lista.includes(n)) lista.push(n); });
  nomes.forEach(n => { if (!lista.includes(n)) lista.push(n); });
  S.ajustes.categorias = { despesa: [...catsDo('despesa')], receita: [...catsDo('receita')] };
  S.ajustes.categorias[tipo] = [...lista.filter(c => c !== 'Outros' && c !== 'Ajuste'), ...(lista.includes('Outros') ? ['Outros'] : [])];
  let orcMudou = false;
  if (tipo === 'despesa' && S.orc.limites) {
    const l = { ...S.orc.limites };
    mapa.forEach((para, de) => { if (de in l) { l[para] = (+l[para] || 0) + (+l[de] || 0); delete l[de]; orcMudou = true; } });
    S.orc.limites = l;
  }
  try { if (txAntes.length) await salvarTxns(); await salvarAjustes(); if (orcMudou) await salvarOrc(); }
  catch {
    txAntes.forEach(([t, c, l]) => { t.category = c; t.legacy = l; });
    S.ajustes = JSON.parse(ajAntes); S.orc = JSON.parse(orcAntes); toast('Erro ao salvar. Nada mudou.'); return false;
  }
  toast(`${txAntes.length} lançamento(s) atualizados.`);
  return true;
}
async function juntarUma(de, para, tipo) {
  if (!confirm(`Juntar "${de}" em "${para}"? Todos os lançamentos de ${de} passam para ${para}.`)) { abrirCategorias(); return; }
  if (await juntarCategorias([[de, para]], tipo)) { desenhar(); abrirCategorias(); }
}
async function renomearCategoria(de, tipo) {
  const n = titulo(espacos(prompt(`Novo nome para "${de}":`, de) || ''));
  if (!n || n === de) return;
  if (await juntarCategorias([[de, n]], tipo)) { desenhar(); abrirCategorias(); }
}

// ---------- Revisão agrupada do que já está lançado ----------
const RV = { filtro: 'sugestao', ordem: 'valor', busca: '', cat: '', aberto: '' };
function sugestaoExistente(g) {
  const atual = g.cat;
  const r = g.extrato ? S.ajustes.regras[g.regra] : null;
  if (r?.fora) return { fora: r.fora, motivo: 'você marcou como não pessoal' };
  const sug = g.extrato ? sugestaoPara(g.regra) : null;
  if (sug?.fora) return { fora: sug.fora, motivo: 'sugestão' };
  const cands = [];
  if (r?.c) cands.push([categoriaAtual(r.c, g.tipo), 'sua regra da importação']);
  if (sug?.c) cands.push([categoriaAtual(sug.c, g.tipo), 'sugestão']);
  const nd = chaveTexto(g.nome);
  if (g.extrato || ['', 'Outros', 'Lazer'].includes(atual)) for (const [re, c] of PALAVRAS_CATEGORIA) if (re.test(nd)) { cands.push([categoriaAtual(c, g.tipo), 'pelo nome']); break; }
  const ok = cands.find(([c]) => c && catsDo(g.tipo).includes(c));
  if (ok && (ok[0] !== atual || g.cats.length > 1)) return { c: ok[0], motivo: ok[1] };
  if (g.cats.length > 1) return { c: g.cats[0], motivo: 'a mais usada neste grupo' };
  if (!atual || !catsDo(g.tipo).includes(atual) && atual !== 'Ajuste') return { c: '', motivo: atual ? `"${atual}" não está mais na lista` : 'sem categoria' };
  return null;
}
function gruposExistentes() {
  const P = periodoAnalise(), mapa = new Map();
  S.txns.filter(t => { const d = inicioDia(parseDate(t.date)); return d >= P.ini && d <= P.fim && t.category !== 'Ajuste'; }).forEach(t => {
    // Do extrato: agrupa pelo nome. Digitado à mão: pelo nome e pela categoria (a descrição costuma ser o motivo, ex.: Uber "Encontro")
    const extrato = !!t.ext_id, regra = t.type + '|' + chaveDesc(t.description);
    const k = extrato ? 'x|' + regra : 'm|' + regra + '|' + (t.category || '');
    if (!mapa.has(k)) mapa.set(k, { chave: k, regra, extrato, tipo: t.type, itens: [] });
    mapa.get(k).itens.push(t);
  });
  S.fora.filter(t => { const d = inicioDia(parseDate(t.date)); return d >= P.ini && d <= P.fim; }).forEach(t => {
    const regra = t.type + '|' + chaveDesc(t.description), k = 'f|' + regra;
    if (!mapa.has(k)) mapa.set(k, { chave: k, regra, extrato: !!t.ext_id, fora: t.natureza || 'empresa', tipo: t.type, itens: [] });
    mapa.get(k).itens.push(t);
  });
  return [...mapa.values()].map(g => {
    const cont = {}; g.itens.forEach(t => { const c = t.category || ''; cont[c] = (cont[c] || 0) + 1; });
    g.cats = Object.entries(cont).sort((a, b) => b[1] - a[1]).map(([c]) => c);
    g.cat = g.cats[0];
    const nomes = {}; g.itens.forEach(t => { nomes[t.description] = (nomes[t.description] || 0) + 1; });
    g.nome = Object.entries(nomes).sort((a, b) => b[1] - a[1])[0][0] || '(sem descrição)';
    g.total = r2(g.itens.reduce((s, t) => s + t.value, 0));
    g.ultima = Math.max(...g.itens.map(t => parseDate(t.date).getTime()));
    const sp = g.extrato ? sugestaoPara(g.regra) : null;
    const chat = 'como você pediu no chat';
    g.sug = g.fora ? null : sugestaoExistente(g);
    if (S.ajustes.ignorar?.[g.chave]) { g.sug = null; } else if (sp?.p && !S.ajustes.regras[g.regra]?.manual) {
      if (sp.propria) g.sug = { propria: true, motivo: chat };
      else if (sp.c && g.fora) g.sug = { c: categoriaAtual(sp.c, g.tipo), d: sp.d, volta: true, motivo: chat };
      else if (sp.c && (categoriaAtual(sp.c, g.tipo) !== g.cat || (sp.d && sp.d !== g.nome))) g.sug = { c: categoriaAtual(sp.c, g.tipo), d: sp.d, motivo: chat };
      else if (sp.fora && (sp.fora !== g.fora || (sp.d && sp.d !== g.nome))) g.sug = { fora: sp.fora, d: sp.d, motivo: chat };
      else if (sp.fora || sp.c) g.sug = null;
    }
    return g;
  });
}
function telaRevisao() {
  const P = periodoAnalise(), todos = gruposExistentes();
  const FILTROS = {
    sugestao: ['Com sugestão', g => !!g.sug], semcat: ['Sem categoria', g => !g.fora && !g.cat], varias: ['Categorias misturadas', g => !g.fora && g.cats.length > 1],
    todos: ['Todos', () => true], gastos: ['Gastos', g => !g.fora && g.tipo === 'despesa'], receitas: ['Receitas', g => !g.fora && g.tipo === 'receita'],
    fora: ['Não é pessoal', g => !!g.fora],
  };
  const ORDENS = { valor: ['Maior valor', (a, b) => b.total - a.total], qtd: ['Mais lançamentos', (a, b) => b.itens.length - a.itens.length], recente: ['Mais recente', (a, b) => b.ultima - a.ultima],
    nome: ['Nome (A–Z)', (a, b) => a.nome.localeCompare(b.nome, 'pt-BR')], categoria: ['Categoria', (a, b) => (a.cat || '~').localeCompare(b.cat || '~', 'pt-BR') || b.total - a.total] };
  if (!FILTROS[RV.filtro]) RV.filtro = 'todos';
  const busca = chaveTexto(RV.busca);
  const vis = todos.filter(FILTROS[RV.filtro][1]).filter(g => !RV.cat || g.cats.includes(RV.cat))
    .filter(g => !busca || chaveTexto(g.nome).includes(busca) || g.itens.some(t => chaveTexto(t.description).includes(busca))).sort(ORDENS[RV.ordem][1]);
  S._rvVis = vis;
  const catsUsadas = [...new Set(todos.flatMap(g => g.cats).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'pt-BR'));
  const comSug = vis.filter(g => g.sug && (g.sug.c || g.sug.fora || g.sug.propria)).length;
  const linha = (g, i) => {
    const s = g.sug, aberto = RV.aberto === g.chave;
    if (g.fora) return `<div class="grupo fora">
      <div class="grupo-l1"><div class="ico">${{ empresa: '💼', terceiro: '🔁', devolucao: '↩︎' }[g.fora] || '•'}</div>
        <div class="meio"><div class="grupo-nome">${esc(g.nome)}</div><div class="tiny">${g.itens.length > 1 ? g.itens.length + '× · ' : ''}fora do controle: ${{ empresa: 'da empresa (abate da receita da Imediata)', terceiro: 'de outra pessoa', devolucao: 'devolvido à conta salário (abate da receita)' }[g.fora] || g.fora}</div></div>
        <div class="dir num grupo-val" style="font-weight:600">${g.tipo === 'receita' ? '+' : ''}${moeda(g.total)}</div></div>
      ${g.sug && !g.sug.volta ? `<div class="grupo-l2"><span class="small" style="color:var(--blue)">💡 ${g.sug.propria ? 'É sua outra conta: sai daqui' : g.sug.fora === 'empresa' ? 'É da empresa (abate da receita)' : 'É de outra pessoa'}${g.sug.d ? ` como "${esc(g.sug.d)}"` : ''}</span><span class="tiny">${esc(g.sug.motivo)}</span><button class="btn peq pri" onclick="rvAplicarSug(${i})">Aplicar</button><button class="btn peq" onclick="rvIgnorar(${i})">Ignorar</button></div>` : ''}
      ${g.sug?.volta ? `<div class="grupo-l2"><span class="small" style="color:var(--blue)">💡 É pessoal: <b>${esc(g.sug.c)}</b>${g.sug.d ? ` como "${esc(g.sug.d)}"` : ''}</span><span class="tiny">${esc(g.sug.motivo)}</span><button class="btn peq pri" onclick="rvAplicarSug(${i})">Aplicar</button><button class="btn peq" onclick="rvIgnorar(${i})">Ignorar</button></div>` : ''}
      <div class="grupo-l2">
        <select class="pill" onchange="rvVoltar(${i},this)" aria-label="Voltar para pessoal">${opcoesCat(g.tipo, '').replace('Escolher…', 'É pessoal → categoria…')}</select>
        <button class="exp" onclick="rvFora(${i},'${g.fora === 'empresa' ? 'terceiro' : 'empresa'}')">Mudar para ${g.fora === 'empresa' ? 'de terceiro' : 'empresa'}</button>
        <button class="exp" onclick="RV.aberto=RV.aberto===S._rvVis[${i}].chave?'':S._rvVis[${i}].chave;telaRevisao()">${aberto ? 'Fechar' : 'Ver ' + g.itens.length}</button></div>
      ${aberto ? `<div class="grupo-linhas">${g.itens.sort((a, b) => parseDate(b.date) - parseDate(a.date)).map(t => `<div class="linha"><div class="meio"><div class="t1">${t.date.slice(0, 5)} · ${esc(t.description)}</div><div class="motivo">${esc(t.source || '')}</div></div><div class="dir num">${moeda(t.value)}</div></div>`).join('')}</div>` : ''}
    </div>`;
    return `<div class="grupo">
      <div class="grupo-l1"><div class="ico">${g.cat ? icone(g.cat) : '🏷️'}</div>
        <div class="meio"><div class="grupo-nome">${esc(g.nome)}</div>
          <div class="tiny">${g.itens.length > 1 ? g.itens.length + '× · ' : ''}${g.cats.length > 1 ? `<span style="color:var(--orange)">em ${g.cats.length} categorias: ${g.cats.map(c => esc(c || 'sem')).join(', ')}</span>` : esc(g.cat || 'sem categoria')}</div></div>
        <div class="dir num grupo-val" style="font-weight:600">${g.tipo === 'receita' ? '+' : ''}${moeda(g.total)}</div></div>
      ${s && (s.c || s.fora || s.propria) ? `<div class="grupo-l2"><span class="small" style="color:var(--blue)">💡 ${s.propria ? 'É sua outra conta: não é gasto nem receita' : s.fora ? (s.fora === 'empresa' ? 'É da empresa' : 'É de outra pessoa') : `Sugestão: <b>${esc(s.c)}</b>${s.d ? ` como "${esc(s.d)}"` : ''}`}</span><span class="tiny">${esc(s.motivo)}</span>
        <button class="btn peq pri" onclick="rvAplicarSug(${i})">Aplicar</button><button class="btn peq" onclick="rvIgnorar(${i})">Ignorar</button></div>` : ''}
      <div class="grupo-l2">
        <select class="pill ${g.cat ? '' : 'vazio'}" onchange="rvCategoria(${i},this)" aria-label="Categoria">${opcoesCat(g.tipo, g.cats.length > 1 ? '' : g.cat).replace('Escolher…', g.cats.length > 1 ? 'Várias…' : 'Categoria…')}</select>
        <button class="exp" onclick="rvFora(${i},'empresa')">Empresa</button><button class="exp" onclick="rvFora(${i},'terceiro')">De terceiro</button>
        <button class="exp" onclick="RV.aberto=RV.aberto===S._rvVis[${i}].chave?'':S._rvVis[${i}].chave;telaRevisao()">${aberto ? 'Fechar' : 'Ver ' + g.itens.length}</button>
        <button class="exp" onclick="rvRenomear(${i})">Renomear</button></div>
      ${aberto ? `<div class="grupo-linhas">${g.itens.sort((a, b) => parseDate(b.date) - parseDate(a.date)).map(t => `<div class="linha toque" onclick="abrirEdicao('${esc(t.id)}')">
        <div class="meio"><div class="t1">${t.date.slice(0, 5)} · ${esc(t.description)}</div><div class="motivo">${esc(t.category || 'sem categoria')}${t.source ? ' · ' + esc(t.source) : ''}</div></div>
        <div class="dir num">${moeda(t.value)}</div></div>`).join('')}</div>` : ''}
    </div>`;
  };
  $('#app').innerHTML = `
    <div style="display:flex;align-items:center;gap:8px;margin-top:12px"><button class="link-btn" onclick="S.ana.revisao=false;telaAnalise()">‹ Análise</button></div>
    <h1 class="titulo-tela" style="margin-top:0">Revisar</h1>
    <p class="sub-tela">${P.rot} · ${fmtDate(P.ini).slice(0, 5)} a ${fmtDate(P.fim).slice(0, 5)} · lançamentos iguais ficam juntos. O que você muda aqui vale também para os próximos extratos.</p>
    <div class="card" style="padding:12px;margin-bottom:10px;display:grid;gap:10px">
      <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center">
        <div class="seg mini">${[['mes', 'Mês'], ['30', '30 dias'], ['ano', 'Ano']].map(([k, r]) => `<button class="${S.ana.modo === k ? 'ativo' : ''}" onclick="S.ana.modo='${k}';telaRevisao()">${r}</button>`).join('')}</div>
        ${S.ana.modo !== '30' ? `<button class="btn peq" onclick="navegarPeriodo(-1)">‹</button><button class="btn peq" onclick="navegarPeriodo(1)">›</button>` : ''}
        <div class="busca" style="flex:1;min-width:180px"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>
          <input class="inp" id="rv-busca" placeholder="Buscar" value="${esc(RV.busca)}"/></div>
        <select class="pill" onchange="RV.cat=this.value;telaRevisao()"><option value="">Todas as categorias</option>${catsUsadas.map(c => `<option ${c === RV.cat ? 'selected' : ''}>${esc(c)}</option>`).join('')}</select>
        <select class="pill" onchange="RV.ordem=this.value;telaRevisao()">${Object.entries(ORDENS).map(([k, [r]]) => `<option value="${k}" ${k === RV.ordem ? 'selected' : ''}>${r}</option>`).join('')}</select>
      </div>
      <div class="chips">${Object.entries(FILTROS).map(([k, [r, f]]) => `<button class="chip ${RV.filtro === k ? 'ativo' : ''}" onclick="RV.filtro='${k}';telaRevisao()">${r} <span style="opacity:.6">${todos.filter(f).length}</span></button>`).join('')}</div>
      ${vis.length && RV.filtro !== 'fora' ? `<div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center" class="small"><span class="muted">Nos ${vis.length} da lista:</span>
        ${comSug ? `<button class="btn peq pri" onclick="rvAplicarTodas()">💡 Aplicar ${comSug} sugestões</button>` : ''}
        <select class="pill" onchange="if(this.value)rvLoteCat(this.value)"><option value="">Mesma categoria…</option>${catsDo('despesa').map(c => `<option>${esc(c)}</option>`).join('')}</select></div>` : ''}
    </div>
    <div class="lista">${vis.map(linha).join('') || `<div class="linha muted">${RV.filtro === 'sugestao' ? 'Nenhuma sugestão pendente neste período 🎉' : 'Nada neste filtro.'}</div>`}</div>`;
  const ib = $('#rv-busca');
  ib.oninput = () => { clearTimeout(ib._t); ib._t = setTimeout(() => { RV.busca = ib.value; telaRevisao(); const n = $('#rv-busca'); n.focus(); n.setSelectionRange(n.value.length, n.value.length); }, 250); };
}
// Muda categoria (ou tira do controle) de grupos inteiros e grava a regra para os próximos extratos
// O grupo na tela mostra só o período; a mudança vale para todo o histórico com o mesmo nome
function todosDoGrupo(g) {
  const base = g.fora ? S.fora : S.txns, cat0 = g.itens[0]?.category || '';
  return base.filter(t => t.type === g.tipo && t.category !== 'Ajuste' && t.type + '|' + chaveDesc(t.description) === g.regra &&
    (g.fora || (g.extrato ? !!t.ext_id : !t.ext_id && (t.category || '') === cat0)));
}
function tudo(g) { if (!g._tudo) { g.itens = todosDoGrupo(g); g.total = r2(g.itens.reduce((s, t) => s + t.value, 0)); g._tudo = true; } return g; }
async function rvMudar(grupos, fn, regraDe) {
  grupos.forEach(tudo);
  const antes = [], ajAntes = JSON.stringify(S.ajustes);
  grupos.forEach(g => g.itens.forEach(t => { antes.push([t, { ...t }]); fn(t, g); promover(t); }));
  grupos.forEach(g => { const r = g.extrato && regraDe(g); if (r) S.ajustes.regras[g.regra] = { ...(S.ajustes.regras[g.regra] || {}), ...r, manual: true }; });
  try { await salvarTxns(); await salvarAjustes(); }
  catch { antes.forEach(([t, a]) => { Object.keys(t).forEach(k => delete t[k]); Object.assign(t, a); }); S.ajustes = JSON.parse(ajAntes); toast('Erro ao salvar. Nada mudou.'); return false; }
  return true;
}
async function rvCategoria(i, el) {
  const g = S._rvVis[i], c = await selectCategoria(el, g.tipo); if (!c) return;
  if (await rvMudar([g], t => { t.category = c; }, () => ({ c, fora: undefined }))) { toast(`${g.itens.length} lançamento(s) em ${c}, em todo o histórico. Os próximos extratos já vêm assim.`); telaRevisao(); }
}
async function rvLoteCat(c) {
  const gs = S._rvVis.filter(g => g.tipo === 'despesa' || catsDo(g.tipo).includes(c)).map(tudo);
  if (!confirm(`Colocar ${gs.reduce((s, g) => s + g.itens.length, 0)} lançamento(s) de ${gs.length} grupo(s) em "${c}"?`)) { telaRevisao(); return; }
  if (await rvMudar(gs, t => { t.category = catsDo(t.type).includes(c) ? c : 'Outros'; }, g => ({ c: catsDo(g.tipo).includes(c) ? c : 'Outros' }))) telaRevisao();
}
async function rvFora(i, nat) {
  const g = tudo(S._rvVis[i]);
  if (!g.fora && !confirm(`Tirar "${g.nome}" (${g.itens.length} lançamento(s), ${moeda(g.total)}) do controle pessoal? Os próximos extratos já vêm separados. Dá para trazer de volta no filtro "Não é pessoal".`)) return;
  if (g.extrato) S.ajustes.regras[g.regra] = { fora: nat, manual: true };
  if (g.fora) { const ant = g.itens.map(t => [t, t.natureza]); g.itens.forEach(t => { t.natureza = nat; });
    try { await salvarFora(); await salvarAjustes(); } catch { ant.forEach(([t, n]) => { t.natureza = n; }); toast('Erro ao salvar.'); return; }
    telaRevisao(); return; }
  if (await moverParaFora(g.itens, nat)) { toast('Fora do controle pessoal.'); telaRevisao(); }
}
async function rvVoltar(i, el) {
  const g = tudo(S._rvVis[i]), c = await selectCategoria(el, g.tipo); if (!c) return;
  if (g.extrato) S.ajustes.regras[g.regra] = { c, manual: true };
  if (await voltarParaPessoal(g.itens, c)) { await salvarAjustes().catch(() => {}); toast(`${g.itens.length} lançamento(s) de volta, em ${c}.`); telaRevisao(); }
}
// Recusa a sugestão: mantém como está, ela não volta, e (se veio do extrato) a escolha atual vira regra sua
async function rvIgnorar(i) {
  const g = S._rvVis[i], ajAntes = JSON.stringify(S.ajustes);
  S.ajustes.ignorar = { ...(S.ajustes.ignorar || {}), [g.chave]: true };
  if (g.extrato) S.ajustes.regras[g.regra] = g.fora ? { fora: g.fora, manual: true } : { ...(S.ajustes.regras[g.regra] || {}), c: g.cat, fora: undefined, propria: undefined, manual: true };
  try { await salvarAjustes(); } catch { S.ajustes = JSON.parse(ajAntes); toast('Erro ao salvar.'); return; }
  toast('Sugestão ignorada. Fica como está.'); telaRevisao();
}
async function rvRenomear(i) {
  const g = S._rvVis[i], n = titulo(espacos(prompt('Novo nome para estes lançamentos:', g.nome) || ''));
  if (!n || n === g.nome) return;
  if (await rvMudar([g], t => { t.description = n; }, gg => S.ajustes.regras[gg.regra]?.c ? { d: n } : null)) telaRevisao();
}
// Aplica a sugestão de um grupo: categoria (e nome), volta para pessoal, sai como empresa/terceiro, ou "sua outra conta" (sai de tudo)
async function aplicarSugGrupo(g) {
  const s = g.sug; if (!s) return true;
  tudo(g);
  if (s.propria) {
    if (g.extrato) S.ajustes.regras[g.regra] = { propria: true, manual: true };
    if (g.fora) { const sai = new Set(g.itens), antes = S.fora; S.fora = S.fora.filter(t => !sai.has(t)); try { await salvarFora(); } catch { S.fora = antes; toast('Erro ao salvar.'); return false; } }
    else if (!(await removerTxns(g.itens))) return false;
    await salvarAjustes().catch(() => {}); return true;
  }
  if (s.volta) {
    if (g.extrato) S.ajustes.regras[g.regra] = { c: s.c, ...(s.d ? { d: s.d } : {}), manual: true };
    if (s.d) g.itens.forEach(t => { t.description = s.d; });
    if (!(await voltarParaPessoal(g.itens, s.c))) return false;
    await salvarAjustes().catch(() => {}); return true;
  }
  if (s.fora) {
    if (g.extrato) S.ajustes.regras[g.regra] = { fora: s.fora, manual: true };
    if (g.fora) { const ant = g.itens.map(t => [t, t.natureza, t.description]); g.itens.forEach(t => { t.natureza = s.fora; if (s.d) t.description = s.d; }); try { await salvarFora(); await salvarAjustes(); } catch { ant.forEach(([t, n, d]) => { t.natureza = n; t.description = d; }); toast('Erro ao salvar.'); return false; } return true; }
    return moverParaFora(g.itens, s.fora).then(ok => ok && salvarAjustes().then(() => true, () => true));
  }
  if (!s.c) return true;
  return rvMudar([g], t => { t.category = s.c; if (s.d) t.description = s.d; }, () => ({ c: s.c, ...(s.d ? { d: s.d } : {}) }));
}
async function rvAplicarSug(i) {
  const g = S._rvVis[i]; if (!g.sug) return;
  if (!g.sug.c && !g.sug.fora && !g.sug.propria) { toast('Escolha a categoria na lista.'); return; }
  if (await aplicarSugGrupo(g)) telaRevisao();
}
async function rvAplicarTodas() {
  const gs = S._rvVis.filter(g => g.sug && (g.sug.c || g.sug.fora || g.sug.propria));
  const n = gs.reduce((s, g) => s + g.itens.length, 0), saem = gs.filter(g => g.sug.fora && !g.fora || g.sug.propria).length;
  if (!confirm(`Aplicar ${gs.length} sugestão(ões), ${n} lançamento(s)?${saem ? ` ${saem} grupo(s) saem do controle pessoal.` : ''}`)) return;
  for (const g of gs) if (!(await aplicarSugGrupo(g))) return;
  toast('Sugestões aplicadas.'); telaRevisao();
}

async function alternarCatFora(c, fora) {
  const antes = S.ajustes.categoriasFora;
  const l = new Set(catsFora()); if (fora) l.add(c); else l.delete(c);
  S.ajustes.categoriasFora = [...l];
  try { await salvarAjustes(); } catch { S.ajustes.categoriasFora = antes; toast('Erro ao salvar.'); return; }
  desenhar(); abrirCategorias(); toast(fora ? `${c} fora dos gastos pessoais.` : `${c} volta a contar como gasto pessoal.`);
}
