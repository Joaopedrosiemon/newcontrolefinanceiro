// Gráfico de barras simples (uma série), em SVG, com dica ao passar o mouse ou tocar.
// dados: [{ rot, valor, dica, vazio }]  — "vazio" desenha uma faixa hachurada: mês sem dados não é "gastou zero".
function passoBonito(max, n) {
  if (max <= 0) return 1;
  const bruto = max / n, mag = Math.pow(10, Math.floor(Math.log10(bruto))), f = bruto / mag;
  return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10) * mag;
}
function rotEixo(v) {
  if (v >= 1000) return 'R$' + (v / 1000).toLocaleString('pt-BR', { maximumFractionDigits: 1 }) + 'k';
  return 'R$' + Math.round(v);
}
function graficoBarras(el, dados, { altura = 190, ref = null, refRot = '', cadaRot = 0 } = {}) {
  if (!el) return;
  if (!dados.some(d => d.valor > 0 || d.vazio)) { el.innerHTML = '<p class="muted small" style="margin:24px 0;text-align:center">Nenhum gasto no período.</p>'; return; }
  const W = Math.max(280, el.clientWidth || 600), H = altura;
  const m = { t: 12, r: 6, b: 24, l: 46 };
  const iw = W - m.l - m.r, ih = H - m.t - m.b;
  const maxV = Math.max(1, ...dados.map(d => d.valor || 0), ref || 0);
  const passo = passoBonito(maxV, 3), topo = Math.ceil(maxV / passo) * passo;
  const y = v => m.t + ih - (v / topo) * ih;
  const n = dados.length, banda = iw / n, gap = Math.min(8, Math.max(2, banda * 0.25)), bw = Math.max(2, banda - gap);
  const cada = cadaRot || Math.max(1, Math.ceil(n / Math.floor(iw / 42)));
  let s = `<svg viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img">`;
  for (let v = 0; v <= topo + 0.001; v += passo) {
    s += `<line class="grade" x1="${m.l}" x2="${W - m.r}" y1="${y(v)}" y2="${y(v)}"/>`;
    s += `<text class="eixo" x="${m.l - 6}" y="${y(v) + 3}" text-anchor="end">${rotEixo(v)}</text>`;
  }
  dados.forEach((d, i) => {
    const x = m.l + i * banda + gap / 2;
    if (d.vazio) {
      s += `<rect class="vazio" x="${x}" y="${m.t + ih * 0.55}" width="${bw}" height="${ih * 0.45}" rx="3"/>`;
    } else if (d.valor > 0) {
      const h = Math.max(1.5, m.t + ih - y(d.valor)), r = Math.min(4, bw / 2, h);
      const x2 = x + bw, yt = m.t + ih - h, yb = m.t + ih;
      // cantos de cima arredondados, base reta
      s += `<path class="barra ${d.fraca ? 'fraca' : ''}" data-i="${i}" d="M${x},${yb}V${yt + r}Q${x},${yt} ${x + r},${yt}H${x2 - r}Q${x2},${yt} ${x2},${yt + r}V${yb}Z"/>`;
    }
    if (i % cada === 0 || i === n - 1 && n < 14) s += `<text class="eixo" x="${x + bw / 2}" y="${H - 6}" text-anchor="middle">${esc(d.rot)}</text>`;
  });
  if (ref != null && ref > 0) {
    s += `<line class="ref" x1="${m.l}" x2="${W - m.r}" y1="${y(ref)}" y2="${y(ref)}"/>`;
    if (refRot) s += `<text class="eixo" x="${W - m.r}" y="${y(ref) - 5}" text-anchor="end">${esc(refRot)}</text>`;
  }
  dados.forEach((d, i) => { s += `<rect class="alvo" data-i="${i}" x="${m.l + i * banda}" y="${m.t}" width="${banda}" height="${ih}"/>`; });
  s += '</svg><div class="dica"></div>';
  el.classList.add('graf');
  el.innerHTML = s;
  const dica = el.querySelector('.dica');
  const mostrar = (e) => {
    const alvo = e.target.closest('.alvo'); if (!alvo) return;
    const i = +alvo.dataset.i, d = dados[i];
    el.querySelectorAll('.barra.hover').forEach(b => b.classList.remove('hover'));
    el.querySelector(`.barra[data-i="${i}"]`)?.classList.add('hover');
    dica.innerHTML = d.dica || `<b>${moeda(d.valor)}</b>${esc(d.rot)}`;
    const caixa = el.getBoundingClientRect(), r = alvo.getBoundingClientRect();
    const topoBarra = d.vazio ? m.t + ih * 0.55 : y(d.valor || 0);
    dica.style.display = 'block';
    const meio = r.left - caixa.left + r.width / 2;
    dica.style.left = Math.min(Math.max(meio, 70), caixa.width - 70) + 'px';
    dica.style.top = topoBarra + 'px';
  };
  el.onmousemove = mostrar;
  el.onclick = mostrar;
  el.onmouseleave = () => { dica.style.display = 'none'; el.querySelectorAll('.barra.hover').forEach(b => b.classList.remove('hover')); };
}

