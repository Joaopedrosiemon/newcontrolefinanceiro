// =====================================================================
// Importar: lê o extrato (OFX ou CSV), reconhece a conta, separa o que é
// automático e agrupa o resto por estabelecimento ou pessoa, para decidir
// uma vez por grupo. O que você decide vira regra para os próximos extratos.
// =====================================================================

// ---------- Leitura dos arquivos ----------
const PISTAS_COLUNA = {
  data: ['data', 'date', 'data lancamento', 'data da compra', 'data de lancamento', 'data movimento', 'data transacao', 'dt'],
  descricao: ['descricao', 'description', 'title', 'titulo', 'historico', 'estabelecimento', 'lancamento', 'detalhes', 'memo', 'descricao lancamento', 'nome'],
  valor: ['valor', 'amount', 'value', 'valor r', 'valor rs', 'quantia', 'valor brl', 'valor em r'],
  entrada: ['entrada', 'credito', 'entradas', 'creditos', 'valor credito'],
  saida: ['saida', 'debito', 'saidas', 'debitos', 'valor debito'],
  categoria: ['categoria', 'category'],
  tipo: ['tipo'], fonte: ['fonte'], status: ['status'], parcela: ['parcela'],
  identificador: ['identificador', 'id', 'fitid', 'id transacao'],
  apelido: ['nome no cartao', 'apelido', 'apelido do cartao'],
  final: ['final do cartao'],
};
const normCab = s => chaveTexto(s).replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
function acharColuna(cab, chave) {
  const p = PISTAS_COLUNA[chave];
  let i = cab.findIndex(h => p.includes(h));
  if (i < 0 && ['data', 'descricao', 'valor'].includes(chave)) i = cab.findIndex(h => p.some(x => x.length > 3 && h.startsWith(x)));
  return i;
}
function lerCSV(texto) {
  texto = texto.replace(/^﻿/, '');
  const primeira = texto.split(/\r?\n/).find(l => l.trim()) || '';
  const conta_ = c => primeira.split(c).length - 1;
  const sep = [';', ',', '\t'].sort((a, b) => conta_(b) - conta_(a))[0];
  const linhas = []; let campo = '', linha = [], aspas = false;
  const fechar = () => { linha.push(campo); campo = ''; if (linha.some(c => c.trim())) linhas.push(linha.map(c => c.trim())); linha = []; };
  for (let i = 0; i < texto.length; i++) {
    const ch = texto[i];
    if (aspas) { if (ch === '"') { if (texto[i + 1] === '"') { campo += '"'; i++; } else aspas = false; } else campo += ch; }
    else if (ch === '"') aspas = true;
    else if (ch === sep) { linha.push(campo); campo = ''; }
    else if (ch === '\n' || ch === '\r') { if (ch === '\r' && texto[i + 1] === '\n') i++; fechar(); }
    else campo += ch;
  }
  fechar(); return linhas;
}
function lerData(s) {
  s = String(s || '').trim(); let m;
  if ((m = s.match(/^(\d{4})-(\d{2})-(\d{2})/))) return `${m[3]}/${m[2]}/${m[1]}`;
  if ((m = s.match(/^(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{2,4})/))) { let y = m[3]; if (y.length === 2) y = '20' + y; return `${pad2(m[1])}/${pad2(m[2])}/${y}`; }
  if ((m = s.match(/^(\d{4})(\d{2})(\d{2})/))) return `${m[3]}/${m[2]}/${m[1]}`;
  return null;
}
function lerValor(s) {
  s = String(s ?? '').trim(); if (!s) return NaN;
  const neg = s.includes('-') || /^\(.*\)$/.test(s) || /\bD$/i.test(s);
  s = s.replace(/[^\d.,]/g, '');
  if (s.includes(',') && s.includes('.')) s = s.lastIndexOf(',') > s.lastIndexOf('.') ? s.replace(/\./g, '').replace(',', '.') : s.replace(/,/g, '');
  else if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.');
  else if ((s.match(/\./g) || []).length > 1 || /^\d{1,3}\.\d{3}$/.test(s)) s = s.replace(/\./g, '');
  const v = parseFloat(s); return isNaN(v) ? NaN : (neg ? -v : v);
}
function lerOFX(texto) {
  const dec = s => s.replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"');
  const tag = (b, n) => { const m = b.match(new RegExp('<' + n + '>([^<\\r\\n]*)', 'i')); return m ? dec(m[1].trim()) : ''; };
  const cartao = /<CREDITCARDMSGSRSV1>|<CCACCTFROM>/i.test(texto) || /<ACCTTYPE>CREDITLINE/i.test(texto);
  const ledger = texto.match(/<LEDGERBAL>[\s\S]*?<\/LEDGERBAL>/i)?.[0] || '';
  const brutos = texto.split(/<STMTTRN>/i).slice(1).map(b => {
    let v = lerValor(tag(b, 'TRNAMT'));
    if (cartao) v = -v; // no cartão, compra vem negativa no OFX: aqui compra é positiva
    return { data: lerData(tag(b, 'DTPOSTED')), descricao: tag(b, 'MEMO') || tag(b, 'NAME'), valor: v, idExterno: tag(b, 'FITID') };
  }).filter(b => b.data && !isNaN(b.valor));
  const meta = { org: tag(texto, 'ORG'), conta: tag(texto, 'ACCTID'), cartao, ate: lerData(tag(texto, 'DTEND')), de: lerData(tag(texto, 'DTSTART')) };
  if (ledger && !cartao) { const v = lerValor(tag(ledger, 'BALAMT')); if (!isNaN(v)) meta.saldo = { valor: v, data: lerData(tag(ledger, 'DTASOF')) || meta.ate }; }
  meta.chave = `ofx|${chaveTexto(meta.org)}|${meta.conta}`;
  return { brutos, meta };
}
function lerCSVExtrato(texto) {
  const tab = lerCSV(texto); let ini = 0;
  for (let i = 0; i < Math.min(tab.length, 15); i++) {
    const cab = tab[i].map(normCab);
    if (acharColuna(cab, 'data') >= 0 && (acharColuna(cab, 'valor') >= 0 || acharColuna(cab, 'saida') >= 0)) { ini = i; break; }
  }
  const cab = (tab[ini] || []).map(normCab), col = {};
  Object.keys(PISTAS_COLUNA).forEach(k => { col[k] = acharColuna(cab, k); });
  const proprio = col.tipo >= 0 && col.categoria >= 0 && col.fonte >= 0; // arquivo exportado por este site
  const cartao = col.final >= 0 || col.apelido >= 0;
  const brutos = [];
  for (let i = ini + 1; i < tab.length; i++) {
    const r = tab[i], data = lerData(r[col.data]);
    let valor = col.valor >= 0 ? lerValor(r[col.valor]) : NaN;
    if (isNaN(valor) && (col.entrada >= 0 || col.saida >= 0)) {
      const e = col.entrada >= 0 ? lerValor(r[col.entrada]) : NaN, s = col.saida >= 0 ? lerValor(r[col.saida]) : NaN;
      if (!isNaN(e) && e !== 0) valor = Math.abs(e); else if (!isNaN(s) && s !== 0) valor = -Math.abs(s);
    }
    const descricao = r[col.descricao] || '';
    if (!data || isNaN(valor) || valor === 0 || !descricao) continue;
    const b = { data, descricao, valor, idExterno: col.identificador >= 0 ? r[col.identificador] || '' : '' };
    if (col.apelido >= 0 && r[col.apelido]) b.apelido = r[col.apelido];
    if (proprio) {
      b.tipo = chaveTexto(r[col.tipo]) === 'receita' ? 'receita' : 'despesa';
      b.valor = Math.abs(valor) * (b.tipo === 'receita' ? 1 : -1);
      b.categoria = r[col.categoria] || ''; b.fonte = r[col.fonte] || ''; b.status = r[col.status] || ''; b.parcela = r[col.parcela] || '';
    }
    brutos.push(b);
  }
  const datas = brutos.map(b => parseDate(b.data)).sort((a, b) => a - b);
  return { brutos, meta: { cartao, proprio, chave: 'csv|' + cab.join('|'), de: datas[0] ? fmtDate(datas[0]) : '', ate: datas.length ? fmtDate(datas[datas.length - 1]) : '' } };
}
function adivinharFonte(meta) {
  const salva = S.ajustes.arquivos?.[meta.chave];
  if (salva) return { fonte: salva, certeza: true };
  const org = chaveTexto(meta.org);
  if (/nu pagamentos|nubank/.test(org)) return { fonte: meta.cartao ? 'Nubank Crédito' : 'Nubank Débito', certeza: false };
  if (/neon/.test(org)) return { fonte: meta.cartao ? 'Neon Crédito' : 'Neon Débito', certeza: false };
  return { fonte: '', certeza: false };
}

