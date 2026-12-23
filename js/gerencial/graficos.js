// Gráficos do Painel gerencial em SVG (porta de gerencial/graficos.py): cada função devolve só os números
// (coordenadas); o desenho fica na tela (svgDispersao, svgCascata, svgColunas).
import { html, cru } from "../ui.js";

const escala = (v0, v1, p0, p1) => { if (v1 === v0) v1 = v0 + 1; return (v) => p0 + ((v - v0) / (v1 - v0)) * (p1 - p0); };
const r6 = (v) => Math.round(v * 1e6) / 1e6;
export function marcas(lo, hi, n = 5) {
  let passo = hi > lo ? (hi - lo) / n : 1;
  const mag = 10 ** Math.floor(Math.log10(passo));
  passo = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((x) => x >= passo);
  let v = Math.floor(lo / passo) * passo;
  const out = [r6(v)];
  while (out[out.length - 1] < hi - 1e-9) { v += passo; out.push(r6(v)); }
  return out;
}

/** Margem (Y) × participação nas vendas (X); bolha do tamanho da venda. */
export function dispersao(secoes, margemLoja, campo = "margem_bruta", larg = 640, alt = 380) {
  const pts = secoes.filter((s) => s.vendas > 0 && s[campo] !== null && s[campo] !== undefined && s.pct_vendas !== null);
  if (!pts.length) return null;
  const esq = 52, dir = 18, cima = 16, baixo = 40;
  const xs = pts.map((s) => s.pct_vendas), ys = [...pts.map((s) => s[campo]), ...(margemLoja !== null && margemLoja !== undefined ? [margemLoja] : [])];
  const mnY = Math.min(...ys), mxY = Math.max(...ys);
  const mx = marcas(0, Math.max(...xs) * 1.05);
  const my = marcas(mnY < 0 ? mnY - 4 : Math.max(0, mnY - 6), mxY > 0 ? mxY * 1.05 : 10);
  const fx = escala(mx[0], mx[mx.length - 1], esq, larg - dir), fy = escala(my[0], my[my.length - 1], alt - baixo, cima);
  const vmax = Math.max(...pts.map((s) => s.vendas)), mediaPart = 100 / pts.length;
  const bolhas = [...pts].map((s, i) => [s, i]).sort((a, b) => b[0].vendas - a[0].vendas || a[1] - b[1]).map(([s]) => {
    const y = s[campo], acima = margemLoja === null || margemLoja === undefined || y >= margemLoja;
    return { secao: s.secao, x: fx(s.pct_vendas), y: fy(y), r: 6 + 22 * Math.sqrt(s.vendas / vmax), part: s.pct_vendas, margem: y, vendas: s.vendas,
      cor: s.pct_vendas >= mediaPart ? (acima ? "#1f6f2b" : "#f7941d") : acima ? "#4a90c2" : "#c0392b" };
  });
  rotulos(bolhas, larg - dir);
  return { larg, alt, esq, dir: larg - dir, cima, baixo: alt - baixo, bolhas, marcas_x: mx.map((v) => [fx(v), v]), marcas_y: my.map((v) => [fy(v), v]),
    ref_y: margemLoja !== null && margemLoja !== undefined ? fy(margemLoja) : null, margem_loja: margemLoja, ref_x: fx(mediaPart), media_part: mediaPart,
    zero_y: my[0] < 0 ? fy(0) : null };
}
function rotulos(bolhas, limiteX, altTxt = 12, largLetra = 6.2) {
  const postos = [];
  for (const b of [...bolhas].map((b, i) => [b, i]).sort((a, c) => a[0].y - c[0].y || a[1] - c[1]).map(([b]) => b)) {
    const w = b.secao.length * largLetra;
    let x = b.x + b.r + 3, ancora = "start";
    if (x + w > limiteX) { x = b.x - b.r - 3 - w; ancora = "end"; }
    let y = b.y + 4;
    for (let i = 0; i < 12; i++) {
      if (!postos.some(([px, py, pw]) => x < px + pw && px < x + w && Math.abs(y - py) < altTxt)) break;
      y += altTxt;
    }
    postos.push([x, y, w]);
    Object.assign(b, { lx: ancora === "end" ? x + w : x, ly: y, ancora });
  }
}