// Gráfico de linhas (acumulado), uma escala só. series: [{ nome, classe, valores: [n|null], tracejada }]
// rotulos: texto do eixo X por posição; dica(i) devolve o HTML da dica para a posição i.
function graficoLinhas(el, series, rotulos, { altura = 210, dica } = {}) {
  if (!el) return;
  const W = Math.max(280, el.clientWidth || 600), H = altura, m = { t: 14, r: 84, b: 24, l: 50 };
  const iw = W - m.l - m.r, ih = H - m.t - m.b, n = rotulos.length;
  const maxV = Math.max(1, ...series.flatMap(s => s.valores.filter(v => v != null)));
  const passo = passoBonito(maxV, 3), topo = Math.ceil(maxV / passo) * passo;
  const x = i => m.l + (n <= 1 ? iw / 2 : i * iw / (n - 1)), y = v => m.t + ih - (v / topo) * ih;
  const cada = Math.max(1, Math.ceil(n / Math.floor(iw / 40)));
  let s = `<svg viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img">`;
  for (let v = 0; v <= topo + 0.001; v += passo) s += `<line class="grade" x1="${m.l}" x2="${m.l + iw}" y1="${y(v)}" y2="${y(v)}"/><text class="eixo" x="${m.l - 6}" y="${y(v) + 3}" text-anchor="end">${rotEixo(v)}</text>`;
  rotulos.forEach((r, i) => { if (i % cada === 0 || i === n - 1) s += `<text class="eixo" x="${x(i)}" y="${H - 6}" text-anchor="middle">${esc(r)}</text>`; });
  // rótulos no fim das linhas, sem sobrepor
  const fins = [];
  series.forEach(se => {
    const pts = se.valores.map((v, i) => v == null ? null : [x(i), y(v)]).filter(Boolean);
    if (!pts.length) return;
    s += `<path class="linha-s ${se.classe}" ${se.tracejada ? 'stroke-dasharray="5 4"' : ''} d="M${pts.map(p => p.join(',')).join('L')}"/>`;
    const u = pts[pts.length - 1]; if (!se.tracejada) s += `<circle class="ponto ${se.classe}" cx="${u[0]}" cy="${u[1]}" r="4"/>`;
    fins.push({ y: u[1], x: u[0], nome: se.nome, classe: se.classe });
  });
  fins.sort((a, b) => a.y - b.y).forEach((f, i, arr) => { if (i && f.y - arr[i - 1].y < 13) f.y = arr[i - 1].y + 13; s += `<text class="rot-fim ${f.classe}" x="${f.x + 8}" y="${f.y + 4}">${esc(f.nome)}</text>`; });
  s += `<line class="cruz" x1="0" x2="0" y1="${m.t}" y2="${m.t + ih}" style="display:none"/><rect class="alvo" x="${m.l}" y="${m.t}" width="${iw}" height="${ih}"/></svg><div class="dica"></div>`;
  el.classList.add('graf'); el.innerHTML = s;
  const cruz = el.querySelector('.cruz'), dc = el.querySelector('.dica');
  const mover = e => {
    const caixa = el.getBoundingClientRect(), px = (e.touches ? e.touches[0].clientX : e.clientX) - caixa.left;
    const i = Math.max(0, Math.min(n - 1, Math.round((px - m.l) / (iw / Math.max(1, n - 1)))));
    cruz.setAttribute('x1', x(i)); cruz.setAttribute('x2', x(i)); cruz.style.display = '';
    dc.innerHTML = dica ? dica(i) : ''; dc.style.display = dica ? 'block' : 'none';
    dc.style.left = Math.min(Math.max(x(i), 90), caixa.width - 90) + 'px'; dc.style.top = (m.t + 4) + 'px'; dc.style.transform = 'translate(-50%, 0)';
  };
  el.onmousemove = mover; el.ontouchstart = mover; el.ontouchmove = mover; el.onclick = mover;
  el.onmouseleave = () => { cruz.style.display = 'none'; dc.style.display = 'none'; };
}