// ---------- Classificação ----------
const RE_PAGAMENTO_FATURA = /pagamento (recebido|de fatura|da fatura|fatura|cartao|do cartao)|pgto fatura|pag fatura|fatura (do |de )?cartao|pagamento cartao/;
const RE_PARCELA = /\s*[-–]?\s*(?:parcela\s*)?(\d{1,2})\s*(?:\/|de)\s*(\d{1,2})\s*$/i;
function chaveDesc(s) { return chaveTexto(s).replace(RE_PARCELA, '').replace(/\d+/g, ' ').replace(/[^a-z ]/g, ' ').replace(/\s+/g, ' ').trim(); }
const PALAVRAS_CATEGORIA = [
  [/hostinger|hostgator|vercel|godaddy|registro ?br|\bnic\W*br\b|digitalocean|amazon web|\baws\b|contabo|hetzner|locaweb|google ads|google brasil|facebk|meta ads/, 'Negócios'],
  [/barbearia|barber|barb\b|peaky blinders/, 'Barbearia'],
  [/uber|\b99\b|99 ?(app|pop|taxi|ride)|\bcabify\b/, 'Uber'],
  [/ifood|\bifd\b|rappi|restaurante|lanchonete|padaria|pizza|burger|hamburg|mc ?donald|subway|\bcafe\b|acai|sorvete|supermercado|mercadinho|pronto mercado|atacad|assai|carrefour|pao de acucar|churrasc|\bbar\b|lanche|cacau show|bacio di latte|parrileiro|madero|croissant|bacio ?di ?latte|confeitaria|brownie|choko|do coco|frios|brasa|bom vizinho|bellucci|industria de alimentos|vignoli/, 'Alimentação'],
  [/farmacia|drogaria|drogasil|pague menos|extra ?farma|imifarma|\braia\b/, 'Remédio'],
  [/netflix|spotify|youtube|google\W*one|apple ?com|icloud|openai|chatgpt|anthropic|claude|cursor|prime video|disney|\bhbo\b|hbo ?max|deezer|canva|notion|bolt|globo|tinder|vivo (easy|lite)|produtosuol/, 'Assinaturas'],
  [/posto|combustivel|\bshell\b|ipiranga|petrobras|estacionamento|pedagio|zona azul/, 'Transporte'],
  [/cinema|cinemark|ingresso|ticketmaster|sympla|teatro/, 'Lazer'],
  [/academia|smart ?fit|decathlon|centauro|volei|arena|beach|tennis|tenis/, 'Esportes'],
  [/clinica|laboratorio|hospital|consulta|exame|unimed|hapvida/, 'Saúde'],
  [/aluguel|condominio|\benel\b|cagece|\binternet (fibra|residencial)|claro ?net|brisanet/, 'Moradia'],
  [/faculdade|udemy|alura|rocketseat|livraria|kiwify|hotmart|editora/, 'Estudos'],
  [/mercado ?livre|mercado\W*mercadol|magalu|amazon|shopee|temu|shein|aliexpress|zara|renner|riachuelo|sephora|c ?& ?a\b|cea |americanas|sestini/, 'Bens Materiais'],
];
function limparDescricaoBanco(s) {
  let t = espacos(s), estorno = false, m;
  if ((m = t.match(/^Estorno\s*-\s*(?:Ajuste de\s*)?(.*)$/i))) { estorno = true; t = m[1]; }
  if (/^Reembolso recebido/i.test(t)) estorno = true;
  if ((m = t.match(/^(?:Transfer[eê]ncia|Reembolso) (enviada|recebida|recebido)(?: pelo Pix)?\s*-\s*(.+?)(?:\s+-\s+.*)?$/i))) {
    const pessoa = m[2].replace(/\s+\d{11,14}$/, '').trim();
    return { limpa: 'Pix · ' + pessoa, pessoa, estorno };
  }
  if ((m = t.match(/^(?:Compra no d[ée]bito|Compra no cr[ée]dito|Compra|D[ée]bito em conta|Pagamento de boleto efetuado|Pagamento efetuado)\s*-\s*(.+)$/i))) return { limpa: m[1].trim(), pessoa: '', estorno };
  return { limpa: t, pessoa: '', estorno };
}
// Compara nomes por palavras, ignorando "de/da/do/dos/das/e" e acentos: "João Pedro Leite de Siemon" casa com "JOAO PEDRO LEITE SIEMON DE LIMA"
const palavrasNome = s => chaveTexto(s).replace(/[^a-z ]/g, ' ').split(' ').filter(w => w.length > 1 && !['de', 'da', 'do', 'dos', 'das', 'e'].includes(w));
function ehMeuNome(p) {
  const k = new Set(palavrasNome(p)); if (!k.size) return false;
  return (S.ajustes.meusNomes || []).some(n => { const x = palavrasNome(n); return x.length >= 3 && x.every(w => k.has(w)); });
}
function indiceCategorias() {
  const exato = {}, primeira = {};
  const somarV = (o, k, c) => { (o[k] = o[k] || {})[c] = (o[k][c] || 0) + 1; };
  S.txns.forEach(t => {
    if (!t.category || t.category === 'Ajuste') return;
    const k = chaveDesc(t.description); if (!k) return;
    somarV(exato, t.type + '|' + k, t.category);
    const p = k.split(' ').find(w => w.length > 2); if (p) somarV(primeira, t.type + '|' + p, t.category);
  });
  return { exato, primeira };
}
function maisVotada(cont, min, parc) {
  if (!cont) return null;
  const tot = Object.values(cont).reduce((a, b) => a + b, 0);
  const [c, n] = Object.entries(cont).sort((a, b) => b[1] - a[1])[0];
  return n >= min && n / tot >= parc ? c : null;
}
function sugerirCategoria(desc, tipo, ind) {
  const s = sugerirCategoriaBruta(desc, tipo, ind);
  if (s.categoria) s.categoria = categoriaAtual(s.categoria, tipo);
  if (s.categoria && !catsDo(tipo).includes(s.categoria)) return { categoria: '', descricao: '', motivo: '' };
  return s;
}
function sugerirCategoriaBruta(desc, tipo, ind) {
  const cats = catsDo(tipo).flatMap(c => [c, ...Object.entries(S.ajustes.apelidosCategoria || {}).filter(([k, v]) => v === c && k.startsWith(tipo + '|')).map(([k]) => k.split('|')[1])]);
  const k = chaveDesc(desc), regra = S.ajustes.regras[tipo + '|' + k];
  if (regra && cats.includes(regra.c)) return { categoria: regra.c, descricao: regra.d || '', motivo: 'você já classificou assim' };
  const ex = maisVotada(ind.exato[tipo + '|' + k], 1, .5);
  if (ex && cats.includes(ex)) return { categoria: ex, descricao: '', motivo: 'igual a lançamentos anteriores' };
  const p = k.split(' ').find(w => w.length > 2), pr = p && maisVotada(ind.primeira[tipo + '|' + p], 2, .7);
  if (pr && cats.includes(pr)) return { categoria: pr, descricao: '', motivo: 'parecido com anteriores' };
  const nd = chaveTexto(desc);
  for (const [re, c] of PALAVRAS_CATEGORIA) if (re.test(nd) && cats.includes(c)) return { categoria: c, descricao: '', motivo: 'pelo nome no extrato' };
  return { categoria: '', descricao: '', motivo: '' };
}
const NOTA_NATUREZA = { empresa: 'da empresa: abate da receita da Imediata', terceiro: 'de outra pessoa', devolucao: 'voltou para a conta salário: abate da receita' };
function aplicarNatureza(l, nat) {
  l.natureza = nat || '';
  if (nat) { l.situacao = 'fora'; l.incluir = false; }
  else if (l.situacao === 'fora') { l.situacao = 'novo'; l.incluir = true; }
}
function acharExistente(l) {
  return [...S.txns, ...S.fora].find(t => (l.idExterno && t.ext_id === l.idExterno) ||
    (t.type === l.tipo && Math.abs(t.value - l.valor) < .005 && ((t.date === l.data && (chaveTexto(t.description) === chaveTexto(l.descricao) || (t.source && t.source === l.fonte))) ||
      (l.installment && t.installment === l.installment && t.source === l.fonte)))) || null;
}
function acharParecido(l) { return S.txns.find(t => t.type === l.tipo && t.date === l.data && Math.abs(t.value - l.valor) < .005) || null; }
const cnpjDe = s => (String(s).match(/\d{2}\.\d{3}\.\d{3}\/\d{4}-\d{2}/) || [])[0] || '';
function casarEstornos(linhas) {
  const usadas = new Set(), ch = l => chaveDesc(l.descricaoBase);
  const mesmo = (c, e) => ch(c) === ch(e) || (cnpjDe(e.original) && cnpjDe(e.original) === cnpjDe(c.original));
  linhas.filter(l => l.situacao === 'novo' && l.tipo === 'receita' && (l.estorno || cartaoDaFonte(l.fonte))).forEach(e => {
    const de = parseDate(e.data), igual = c => Math.abs(c.valor - e.valor) < .005;
    const c = linhas.filter(c => c !== e && !usadas.has(c) && c.tipo === 'despesa' && (c.situacao === 'novo' || c.situacao === 'fora') && mesmo(c, e)
      && c.valor >= e.valor - .005 && parseDate(c.data) <= de && de - parseDate(c.data) <= 31 * 864e5)
      .sort((a, b) => (igual(a) ? 0 : 1) - (igual(b) ? 0 : 1) || parseDate(b.data) - parseDate(a.data))[0];
    if (!c) { e.nota = e.estorno ? 'estorno sem a compra neste arquivo' : 'estorno ou crédito'; if (!e.categoria) { e.categoria = 'Outros'; e.motivo = 'estorno'; } return; }
    usadas.add(c);
    if (c.situacao === 'fora') {
      e.situacao = 'estornada'; e.incluir = false; e.nota = 'estorno de compra que não é pessoal';
      if (igual(c)) { c.situacao = 'estornada'; c.natureza = ''; c.nota = `devolvida em ${e.data.slice(0, 5)}`; } else { c.valor = r2(c.valor - e.valor); c.nota = `já com o estorno de ${moeda(e.valor)}`; }
      return;
    }
    e.situacao = 'estornada'; e.incluir = false;
    if (igual(c)) { c.situacao = 'estornada'; c.incluir = false; c.nota = `devolvida em ${e.data.slice(0, 5)}`; e.nota = `devolve a compra de ${c.data.slice(0, 5)}`; }
    else { c.valorCheio = c.valor; c.valor = r2(c.valor - e.valor); c.nota = `já com o estorno de ${moeda(e.valor)}`; e.nota = `abatido da compra de ${c.data.slice(0, 5)}`; }
  });
}