/** DRE em cascata: dre = [[nome, valor, tipo]] (tipo: receita | custo | subtotal | resultado). */
export function cascata(dre, curtos, larg = 640, alt = 280) {
  if (!dre.length || !dre[0][1]) return null;
  const esq = 8, dir = 8, cima = 18, baixo = 46;
  let nivel = 0;
  const barras = dre.map(([nome, valor, tipo], i) => {
    let a, b;
    if (["receita", "subtotal", "resultado"].includes(tipo)) { a = 0; b = valor; nivel = valor; } else { a = nivel; b = nivel + valor; nivel = b; }
    return { nome, curto: curtos[i], valor, tipo, de: a, ate: b };
  });
  const lo = Math.min(0, ...barras.map((x) => Math.min(x.de, x.ate))), hi = barras[0].ate * 1.05;
  const fy = escala(lo, hi, alt - baixo, cima), passo = (larg - esq - dir) / barras.length;
  barras.forEach((x, i) => {
    const y0 = fy(Math.max(x.de, x.ate)), y1 = fy(Math.min(x.de, x.ate));
    Object.assign(x, { x: esq + i * passo + passo * 0.12, w: passo * 0.76, y: y0, h: Math.max(y1 - y0, 1), meio: esq + i * passo + passo / 2,
      cor: { receita: "#f7941d", subtotal: "#555", resultado: "#222" }[x.tipo] || (x.valor < 0 ? "#c0392b" : "#1f6f2b") });
  });
  return { larg, alt, barras, zero: fy(0), base: alt - baixo + 14 };
}

/** Colunas simples: serie = [[rótulo, valor]]. */
export function colunas(serie, larg = 640, alt = 180) {
  if (!serie.length) return null;
  const esq = 4, dir = 4, cima = 10, baixo = 22;
  const vmax = Math.max(0, ...serie.map(([, v]) => v)) || 1, passo = (larg - esq - dir) / serie.length;
  return { larg, alt, base: alt - baixo, mostrar_todos: serie.length <= 16, colunas: serie.map(([rotulo, valor], i) => {
    const h = (Math.max(valor, 0) / vmax) * (alt - cima - baixo);
    return { rotulo, valor, x: esq + i * passo + passo * 0.1, w: passo * 0.8, y: alt - baixo - h, h, meio: esq + i * passo + passo / 2 };
  }) };
}

// ------------------------------------------------------------- desenho (porta de templates/gerencial/_graficos.html)
export const n1 = (v) => (Math.round(v * 10) / 10).toFixed(1);
const reaisTxt = (c) => {
  const neg = c < 0, a = Math.abs(Math.round(c)), r = String(Math.floor(a / 100)).replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  return (neg ? "-" : "") + r + "," + String(a % 100).padStart(2, "0");
};
const pctTxt = (v) => (v === null || v === undefined ? "—" : v.toFixed(1).replace(".", ",") + "%");
const n = (v) => String(Math.round(v * 100) / 100);
const arred = (v) => { const f = Math.floor(v), r = v - f; return Math.abs(r - 0.5) < 1e-12 ? (f % 2 === 0 ? f : f + 1) : Math.round(v); };
const umaCasa = (v) => { const x = Math.round(v * 10) / 10; return Number.isInteger(x) ? x.toFixed(1) : String(x); };
const brData = (iso) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;