function classificar() {
  const imp = S.imp, ind = indiceCategorias(), proprio = !!imp.meta.proprio;
  const cartaoGeral = cartaoDaFonte(imp.fonte);
  imp.linhas = imp.brutos.map((b, k) => {
    const fonte = proprio ? (b.fonte || '') : imp.fonte, cartao = proprio ? cartaoDaFonte(fonte) : cartaoGeral;
    const limpo = proprio ? { limpa: b.descricao, pessoa: '', estorno: false } : limparDescricaoBanco(b.descricao);
    let desc = limpo.limpa, installment = b.parcela || null;
    const mp = desc.match(RE_PARCELA);
    if (!installment && mp && +mp[1] >= 1 && +mp[1] <= +mp[2] && +mp[2] <= 48 && +mp[2] > 1) { installment = `${+mp[1]}/${+mp[2]}`; desc = desc.replace(RE_PARCELA, '').trim() || desc; }
    const tipo = b.tipo || (cartao ? (b.valor >= 0 ? 'despesa' : 'receita') : (b.valor < 0 ? 'despesa' : 'receita'));
    const l = { k, incluir: true, natureza: '', apelido: b.apelido || '', data: b.data, original: b.descricao, descricaoBase: desc, descricao: proprio ? desc : titulo(desc),
      valor: r2(Math.abs(b.valor)), tipo, fonte, installment, idExterno: b.idExterno || '', estorno: limpo.estorno, categoria: '', motivo: '', situacao: 'novo', nota: '', fatura: '', status: b.status || null };
    if (cartao && installment && !proprio) { const n = +installment.split('/')[0]; if (n > 1) { l.data = fmtDate(addMonths(parseDate(b.data), n - 1)); l.nota = `compra em ${b.data.slice(0, 5)}`; } }
    if (cartao) { if (imp.fatura) l.fatura = imp.fatura; else if (installment && cartaoConfigurado(cartao)) l.fatura = somarMeses(faturaPelaData(cartao, b.data), +installment.split('/')[0] - 1); }
    if (b.categoria) { l.categoria = categoriaAtual(b.categoria, tipo); l.motivo = 'do arquivo'; }
    else { const s = sugerirCategoria(desc, tipo, ind); l.categoria = s.categoria; l.motivo = s.motivo; if (s.descricao) l.descricao = s.descricao; }
    if (limpo.pessoa && ehMeuNome(limpo.pessoa) && tipo === 'receita' && S.ajustes.entradaPropriaReceita !== false) {
      l.descricao = l.descricaoBase = 'Transferência da Conta Salário'; l.categoria = categoriaAtual('GMAD', 'receita'); l.motivo = 'dinheiro que veio da sua conta salário';
    }
    else if (limpo.pessoa && ehMeuNome(limpo.pessoa) && tipo === 'despesa' && S.ajustes.entradaPropriaReceita !== false) {
      l.descricao = l.descricaoBase = 'Transferência para a Conta Salário'; aplicarNatureza(l, 'devolucao'); l.motivo = 'devolvido à conta salário';
    }
    else if (limpo.pessoa && ehMeuNome(limpo.pessoa)) { l.situacao = 'propria'; l.incluir = false; l.nota = 'entre suas contas'; }
    else if (!proprio && RE_PAGAMENTO_FATURA.test(chaveTexto(desc))) { l.situacao = 'pagamento'; l.incluir = false; l.nota = cartao ? 'pagamento da fatura' : 'pagamento de fatura: as compras já contam no cartão'; }
    else if (!proprio) {
      const ch = tipo + '|' + chaveDesc(desc), sp = sugestaoPara(ch), r = sp?.p && !S.ajustes.regras[ch]?.manual ? null : S.ajustes.regras[ch];
      if (r?.propria || (!r && sp?.propria)) { l.situacao = 'propria'; l.incluir = false; l.nota = sp?.p ? 'sua outra conta (como você pediu no chat)' : 'sua outra conta'; }
      else if (r && NOTA_NATUREZA[r.fora]) { aplicarNatureza(l, r.fora); l.motivo = 'você já marcou assim'; }
      else if (!r && sp && NOTA_NATUREZA[sp.fora]) { aplicarNatureza(l, sp.fora); l.motivo = sp.p ? 'como você pediu no chat' : 'sugestão: confira'; }
    }
    return l;
  });
  if (!proprio) casarEstornos(imp.linhas);
  imp.linhas.forEach(l => {
    if (l.situacao !== 'novo' && l.situacao !== 'fora') return;
    const ex = acharExistente(l);
    if (ex) { l.situacao = 'existe'; l.incluir = false; l.natureza = ''; l.nota = ex.natureza ? `já separado (${ex.natureza === 'empresa' ? 'empresa' : 'de terceiro'})` : `já lançado: ${ex.description}`; return; }
    if (l.situacao === 'fora') return;
    const pa = acharParecido(l);
    if (pa) { l.situacao = 'talvez'; l.incluir = false; l.nota = `mesmo dia e valor de "${pa.description}"`; }
  });
  agrupar();
}
function agrupar() {
  const imp = S.imp, mapa = new Map();
  imp.linhas.filter(l => l.situacao === 'novo' || l.situacao === 'fora').forEach(l => {
    const ch = l.tipo + '|' + chaveDesc(l.descricaoBase);
    if (!mapa.has(ch)) mapa.set(ch, { chave: ch, tipo: l.tipo, nome: l.descricao, linhas: [] });
    mapa.get(ch).linhas.push(l);
  });
  imp.grupos = [...mapa.values()].map(g => {
    const cont = {}; g.linhas.forEach(l => { if (l.categoria) cont[l.categoria] = (cont[l.categoria] || 0) + 1; });
    g.categoria = Object.entries(cont).sort((a, b) => b[1] - a[1])[0]?.[0] || '';
    g.motivo = g.linhas.find(l => l.motivo)?.motivo || '';
    g.natureza = g.linhas[0].natureza;
    g.linhas.forEach(l => { if (!l.categoria && g.categoria) l.categoria = g.categoria; });
    const sug = sugestaoPara(g.chave), suaDecisao = S.ajustes.regras[g.chave]?.manual || (/você já/.test(g.motivo) && !sug?.p);
    if (sug && !suaDecisao) {
      if (sug.fora) mudarNatGrupo(g, sug.fora, true);
      else if (sug.c) { if (g.natureza) mudarNatGrupo(g, '', true); mudarCatGrupo(g, categoriaAtual(sug.c, g.tipo), true); }
      if (sug.d) renomearGrupo(g, sug.d, true);
      g.motivo = sug.p ? 'como você pediu no chat' : 'sugestão: confira';
    }
    const ed = imp.edicoes?.[g.chave];
    if (ed) { if (ed.categoria !== undefined) mudarCatGrupo(g, ed.categoria, true); if (ed.natureza !== undefined) mudarNatGrupo(g, ed.natureza, true); if (ed.nome) renomearGrupo(g, ed.nome, true); if (ed.revisado) g.revisado = true; }
    return g;
  });
}
// Hash curto (FNV-1a) para casar com as sugestões sem guardar nomes no código
function hashChave(s) { let h = 0x811c9dc5; for (const ch of s) { h ^= ch.codePointAt(0); h = Math.imul(h, 0x01000193) >>> 0; } return h.toString(36); }
function sugestaoPara(chave) { return typeof SUGESTOES !== 'undefined' ? SUGESTOES[hashChave(chave)] || null : null; }
const totalGrupo = g => r2(g.linhas.reduce((s, l) => s + l.valor, 0));
function mudarCatGrupo(g, c, sem) { g.categoria = c; g.linhas.forEach(l => { l.categoria = c; }); if (!sem) { g.motivo = ''; g.revisado = true; guardarEdicao(g, 'categoria', c); guardarEdicao(g, 'revisado', true); } }
function mudarNatGrupo(g, n, sem) { g.natureza = n; g.linhas.forEach(l => aplicarNatureza(l, n)); if (!sem) { g.motivo = ''; g.revisado = true; guardarEdicao(g, 'natureza', n); guardarEdicao(g, 'revisado', true); } }
function renomearGrupo(g, nome, sem) { g.nome = nome; g.nomeEditado = true; g.linhas.forEach(l => { l.descricao = nome; }); if (!sem) guardarEdicao(g, 'nome', nome); }
function guardarEdicao(g, campo, v) { const e = S.imp.edicoes = S.imp.edicoes || {}; (e[g.chave] = e[g.chave] || {})[campo] = v; }

// ---------- Tela ----------
// A importação em andamento fica guardada neste navegador: recarregar a página não perde o arquivo nem suas escolhas
const CHAVE_IMP = 'cf3_importacao';
function guardarImp() {
  try {
    if (!S.imp || S.imp.feito) { localStorage.removeItem(CHAVE_IMP); return; }
    const { arquivo, brutos, meta, fonte, certeza, fatura, edicoes } = S.imp;
    localStorage.setItem(CHAVE_IMP, JSON.stringify({ arquivo, brutos, meta, fonte, certeza, fatura, edicoes }));
  } catch {}
}
function retomarImp() {
  try {
    const d = JSON.parse(localStorage.getItem(CHAVE_IMP) || 'null');
    if (!d || !d.brutos?.length) return;
    S.imp = { ...d, edicoes: d.edicoes || {} };
    classificar();
  } catch { S.imp = null; }
}
function telaImportar() {
  guardarImp();
  const imp = S.imp;
  if (!imp) {
    const ult = Object.entries(S.ajustes.ultimaImportacao || {}).sort((a, b) => parseDate(b[1].ate) - parseDate(a[1].ate));
    $('#app').innerHTML = `
      <h1 class="titulo-tela">Importar</h1>
      <p class="sub-tela">Extrato da conta (OFX) ou fatura do cartão (CSV). O site reconhece o que já viu e só pergunta o que for novo.</p>
      <label class="solta" id="solta"><input type="file" accept=".ofx,.csv,.txt" onchange="arquivoEscolhido(this.files[0]);this.value=''"/>
        <div style="font-size:34px">⬇︎</div><div class="grande">Solte o arquivo aqui</div><div class="muted small">ou toque para escolher</div></label>
      ${ult.length ? `<div class="secao">Últimos extratos importados</div><div class="lista">${ult.map(([f, u]) => `<div class="linha"><div class="ico">🏦</div><div class="meio"><div class="t1">${esc(f)}</div>
        <div class="t2">até ${u.ate} · importado em ${u.em}</div></div></div>`).join('')}</div>` : ''}
      <div class="secao">Como baixar</div>
      <div class="lista">
        <div class="linha"><div class="ico">🟣</div><div class="meio"><div class="t1">Nubank (conta)</div><div class="t2">App → Extrato → ícone de compartilhar → OFX, escolhendo o período</div></div></div>
        <div class="linha"><div class="ico">💳</div><div class="meio"><div class="t1">Fatura do cartão</div><div class="t2">No app do cartão, exporte a fatura em CSV</div></div></div>
      </div>`;
    const z = $('#solta');
    ['dragenter', 'dragover'].forEach(e => z.addEventListener(e, ev => { ev.preventDefault(); z.classList.add('sobre'); }));
    ['dragleave', 'drop'].forEach(e => z.addEventListener(e, ev => { ev.preventDefault(); z.classList.remove('sobre'); }));
    z.addEventListener('drop', ev => { const f = ev.dataTransfer.files[0]; if (f) arquivoEscolhido(f); });
    return;
  }
  if (imp.feito) { telaImportado(); return; }

  const cartao = cartaoDaFonte(imp.fonte), m = imp.meta;
  // Filtros, busca e ordem da revisão
  const F = imp.filtro || 'revisar', ORD = imp.ordem || 'valor', BUSCA = chaveTexto(imp.busca || ''), CATF = imp.catFiltro || '';
  const decidido = g => g.natureza || g.categoria;
  const conferido = g => g.revisado || /você já/.test(g.motivo);
  const FILTROS = {
    revisar: ['Para conferir', g => !conferido(g)],
    semcat: ['Sem categoria', g => !decidido(g)],
    todos: ['Todos', () => true],
    gastos: ['Gastos', g => g.tipo === 'despesa' && !g.natureza],
    receitas: ['Receitas', g => g.tipo === 'receita' && !g.natureza],
    fora: ['Não é pessoal', g => !!g.natureza],
  };
  const ultimaData = g => Math.max(...g.linhas.map(l => parseDate(l.data).getTime()));
  const ORDENS = { valor: ['Maior valor', (a, b) => totalGrupo(b) - totalGrupo(a)], qtd: ['Mais lançamentos', (a, b) => b.linhas.length - a.linhas.length || totalGrupo(b) - totalGrupo(a)],
    recente: ['Mais recente', (a, b) => ultimaData(b) - ultimaData(a)], nome: ['Nome (A–Z)', (a, b) => a.nome.localeCompare(b.nome, 'pt-BR')], categoria: ['Categoria', (a, b) => (a.natureza || a.categoria || '~').localeCompare(b.natureza || b.categoria || '~', 'pt-BR') || totalGrupo(b) - totalGrupo(a)] };
  const visiveis = imp.grupos.filter(FILTROS[F][1])
    .filter(g => !CATF || g.categoria === CATF)
    .filter(g => !BUSCA || chaveTexto(g.nome).includes(BUSCA) || g.linhas.some(l => chaveTexto(l.original).includes(BUSCA)))
    .sort(ORDENS[ORD][1]);
  const semDecisao = imp.grupos.filter(g => !decidido(g)).length;
  const catsUsadas = [...new Set(imp.grupos.map(g => g.categoria).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'pt-BR'));
  const auto = imp.linhas.filter(l => !['novo', 'fora'].includes(l.situacao));
  const ROT_AUTO = { propria: 'Entre suas contas', pagamento: 'Pagamento de fatura', estornada: 'Estornos (compra e devolução)', existe: 'Já estavam lançados', talvez: 'Talvez já lançados' };
  const autoGr = {}; auto.forEach(l => { (autoGr[l.situacao] = autoGr[l.situacao] || []).push(l); });

  const sel = imp.linhas.filter(l => l.incluir);
  const semCat = sel.filter(l => !l.categoria).length;
  const gasto = r2(sel.filter(l => l.tipo === 'despesa').reduce((s, l) => s + l.valor, 0));
  const rec = r2(sel.filter(l => l.tipo === 'receita').reduce((s, l) => s + l.valor, 0));
  const nFora = imp.linhas.filter(l => l.situacao === 'fora').length;
  const meses = []; for (let i = -3; i <= 3; i++) meses.push(somarMeses(chaveHoje(), i));

  $('#app').innerHTML = `
    <h1 class="titulo-tela">Importar</h1>
    <div class="card" style="margin:8px 0 16px">
      <div style="display:flex;gap:12px;align-items:center;flex-wrap:wrap">
        <div class="ico" style="width:40px;height:40px;font-size:20px">${m.cartao ? '💳' : '🏦'}</div>
        <div style="flex:1;min-width:180px"><div style="font-weight:600">${esc(imp.arquivo)}</div>
          <div class="tiny">${[m.org ? titulo(m.org) : '', m.conta ? 'conta ' + esc(m.conta) : '', m.de && m.ate ? `${m.de.slice(0, 5)} a ${m.ate}` : '', imp.brutos.length + ' movimentações'].filter(Boolean).join(' · ')}</div></div>
        <button class="btn peq" onclick="S.imp=null;telaImportar()">Trocar arquivo</button>
      </div>
      ${m.proprio ? '' : `<div class="dupla" style="display:grid;grid-template-columns:1fr 1fr;gap:12px;margin-top:14px">
        <div class="campo"><label>${imp.certeza ? 'Conta' : 'De qual conta é este arquivo?'}</label><select class="inp" style="${imp.fonte ? '' : 'box-shadow:0 0 0 2px var(--orange-mark)'}" onchange="trocarFonteImp(this.value)">${opcoesFonte(imp.fonte)}</select></div>
        ${cartao ? `<div class="campo"><label>Fatura</label><select class="inp" onchange="S.imp.fatura=this.value;reclassificar()"><option value="">Pela data de cada compra</option>
          ${meses.map(k => `<option value="${k}" ${k === imp.fatura ? 'selected' : ''}>Tudo na de ${nomeMes(k, true)}</option>`).join('')}</select></div>`
        : `<div class="campo"><label>Seus nomes (Pix entre suas contas não conta)</label><input class="inp" value="${esc((S.ajustes.meusNomes || []).join(', '))}" placeholder="Seu nome completo" onchange="mudarMeusNomes(this.value)"/></div>`}
      ${!m.cartao && !m.proprio ? `<label class="small" style="display:flex;gap:8px;align-items:center;margin-top:10px"><input type="checkbox" ${S.ajustes.entradaPropriaReceita !== false ? 'checked' : ''} onchange="S.ajustes.entradaPropriaReceita=this.checked;salvarAjustes().catch(()=>{});reclassificar()"/>
        Dinheiro que chega das suas outras contas conta como <b>receita</b> (o salário cai numa conta que não está aqui)</label>` : ''}
      </div>`}
      ${m.saldo ? `<div class="tiny" style="margin-top:10px">Saldo no extrato: <b class="num">${moeda(m.saldo.valor)}</b> em ${m.saldo.data} — vai para o Início.</div>` : ''}
    </div>
    ${!imp.fonte && !m.proprio ? `<div class="aviso"><div class="ico">❓</div><div class="meio">Escolha a conta acima. Na próxima vez, o site reconhece este arquivo sozinho.</div></div>` : ''}

    <div class="secao">Revisão · ${imp.grupos.length} grupos${semDecisao ? ` · <span style="color:var(--orange)">${semDecisao} sem categoria</span>` : ''}</div>
    <div class="card" style="padding:12px;margin-bottom:10px;display:grid;gap:10px">
      <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center">
        <div class="busca" style="flex:1;min-width:180px"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>
          <input class="inp" id="imp-busca" placeholder="Buscar nome ou texto do extrato" value="${esc(imp.busca || '')}"/></div>
        <select class="pill" onchange="S.imp.catFiltro=this.value;telaImportar()" aria-label="Filtrar por categoria"><option value="">Todas as categorias</option>${catsUsadas.map(c => `<option ${c === CATF ? 'selected' : ''}>${esc(c)}</option>`).join('')}</select>
        <select class="pill" onchange="S.imp.ordem=this.value;telaImportar()" aria-label="Ordenar">${Object.entries(ORDENS).map(([k, [r]]) => `<option value="${k}" ${k === ORD ? 'selected' : ''}>${r}</option>`).join('')}</select>
      </div>
      <div class="chips">${Object.entries(FILTROS).map(([k, [r, f]]) => `<button class="chip ${F === k ? 'ativo' : ''}" onclick="S.imp.filtro='${k}';telaImportar()">${r} <span style="opacity:.6">${imp.grupos.filter(f).length}</span></button>`).join('')}</div>
      ${visiveis.length ? `<div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center" class="small">
        <span class="muted">Nos ${visiveis.length} da lista:</span>
        <select class="pill" onchange="if(this.value)loteImp('cat',this.value)"><option value="">Mesma categoria…</option>${catsDo('despesa').map(c => `<option>${esc(c)}</option>`).join('')}</select>
        <button class="btn peq" onclick="loteImp('nat','empresa')">Empresa</button>
        <button class="btn peq" onclick="loteImp('ok')">✓ Conferi todos</button></div>` : ''}
    </div>
    <div class="lista">${visiveis.map(g => grupoHtml(g)).join('') || `<div class="linha muted">${F === 'revisar' ? 'Tudo conferido 🎉 Pode importar.' : 'Nada neste filtro.'}</div>`}</div>
    ${Object.keys(autoGr).length ? `<div class="secao">Separados automaticamente</div><div class="lista">${Object.entries(autoGr).map(([sit, ls]) => `
      <div class="grupo"><div class="grupo-l1"><div class="ico">${sit === 'existe' ? '✓' : sit === 'talvez' ? '≈' : sit === 'estornada' ? '↩︎' : '⇄'}</div>
        <div class="meio"><div class="grupo-nome" style="font-weight:500">${ROT_AUTO[sit]}</div><div class="tiny">${ls.length} ${sit === 'talvez' ? '· marque os que forem novos' : '· não entram de novo'}</div></div>
        <button class="exp" onclick="alternarAuto('${sit}')">${imp.autoAberto === sit ? 'Fechar' : 'Ver'}</button></div>
        ${imp.autoAberto === sit ? `<div class="grupo-linhas">${ls.map(l => linhaImpHtml(l, sit === 'talvez')).join('')}</div>` : ''}</div>`).join('')}</div>` : ''}

    <div class="rodape-imp">
      <div class="meio"><b>${sel.length}</b> para importar · <span class="num">gastos ${moeda0(gasto)}</span> · <span class="num">receitas ${moeda0(rec)}</span>${nFora ? ` · ${nFora} fora (não é pessoal)` : ''}
        ${semCat ? `<div style="color:var(--orange);font-size:13px">${semCat} sem categoria</div>` : ''}</div>
      <button class="btn pri" onclick="confirmarImportacao()" ${(sel.length || nFora) && (imp.fonte || m.proprio) ? '' : 'disabled'}>Importar</button>
    </div>`;
  const ib = $('#imp-busca');
  ib.oninput = () => { clearTimeout(ib._t); ib._t = setTimeout(() => { S.imp.busca = ib.value; telaImportar(); const n = $('#imp-busca'); n.focus(); n.setSelectionRange(n.value.length, n.value.length); }, 250); };
}
function grupoHtml(g) {
  const i = S.imp.grupos.indexOf(g), fora = !!g.natureza, tot = totalGrupo(g), n = g.linhas.length;
  const datas = g.linhas.map(l => parseDate(l.data)).sort((a, b) => a - b);
  const quando = n > 1 ? `${fmtDate(datas[0]).slice(0, 5)} a ${fmtDate(datas[n - 1]).slice(0, 5)}` : g.linhas[0].data.slice(0, 5);
  const apelidos = [...new Set(g.linhas.map(l => l.apelido).filter(Boolean))];
  return `<div class="grupo ${fora ? 'fora' : ''}" data-g="${i}">
    <div class="grupo-l1"><div class="ico">${fora ? (g.natureza === 'empresa' ? '💼' : '🔁') : g.categoria ? icone(g.categoria) : '🏷️'}</div>
      <div class="meio"><div class="grupo-nome">${esc(g.nome)}</div>
        <div class="tiny">${n > 1 ? n + '× · ' : ''}${quando}${apelidos.length ? ' · cartão ' + esc(apelidos.join(', ')) : ''}${g.motivo ? ' · ' + esc(g.motivo) : ''}${fora ? ' · fica fora: ' + NOTA_NATUREZA[g.natureza] : ''}</div></div>
      <div class="dir num grupo-val" style="font-weight:600">${g.tipo === 'receita' ? '+' : ''}${moeda(tot)}</div></div>
    <div class="grupo-l2">
      ${fora ? '' : `<select class="pill ${g.categoria ? '' : 'vazio'}" onchange="escolherCatGrupo(${i},this)" aria-label="Categoria">${opcoesCat(g.tipo, g.categoria).replace('Escolher…', 'Categoria…')}</select>`}
      <div class="seg mini">${[['', 'Pessoal'], ['empresa', 'Empresa'], ['terceiro', 'De terceiro']].map(([v, r]) => `<button class="${g.natureza === v ? 'ativo' : ''}" onclick="mudarNatGrupo(S.imp.grupos[${i}],'${v}');telaImportar()">${r}</button>`).join('')}</div>
      <button class="exp" onclick="S.imp.grupos[${i}].aberto=!S.imp.grupos[${i}].aberto;telaImportar()">${g.aberto ? 'Fechar' : n > 1 ? `Ver ${n}` : 'Ver'}</button>
      <button class="exp" onclick="pedirNome(${i})">Renomear</button>
      ${g.revisado || /você já/.test(g.motivo) ? '<span class="tiny" style="color:var(--green)">✓ conferido</span>' : (g.natureza || g.categoria) ? `<button class="btn peq" style="margin-left:auto" onclick="conferirGrupo(${i})">✓ OK</button>` : ''}
    </div>
    ${g.aberto ? `<div class="grupo-linhas">${g.linhas.map(l => linhaImpHtml(l, !fora)).join('')}</div>` : ''}
  </div>`;
}
function linhaImpHtml(l, alternavel) {
  return `<div class="linha ${l.incluir ? '' : 'off'}">
    ${alternavel ? `<input type="checkbox" ${l.incluir ? 'checked' : ''} onchange="alternarLinhaImp(${l.k},this.checked)" aria-label="Importar esta linha"/>` : ''}
    <div class="meio"><div class="t1">${l.data.slice(0, 5)} · ${esc(l.original)}</div>${l.nota ? `<div class="motivo">${esc(l.nota)}</div>` : ''}</div>
    <div class="dir num">${l.tipo === 'receita' ? '+' : ''}${moeda(l.valor)}</div></div>`;
}
function alternarLinhaImp(k, v) {
  const l = S.imp.linhas.find(x => x.k === k); if (!l) return;
  l.incluir = v;
  if (v && l.situacao === 'talvez' && !l.categoria) { const s = sugerirCategoria(l.descricaoBase, l.tipo, indiceCategorias()); l.categoria = s.categoria || 'Outros'; }
  telaImportar();
}
// Aplica aos grupos que ainda precisam de decisão (categoria: só nos do tipo certo; receitas ficam em "Outros")
function gruposVisiveis() { return [...document.querySelectorAll('.grupo[data-g]')].map(e => S.imp.grupos[+e.dataset.g]); }
function loteImp(campo, v) {
  const alvo = gruposVisiveis();
  if (campo !== 'ok' && !confirm(`Aplicar a ${alvo.length} grupo(s) da lista?`)) { telaImportar(); return; }
  alvo.forEach(g => {
    if (campo === 'ok') { g.revisado = true; guardarEdicao(g, 'revisado', true); }
    else if (campo === 'nat') mudarNatGrupo(g, v);
    else { if (g.natureza) mudarNatGrupo(g, ''); mudarCatGrupo(g, catsDo(g.tipo).includes(v) ? v : 'Outros'); }
  });
  telaImportar();
}
async function escolherCatGrupo(i, el) {
  const g = S.imp.grupos[i], c = await selectCategoria(el, g.tipo);
  if (c) mudarCatGrupo(g, c);
  telaImportar();
}
function conferirGrupo(i) { const g = S.imp.grupos[i]; g.revisado = true; guardarEdicao(g, 'revisado', true); telaImportar(); }
function alternarAuto(sit) { S.imp.autoAberto = S.imp.autoAberto === sit ? '' : sit; telaImportar(); }
function pedirNome(i) {
  const g = S.imp.grupos[i];
  const n = prompt('Nome para estes lançamentos (vale para os próximos extratos):', g.nome);
  if (n && espacos(n)) { renomearGrupo(g, titulo(espacos(n))); telaImportar(); }
}
function trocarFonteImp(f) { S.imp.fonte = f; if (!cartaoDaFonte(f)) S.imp.fatura = ''; reclassificar(); }
function reclassificar() { classificar(); telaImportar(); }
function mudarMeusNomes(v) {
  S.ajustes.meusNomes = v.split(',').map(espacos).filter(Boolean);
  salvarAjustes().catch(() => {});
  reclassificar();
}