export function svgDispersao(g, rotuloY = "Margem bruta") {
  if (!g) return "";
  return html`<svg class="ger-svg" viewBox="0 0 ${n(g.larg)} ${n(g.alt)}" role="img" aria-label="${rotuloY} por participação nas vendas">
  ${g.marcas_y.map(([y, v]) => cru(html`<line x1="${n(g.esq)}" x2="${n(g.dir)}" y1="${n(y)}" y2="${n(y)}" class="ger-grade"/>
    <text x="${n(g.esq - 6)}" y="${n(y + 4)}" text-anchor="end" class="ger-eixo">${arred(v)}%</text>`))}
  ${g.marcas_x.map(([x, v]) => cru(html`<text x="${n(x)}" y="${n(g.baixo + 16)}" text-anchor="middle" class="ger-eixo">${umaCasa(v)}%</text>`))}
  ${g.zero_y ? cru(html`<line x1="${n(g.esq)}" x2="${n(g.dir)}" y1="${n(g.zero_y)}" y2="${n(g.zero_y)}" stroke="#333"/>`) : ""}
  ${g.ref_y !== null ? cru(html`<line x1="${n(g.esq)}" x2="${n(g.dir)}" y1="${n(g.ref_y)}" y2="${n(g.ref_y)}" class="ger-ref"/>
    <text x="${n(g.dir)}" y="${n(g.ref_y - 4)}" text-anchor="end" class="ger-eixo">loja ${pctTxt(g.margem_loja)}</text>`) : ""}
  <line x1="${n(g.ref_x)}" x2="${n(g.ref_x)}" y1="${n(g.cima)}" y2="${n(g.baixo)}" class="ger-ref"/>
  <text x="${n(g.dir - 4)}" y="${n(g.cima + 12)}" text-anchor="end" class="ger-quad">vende muito · margem alta</text>
  <text x="${n(g.esq + 4)}" y="${n(g.cima + 12)}" class="ger-quad">vende pouco · margem alta</text>
  <text x="${n(g.dir - 4)}" y="${n(g.baixo - 6)}" text-anchor="end" class="ger-quad">vende muito · margem baixa</text>
  <text x="${n(g.esq + 4)}" y="${n(g.baixo - 6)}" class="ger-quad">vende pouco · margem baixa</text>
  ${g.bolhas.map((b) => cru(html`<g><title>${b.secao}: ${pctTxt(b.part)} das vendas, ${rotuloY.toLowerCase()} ${pctTxt(b.margem)}, R$ ${reaisTxt(b.vendas)}</title>
    <circle cx="${n(b.x)}" cy="${n(b.y)}" r="${n(b.r)}" fill="${b.cor}" fill-opacity=".55" stroke="${b.cor}"/>
    <text x="${n(b.lx)}" y="${n(b.ly)}" text-anchor="${b.ancora}" class="ger-rotulo">${b.secao}</text></g>`))}
  <text x="${n((g.esq + g.dir) / 2)}" y="${n(g.alt - 4)}" text-anchor="middle" class="ger-eixo">participação nas vendas →</text>
</svg>`;
}

export function svgCascata(c) {
  if (!c) return "";
  return html`<svg class="ger-svg" viewBox="0 0 ${n(c.larg)} ${n(c.alt)}" role="img" aria-label="DRE em cascata">
  <line x1="0" x2="${n(c.larg)}" y1="${n(c.zero)}" y2="${n(c.zero)}" stroke="#999"/>
  ${c.barras.map((b) => cru(html`<g><title>${b.nome}: R$ ${reaisTxt(b.valor)}</title>
    <rect x="${n(b.x)}" y="${n(b.y)}" width="${n(b.w)}" height="${n(b.h)}" fill="${b.cor}" rx="2"/>
    <text x="${n(b.meio)}" y="${n(c.base)}" text-anchor="middle" class="ger-eixo">${b.curto}</text>
    <text x="${n(b.meio)}" y="${n(c.base + 13)}" text-anchor="middle" class="ger-eixo">${(b.valor / 100000).toFixed(1).replace(".", ",")} mil</text></g>`))}
</svg>`;
}

/** linkDia(iso) → endereço do dia (ou null: colunas sem link). */
export function svgColunas(c, linkDia = null) {
  if (!c) return "";
  return html`<svg class="ger-svg" viewBox="0 0 ${n(c.larg)} ${n(c.alt)}" role="img" aria-label="Vendas por dia">
  <line x1="0" x2="${n(c.larg)}" y1="${n(c.base)}" y2="${n(c.base)}" stroke="#999"/>
  ${c.colunas.map((x, i) => { const ret = html`<rect x="${n(x.x)}" y="${n(x.y)}" width="${n(x.w)}" height="${n(x.h)}" fill="#f7941d" rx="2"/>`;
    return cru(html`<g><title>${brData(x.rotulo)}: R$ ${reaisTxt(x.valor)}</title>
    ${linkDia ? cru(html`<a href="${linkDia(x.rotulo)}">${cru(ret)}</a>`) : cru(ret)}
    ${c.mostrar_todos || i % 3 === 0 ? cru(html`<text x="${n(x.meio)}" y="${n(c.base + 14)}" text-anchor="middle" class="ger-eixo">${x.rotulo.slice(8, 10)}/${x.rotulo.slice(5, 7)}</text>`) : ""}</g>`); })}
</svg>`;
}