async function arquivoEscolhido(file) {
  if (!file) return;
  let texto = await file.text();
  if (texto.includes('�')) { try { texto = new TextDecoder('windows-1252').decode(await file.arrayBuffer()); } catch {} }
  const ehOFX = /<OFX>|<STMTTRN>/i.test(texto);
  const { brutos, meta } = ehOFX ? lerOFX(texto) : lerCSVExtrato(texto);
  if (!brutos.length) { toast('Não achei lançamentos neste arquivo.'); return; }
  const g = adivinharFonte(meta);
  S.imp = { arquivo: file.name, brutos, meta, fonte: g.fonte, certeza: g.certeza, fatura: '', edicoes: {} };
  classificar();
  telaImportar();
}

async function confirmarImportacao() {
  const imp = S.imp, sel = imp.linhas.filter(l => l.incluir);
  const semCat = sel.filter(l => !l.categoria);
  if (semCat.length) { toast(`Escolha a categoria de ${semCat.length} lançamento(s) em "Precisa de você", ou marque como Empresa ou De terceiro.`); document.querySelector('select.pill.vazio')?.scrollIntoView({ block: 'center', behavior: 'smooth' }); return; }
  const agora = Date.now();
  const novos = sel.map((l, i) => {
    const c = cartaoDaFonte(l.fonte);
    const t = { id: `txn_imp_${agora}_${i}`, date: l.data, description: titulo(l.descricao), category: l.categoria, value: l.valor, source: l.fonte, type: l.tipo,
      status: 'efetivado', purchase_id: null, installment: l.installment || null, legacy: false };
    if (l.idExterno) t.ext_id = l.idExterno;
    if (c && l.fatura) t.fatura = l.fatura;
    if (l.status) t.status = String(l.status).toLowerCase().includes('efetiv') ? 'efetivado' : 'pendente';
    else if (c) t.status = pagamentoFatura(c, faturaDe(t)) ? 'efetivado' : 'pendente';
    return t;
  });
  const ajAntes = JSON.stringify(S.ajustes), salAntes = JSON.stringify(S.saldos);
  if (!imp.meta.proprio) {
    imp.grupos.forEach(g => {
      const k = g.chave.split('|')[1]; if (!k) return;
      const chave = g.tipo + '|' + k;
      const suaEscolha = !!(imp.edicoes?.[g.chave] && Object.keys(imp.edicoes[g.chave]).length) || !!S.ajustes.regras[chave]?.manual;
      if (g.natureza) S.ajustes.regras[chave] = { fora: g.natureza, ...(suaEscolha ? { manual: true } : {}) };
      else if (g.categoria) { const r = { c: g.categoria, ...(suaEscolha ? { manual: true } : {}) }; if (g.nomeEditado) r.d = g.nome; else if (S.ajustes.regras[chave]?.d) r.d = S.ajustes.regras[chave].d; S.ajustes.regras[chave] = r; }
    });
    if (imp.fonte) {
      S.ajustes.arquivos[imp.meta.chave] = imp.fonte;
      const ate = imp.meta.ate || imp.linhas.map(l => l.data).sort((a, b) => parseDate(b) - parseDate(a))[0];
      const ant = S.ajustes.ultimaImportacao[imp.fonte];
      if (!ant || parseDate(ate) >= parseDate(ant.ate)) S.ajustes.ultimaImportacao[imp.fonte] = { ate, em: hojeStr() };
    }
  }
  let saldoNovo = false;
  if (imp.meta.saldo && imp.fonte) {
    const s = imp.meta.saldo, ex = S.saldos.find(x => x.conta === imp.fonte && x.date === s.data);
    if (ex) ex.value = s.valor; else S.saldos.push({ id: `saldo_${agora}`, date: s.data, value: s.valor, note: 'do extrato', conta: imp.fonte, origem: 'extrato' });
    saldoNovo = true;
  }
  const foraNovos = imp.linhas.filter(l => l.situacao === 'fora').map((l, i) => {
    const t = { id: `txn_fora_${agora}_${i}`, date: l.data, description: titulo(l.descricao), category: '', value: l.valor, source: l.fonte, type: l.tipo,
      status: 'efetivado', purchase_id: null, installment: l.installment || null, legacy: false, natureza: l.natureza };
    if (l.idExterno) t.ext_id = l.idExterno;
    return t;
  });
  const antes = S.txns.length, foraAntes = S.fora.length; S.txns.push(...novos); S.fora.push(...foraNovos);
  try { await salvarTxns(); if (foraNovos.length) await salvarFora(); await salvarAjustes(); if (saldoNovo) await salvarSaldos(); }
  catch (e) { S.txns.splice(antes); S.fora.splice(foraAntes); S.ajustes = JSON.parse(ajAntes); S.saldos = JSON.parse(salAntes); toast('Erro ao salvar. Nada foi gravado; tente de novo.'); return; }
  imp.feito = { n: novos.length, fora: imp.linhas.filter(l => l.situacao === 'fora').length, saldo: saldoNovo ? imp.meta.saldo : null,
    gasto: r2(novos.filter(t => t.type === 'despesa').reduce((s, t) => s + t.value, 0)), rec: r2(novos.filter(t => t.type === 'receita').reduce((s, t) => s + t.value, 0)) };
  telaImportar();
}
function telaImportado() {
  const f = S.imp.feito;
  $('#app').innerHTML = `<div class="login"><div style="max-width:420px">
    <div class="marca-ico" style="background:linear-gradient(160deg,#34C759,#248A3D)">✓</div>
    <h1>${f.n} lançamento(s) importado(s)</h1>
    <p class="muted">Gastos ${moeda(f.gasto)} · receitas ${moeda(f.rec)}${f.fora ? `<br>${f.fora} ficaram fora (empresa ou de terceiro)` : ''}${f.saldo ? `<br>Saldo atualizado: ${moeda(f.saldo.valor)} em ${f.saldo.data}` : ''}</p>
    <p class="tiny">Suas escolhas viraram regras: no próximo extrato, isso tudo já vem pronto.</p><br>
    <div style="display:flex;gap:10px;justify-content:center"><button class="btn" onclick="S.imp=null;telaImportar()">Importar outro</button><button class="btn pri" onclick="S.imp=null;irPara('inicio')">Ver o Início</button></div>
  </div></div>`;
}

// ---------- Início do app ----------
(function iniciar() {
  try { const t = localStorage.getItem('cf3_tab'); if (TABS.some(([k]) => k === t)) S.tab = t; } catch {}
  if (DEMO) {
    S.user = { uid: 'demo', displayName: 'Demonstração' };
    carregar().then(() => { retomarImp(); desenhar(); });
    desenhar();
    return;
  }
  if (!auth) { $('#app').innerHTML = '<div class="login"><div class="muted">Não foi possível carregar o login. Verifique a conexão.</div></div>'; return; }
  auth.onAuthStateChanged(async u => {
    S.user = u; S.carregado = false; desenhar();
    if (!u) return;
    try { await carregar(); } catch (e) { toast('Erro ao carregar seus dados.'); console.error(e); return; }
    retomarImp();
    desenhar();
  });
})();
