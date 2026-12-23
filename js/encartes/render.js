// Encartes Rápidos — desenho do cartaz de oferta (no navegador, em <canvas>) e montagem das folhas A4.
// Porta de web/encartes_render.py: as mesmas medidas (escala do fundo 1024 × 1536 px, proporção 2:3); cada texto
// DIMINUI até caber na largura (nunca corta nem quebra palavra). O fundo é montado em camadas: amarelo em 100% do
// encarte, a faixa vermelha “OFERTA” no topo, o traço vermelho do preço e a logo (peças recortadas do fundo.png do
// portal antigo, em img/encartes/). Em outra proporção (A4 ≈ 1:1,41) só a área amarela do meio muda: nada distorce.
import { formatarPreco, textoValidade } from "./texto.js";

export const LARGURA = 1024, ALTURA = 1536, PROPORCAO = ALTURA / LARGURA;
const PRETO = "rgb(0,0,0)", VERMELHO = "rgb(216,3,16)";
export const AMARELO = [253, 228, 3];
const COR_AMARELO = `rgb(${AMARELO.join(",")})`;
const MARGEM_X = 40, TRACO = [440, 1236, 984, 1348], SEGURO_MM = 6, TOPO_TEXTOS = 368;
const LINHAS = [["l1", 175, 14], ["l2", 250, 14], ["d1", 85, 10], ["d2", 85, 0]];
const PRECO_CAP = 272, PRECO_BASE = 1250, RS_CAP = 128, RS_SOBE = 14, RS_ESPACO = 4;
const UNIDADE_CAP = 100, UNIDADE_BASE = 1452, UNIDADE_DIR = 968, VALIDADE_CAP = 30, VALIDADE_BASE = 1515;
const LOGO_X = MARGEM_X, LOGO_BAIXO = 1500, LOGO_W = 218, LOGO_ALT = 125;
const FONTE = "EncarteBangers";

// ------------------------------------------------------------- recursos (fonte e imagens)

let prontos = null;
const img = (src) => new Promise((ok, erro) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => erro(new Error("Não carregou " + src)); i.src = src; });
const base = new URL("../../", import.meta.url);
/** Carrega a fonte Bangers e as peças do fundo (uma vez só). */
export function preparar() {
  if (!prontos) {
    prontos = (async () => {
      const f = new FontFace(FONTE, `url(${new URL("fontes/Bangers-Regular.ttf", base).href})`);
      await f.load();
      document.fonts.add(f);
      const [faixa, traco, logo] = await Promise.all(["faixa", "traco", "logo"].map((n) => img(new URL(`img/encartes/${n}.png`, base).href)));
      return { faixa, traco, logo };
    })();
    prontos.catch(() => { prontos = null; });
  }
  return prontos;
}

// ------------------------------------------------------------- medidas do texto

let ctxMedir = null;
const medidor = () => (ctxMedir ||= document.createElement("canvas").getContext("2d"));
const fonte = (t) => `${Math.max(1, t)}px ${FONTE}`;
const cacheMed = new Map();
function medir(texto, t) {
  const k = t + "|" + texto;
  let m = cacheMed.get(k);
  if (!m) {
    const c = medidor(); c.font = fonte(t);
    const r = c.measureText(texto);
    m = { e: -r.actualBoundingBoxLeft, topo: -r.actualBoundingBoxAscent, d: r.actualBoundingBoxRight, baixo: r.actualBoundingBoxDescent, w: r.width };
    if (cacheMed.size > 4000) cacheMed.clear();
    cacheMed.set(k, m);
  }
  return m;
}
let _razao = null;
/** Altura das maiúsculas ÷ tamanho da fonte (Bangers ≈ 0,742). */
export const razaoCap = () => (_razao ??= -medir("H", 1000).topo / 1000);

function posicoes(texto, t, espaco) {
  let x = 0;
  return Array.from(texto).map((ch) => { const p = [ch, x]; x += medir(ch, t).w + espaco; return p; });
}
/** Caixa da tinta relativa à linha de base: [esq, topo, dir, baixo]. */
export function caixa(texto, t, contorno = 0, espaco = 0) {
  if (!espaco) { const m = medir(texto, t); return [m.e - contorno, m.topo - contorno, m.d + contorno, m.baixo + contorno]; }
  const cs = posicoes(texto, t, espaco).map(([ch, x]) => { const m = medir(ch, t); return [x + m.e - contorno, m.topo - contorno, x + m.d + contorno, m.baixo + contorno]; });
  return [Math.min(...cs.map((c) => c[0])), Math.min(...cs.map((c) => c[1])), Math.max(...cs.map((c) => c[2])), Math.max(...cs.map((c) => c[3]))];
}
const largura = (texto, t, contorno = 0, espaco = 0) => { const c = caixa(texto, t, contorno, espaco); return c[2] - c[0]; };

/** Maior tamanho de fonte com maiúsculas até `cap` px e tinta até `max` px (nunca corta). */
export function tamanhoQueCabe(texto, cap, max) {
  let t = Math.max(1, Math.trunc(cap / razaoCap()));
  const w = largura(texto, t);
  if (w > max) {
    t = Math.max(1, Math.trunc((t * max) / w));
    while (t > 1 && largura(texto, t) > max) t--;
  }
  return t;
}

// ------------------------------------------------------------- posições

export const caixaLogo = (margem = MARGEM_X) => { const x = LOGO_X + (margem - MARGEM_X); return [x, LOGO_BAIXO - LOGO_ALT, x + LOGO_W, LOGO_BAIXO]; };
/** Margem dos textos (escala 1024): 40 px na tela; na impressão, pelo menos 6 mm da borda do encarte. */
export const margemLateral = (mm) => (mm ? Math.max(MARGEM_X, Math.ceil((SEGURO_MM * LARGURA) / mm)) : MARGEM_X);

/** Quanto a parte de baixo (traço, preço, unidade, logo, validade) sobe (−) ou desce (+) em relação ao fundo 2:3. */
export function deslocamento(enc, proporcao = PROPORCAO, mm = null) {
  const altura = Math.round(LARGURA * proporcao);
  let desloc = altura - ALTURA;
  if (mm) {
    const baixos = enc.unidade ? [UNIDADE_BASE] : [];
    baixos.push(LOGO_BAIXO);
    const v = textoValidade(enc.validade);
    if (v) { const t = tamanhoQueCabe(v, VALIDADE_CAP, LARGURA - 2 * margemLateral(mm)); baixos.push(VALIDADE_BASE + caixa(v, t)[3]); }
    const limite = altura - (SEGURO_MM * LARGURA) / mm;
    desloc -= Math.max(0, Math.ceil(Math.max(...baixos) + desloc - limite));
  }
  return desloc;
}

/** Posições de cada texto na escala 1024: [{campo, texto, x, base, tamanho, cor, contorno, espaco}]. */
export function layout(enc, proporcao = PROPORCAO, mm = null) {
  const desloc = deslocamento(enc, proporcao, mm), margem = margemLateral(mm), util = LARGURA - 2 * margem, itens = [];
  const R = razaoCap();
  const basePreco = PRECO_BASE + desloc;
  let topoPreco = basePreco - PRECO_CAP;
  if (enc.preco !== null && enc.preco !== undefined && enc.preco !== "") {
    const num = formatarPreco(enc.preco), cRel = 0.02, eRel = 0.035;
    let tNum = Math.trunc(PRECO_CAP / R), tRs = Math.trunc(RS_CAP / R);
    let wNum = largura(num, tNum, Math.trunc(tNum * cRel), tNum * eRel), wRs = largura("R$", tRs), total = wRs + RS_ESPACO + wNum;
    if (total > util) {                                  // diminui os dois juntos até caber
      const f = util / total;
      tNum = Math.trunc(tNum * f); tRs = Math.trunc(tRs * f);
      for (;;) {
        wNum = largura(num, tNum, Math.trunc(tNum * cRel), tNum * eRel); wRs = largura("R$", tRs); total = wRs + RS_ESPACO + wNum;
        if (total <= util || tNum <= 1) break;
        [tNum, tRs] = [tNum - 1, Math.max(1, Math.trunc((tRs * (tNum - 1)) / tNum))];
      }
    }
    const esq = margem + (util - total) / 2;
    const eRs = caixa("R$", tRs)[0], eNum = caixa(num, tNum, Math.trunc(tNum * cRel), tNum * eRel)[0];
    const capNum = tNum * R;
    topoPreco = basePreco - capNum;
    itens.push({ campo: "rs", texto: "R$", x: esq - eRs, base: basePreco - (RS_SOBE * capNum) / PRECO_CAP, tamanho: tRs, cor: VERMELHO, contorno: 0 });
    itens.push({ campo: "preco", texto: num, x: esq + wRs + RS_ESPACO - eNum, base: basePreco, tamanho: tNum, cor: VERMELHO,
      contorno: Math.trunc(tNum * cRel), espaco: tNum * eRel });
  }
  if (enc.unidade) {                                     // unidade: vermelho, embaixo do traço, alinhada à direita
    const direita = Math.min(UNIDADE_DIR, LARGURA - margem), limite = Math.max(margem, caixaLogo(margem)[2] + 20);
    const t = tamanhoQueCabe(enc.unidade, UNIDADE_CAP, direita - limite);
    itens.push({ campo: "unidade", texto: enc.unidade, x: direita - caixa(enc.unidade, t)[2], base: UNIDADE_BASE + desloc, tamanho: t, cor: VERMELHO, contorno: 0 });
  }
  const v = textoValidade(enc.validade);
  if (v) {
    const t = tamanhoQueCabe(v, VALIDADE_CAP, util), [e, , d] = caixa(v, t);
    itens.push({ campo: "validade", texto: v, x: (LARGURA - (d - e)) / 2 - e, base: VALIDADE_BASE + desloc, tamanho: t, cor: PRETO, contorno: 0 });
  }
  const linhas = [];
  const medirLinha = (l) => { const [e, topo, d, baixo] = caixa(l.texto, l.tamanho); Object.assign(l, { e, d, topo: Math.min(topo, -Math.round(l.tamanho * R)), baixo: Math.max(0, baixo) }); };
  for (const [campo, cap, espaco] of LINHAS) {
    const texto = enc[campo];
    if (texto) { const l = { campo, texto, tamanho: tamanhoQueCabe(texto, cap, util), espaco }; medirLinha(l); linhas.push(l); }
  }
  if (linhas.length) {
    const disponivel = topoPreco - 6 - TOPO_TEXTOS;
    const alturaBloco = () => linhas.reduce((s, l) => s - l.topo + l.baixo, 0) + linhas.slice(0, -1).reduce((s, l) => s + l.espaco, 0);
    if (alturaBloco() > disponivel) {                    // espaço menor (A4): tudo diminui na mesma proporção
      const f = disponivel / alturaBloco();
      for (const l of linhas) { l.tamanho = Math.max(1, Math.trunc(l.tamanho * f)); l.espaco *= f; medirLinha(l); }
    }
    let y = TOPO_TEXTOS + Math.max(0, (disponivel - alturaBloco()) / 2);
    for (const l of linhas) {
      const b = y - l.topo;
      itens.push({ campo: l.campo, texto: l.texto, x: (LARGURA - (l.d - l.e)) / 2 - l.e, base: b, tamanho: l.tamanho, cor: PRETO, contorno: 0 });
      y = b + l.baixo + l.espaco;
    }
  }
  return itens;
}

// ------------------------------------------------------------- desenho

const novoCanvas = (w, h) => { const c = document.createElement("canvas"); c.width = w; c.height = h; return c; };

/** Encarte num canvas de `w` px de largura e altura = w × proporção (`mm`: largura real na impressão). */
export function desenhar(rec, enc, w = LARGURA, proporcao = PROPORCAO, mm = null) {
  const alturaRef = Math.round(LARGURA * proporcao), escala = w / LARGURA, h = Math.max(1, Math.round(w * proporcao));
  const c = novoCanvas(w, h), g = c.getContext("2d");
  const desloc = deslocamento(enc, proporcao, mm), margem = margemLateral(mm);
  g.save();
  g.scale(w / LARGURA, h / alturaRef);
  g.fillStyle = COR_AMARELO; g.fillRect(0, 0, LARGURA, alturaRef);
  g.imageSmoothingQuality = "high";
  g.drawImage(rec.faixa, 0, 0);
  g.drawImage(rec.traco, TRACO[0], TRACO[1] + desloc);
  const [le, lt] = caixaLogo(margem);
  g.drawImage(rec.logo, le, lt + desloc);
  g.restore();
  g.textBaseline = "alphabetic";
  for (const it of layout(enc, proporcao, mm)) {
    const t = Math.max(1, Math.round(it.tamanho * escala)), contorno = Math.round(it.contorno * escala);
    g.font = fonte(t); g.fillStyle = it.cor; g.strokeStyle = it.cor; g.lineWidth = 2 * contorno; g.lineJoin = "round";
    const pedacos = it.espaco ? posicoes(it.texto, t, it.espaco * escala) : [[it.texto, 0]];
    for (const [tx, dx] of pedacos) {
      const x = it.x * escala + dx, y = it.base * escala;
      if (contorno) g.strokeText(tx, x, y);
      g.fillText(tx, x, y);
    }
  }
  return c;
}

/** Prévia: data URL PNG do encarte (cache pelos campos). */
const cachePrevia = new Map();
export async function previa(enc, w = 512, proporcao = PROPORCAO) {
  const rec = await preparar();
  const k = JSON.stringify([enc.l1, enc.l2, enc.d1, enc.d2, enc.preco, enc.unidade, enc.validade, w, proporcao]);
  let u = cachePrevia.get(k);
  if (!u) {
    u = desenhar(rec, enc, w, proporcao).toDataURL("image/png");
    if (cachePrevia.size > 300) cachePrevia.clear();
    cachePrevia.set(k, u);
  }
  return u;
}

// ------------------------------------------------------------- folhas A4

export const DPI = 200, MM = DPI / 25.4, A4_MM = [210, 297];
export const MODOS = { 1: ["retrato", 1, 1], 2: ["paisagem", 2, 1], 4: ["retrato", 2, 2] };
export const MARGENS_MM = [0, 3, 5];
export const SANGRIA_MM = 2;
const SANGRIA_MARGEM_MM = 1, COR_CORTE = "rgb(110,110,110)";
export const GRANDES = { 2: ["paisagem", 1, 2], 4: ["retrato", 2, 2] };
export const POSICOES = { 2: ["EM CIMA", "EMBAIXO"], 4: ["EM CIMA, À ESQUERDA", "EM CIMA, À DIREITA", "EMBAIXO, À ESQUERDA", "EMBAIXO, À DIREITA"] };

/** Tamanho da folha A4 e posição de cada encarte (px a 200 dpi, sem contar a sangria). */
export function geometria(porFolha, margemMm = 0) {
  const [orient, cols, lins] = MODOS[porFolha];
  const [wmm, hmm] = orient === "retrato" ? A4_MM : [A4_MM[1], A4_MM[0]];
  const W = Math.round(wmm * MM), H = Math.round(hmm * MM), m = Math.round(margemMm * MM);
  const cw = (W - 2 * m) / cols, ch = (H - 2 * m) / lins, celulas = [];
  for (let r = 0; r < lins; r++) for (let c = 0; c < cols; c++) celulas.push([Math.round(m + c * cw), Math.round(m + r * ch), Math.round(m + (c + 1) * cw), Math.round(m + (r + 1) * ch)]);
  return { orientacao: orient, tamanho: [W, H], margem: m, celulas, mm: [wmm, hmm], sangria: Math.round(SANGRIA_MM * MM),
    encarte_mm: [(wmm - 2 * margemMm) / cols, (hmm - 2 * margemMm) / lins] };
}
export const nPaginas = (n, porFolha) => (n ? Math.ceil(n / porFolha) : 0);

export function geometriaGrande(nFolhas, margemMm = 0) {
  const [orient, cols, lins] = GRANDES[nFolhas];
  const [wmm, hmm] = orient === "retrato" ? A4_MM : [A4_MM[1], A4_MM[0]];
  const W = Math.round(wmm * MM), H = Math.round(hmm * MM), m = Math.round(margemMm * MM), pw = W - 2 * m, ph = H - 2 * m, pedacos = [];
  for (let r = 0; r < lins; r++) for (let c = 0; c < cols; c++) pedacos.push([c * pw, r * ph, (c + 1) * pw, (r + 1) * ph]);
  return { orientacao: orient, tamanho: [W, H], margem: m, colunas: cols, linhas: lins, mm: [wmm, hmm], sangria: Math.round(SANGRIA_MM * MM),
    pedacos, encarte_px: [cols * pw, lins * ph], encarte_mm: [cols * (wmm - 2 * margemMm), lins * (hmm - 2 * margemMm)] };
}

/** A imagem com `s` px a mais de cada lado, repetindo a beirada. */
function sangrar(im, s) {
  if (s <= 0) return im;
  const w = im.width, h = im.height, out = novoCanvas(w + 2 * s, h + 2 * s), g = out.getContext("2d");
  g.imageSmoothingEnabled = false;
  g.drawImage(im, s, s);
  g.drawImage(im, 0, 0, w, 1, s, 0, w, s);
  g.drawImage(im, 0, h - 1, w, 1, s, h + s, w, s);
  g.drawImage(im, 0, 0, 1, h, 0, s, s, h);
  g.drawImage(im, w - 1, 0, 1, h, w + s, s, s, h);
  for (const [x, y, ox, oy] of [[0, 0, 0, 0], [w - 1, 0, w + s, 0], [0, h - 1, 0, h + s], [w - 1, h - 1, w + s, h + s]]) g.drawImage(im, x, y, 1, 1, ox, oy, s, s);
  return out;
}
const linha = (g, x0, y0, x1, y1, traco) => {
  g.fillStyle = COR_CORTE;
  if (x0 === x1) g.fillRect(x0 - Math.floor(traco / 2), Math.min(y0, y1), traco, Math.abs(y1 - y0) + 1);
  else g.fillRect(Math.min(x0, x1), y0 - Math.floor(traco / 2), Math.abs(x1 - x0) + 1, traco);
};
const chaveEnc = (e) => JSON.stringify([e.l1, e.l2, e.d1, e.d2, e.preco, e.unidade, e.validade]);

/** Folhas A4 (canvases): os encartes ocupam a folha inteira (ou tudo dentro da margem), com linha cinza entre eles;
 * com margem, marcas de corte. `sangria=true`: 2 mm a mais de cada lado (a tela de impressão põe a imagem para fora). */
export async function folhas(encartes, porFolha, margemMm = 0, sangria = false) {
  const rec = await preparar();
  const geo = geometria(porFolha, margemMm), [W, H] = geo.tamanho, m = geo.margem, S = geo.sangria;
  const ext = !m ? S : Math.round(SANGRIA_MARGEM_MM * MM), largMm = geo.encarte_mm[0], traco = Math.max(1, Math.round(0.15 * MM));
  const paginas = [], cache = new Map();
  for (let i = 0; i < encartes.length; i += porFolha) {
    const pg = novoCanvas(W + 2 * S, H + 2 * S), g = pg.getContext("2d");
    g.fillStyle = "#fff"; g.fillRect(0, 0, pg.width, pg.height);
    const lote = encartes.slice(i, i + porFolha);
    lote.forEach((enc, k) => {
      const [x0, y0, x1, y1] = geo.celulas[k], w = x1 - x0, h = y1 - y0, ch = chaveEnc(enc) + `|${w}|${h}`;
      if (!cache.has(ch)) cache.set(ch, sangrar(desenhar(rec, enc, w, h / w, largMm), ext));
      const e0 = ext * (x0 === m), t0 = ext * (y0 === m), e1 = ext * (x1 === W - m), t1 = ext * (y1 === H - m);
      g.drawImage(cache.get(ch), ext - e0, ext - t0, w + e0 + e1, h + t0 + t1, S + x0 - e0, S + y0 - t0, w + e0 + e1, h + t0 + t1);
    });
    const usadas = geo.celulas.slice(0, lote.length);
    const xs = [...new Set(usadas.flatMap((c) => [c[0], c[2]]))].sort((a, b) => a - b);
    const ys = [...new Set(usadas.flatMap((c) => [c[1], c[3]]))].sort((a, b) => a - b);
    for (const x of xs.slice(1, -1)) linha(g, S + x, S + ys[0], S + x, S + ys[ys.length - 1], traco);
    for (const y of ys.slice(1, -1)) linha(g, S + xs[0], S + y, S + xs[xs.length - 1], S + y, traco);
    if (m) {
      const fim = m - ext - Math.round(0.5 * MM);
      for (const x of xs) { linha(g, S + x, S, S + x, S + fim, traco); linha(g, S + x, S + H - fim, S + x, S + H, traco); }
      for (const y of ys) { linha(g, S, S + y, S + fim, S + y, traco); linha(g, S + W - fim, S + y, S + W, S + y, traco); }
    }
    paginas.push(sangria ? pg : recortar(pg, S, S, W, H));
  }
  return paginas;
}
function recortar(im, x, y, w, h) {
  const c = novoCanvas(w, h);
  c.getContext("2d").drawImage(im, x, y, w, h, 0, 0, w, h);
  return c;
}

/** A folha `parte` (0 = em cima à esquerda) do encarte grande (1 encarte em 2 ou 4 folhas, como quebra-cabeça). */
export async function folhaGrande(enc, nFolhas, parte, margemMm = 0, sangria = false, inteiro = null) {
  const rec = await preparar();
  const geo = geometriaGrande(nFolhas, margemMm), [W, H] = geo.tamanho, m = geo.margem, S = geo.sangria;
  const ext = !m ? S : Math.round(SANGRIA_MARGEM_MM * MM);
  const [x0, y0, x1, y1] = geo.pedacos[parte];
  if (!inteiro) { const [w, h] = geo.encarte_px; inteiro = sangrar(desenhar(rec, enc, w, h / w, geo.encarte_mm[0]), S); }
  const pg = novoCanvas(W + 2 * S, H + 2 * S), g = pg.getContext("2d");
  g.fillStyle = "#fff"; g.fillRect(0, 0, pg.width, pg.height);
  const lw = x1 - x0 + 2 * ext, lh = y1 - y0 + 2 * ext;
  g.drawImage(inteiro, S + x0 - ext, S + y0 - ext, lw, lh, S + m - ext, S + m - ext, lw, lh);
  if (m) {
    const traco = Math.max(1, Math.round(0.15 * MM)), fim = m - ext - Math.round(0.5 * MM);
    for (const x of [m, W - m]) { linha(g, S + x, S, S + x, S + fim, traco); linha(g, S + x, S + H - fim, S + x, S + H, traco); }
    for (const y of [m, H - m]) { linha(g, S, S + y, S + fim, S + y, traco); linha(g, S + W - fim, S + y, S + W, S + y, traco); }
    const rotulo = `${enc.l2 || enc.l1 || "ENCARTE"} — PARTE ${parte + 1} DE ${nFolhas} (${POSICOES[nFolhas][parte]})`;
    const t = tamanhoQueCabe(rotulo, (m - ext) * 0.45, W - 2 * m - 2 * Math.round(10 * MM)), [e, , dd] = caixa(rotulo, t);
    g.font = fonte(t); g.fillStyle = COR_CORTE; g.textBaseline = "alphabetic";
    g.fillText(rotulo, S + (W - (dd - e)) / 2 - e, S + (m - ext + t * razaoCap()) / 2);
  }
  return sangria ? pg : recortar(pg, S, S, W, H);
}
export async function folhasGrandes(encartes, nFolhas, margemMm = 0, sangria = false) {
  const rec = await preparar(), geo = geometriaGrande(nFolhas, margemMm), [w, h] = geo.encarte_px;
  const paginas = [], cache = new Map();
  for (const enc of encartes) {
    const k = chaveEnc(enc);
    if (!cache.has(k)) {
      const inteiro = sangrar(desenhar(rec, enc, w, h / w, geo.encarte_mm[0]), geo.sangria), fs = [];
      for (let p = 0; p < nFolhas; p++) fs.push(await folhaGrande(enc, nFolhas, p, margemMm, sangria, inteiro));
      cache.set(k, fs);
    }
    paginas.push(...cache.get(k));
  }
  return paginas;
}

// ------------------------------------------------------------- PDF (cada folha = uma imagem JPEG do tamanho do A4)

const latin1 = (s) => new TextEncoder().encode(s);
async function jpeg(c) {
  const b = await new Promise((ok) => c.toBlob(ok, "image/jpeg", 0.92));
  return new Uint8Array(await b.arrayBuffer());
}
/** PDF das folhas (canvases sem sangria, A4 a 200 dpi). */
export async function pdf(paginas, folhaMm) {
  const pts = folhaMm.map((v) => ((v / 25.4) * 72).toFixed(2));
  const partes = [], offsets = [];
  let tam = 0;
  const emit = (x) => { const b = typeof x === "string" ? latin1(x) : x; partes.push(b); tam += b.length; };
  emit("%PDF-1.4\n%\xE2\xE3\xCF\xD3\n");
  const n = paginas.length, obj = (i, corpo) => { offsets[i] = tam; emit(`${i} 0 obj\n`); corpo(); emit("\nendobj\n"); };
  // 1 catálogo, 2 páginas, depois por página: página, conteúdo, imagem
  obj(1, () => emit("<< /Type /Catalog /Pages 2 0 R >>"));
  obj(2, () => emit(`<< /Type /Pages /Count ${n} /Kids [${paginas.map((_, i) => `${3 + 3 * i} 0 R`).join(" ")}] >>`));
  for (let i = 0; i < n; i++) {
    const p = 3 + 3 * i, c = paginas[i], dados = await jpeg(c);
    const cont = `q ${pts[0]} 0 0 ${pts[1]} 0 0 cm /Im0 Do Q`;
    obj(p, () => emit(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pts[0]} ${pts[1]}] /Resources << /XObject << /Im0 ${p + 2} 0 R >> >> /Contents ${p + 1} 0 R >>`));
    obj(p + 1, () => emit(`<< /Length ${cont.length} >>\nstream\n${cont}\nendstream`));
    obj(p + 2, () => { emit(`<< /Type /XObject /Subtype /Image /Width ${c.width} /Height ${c.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${dados.length} >>\nstream\n`); emit(dados); emit("\nendstream"); });
  }
  const total = 3 + 3 * n, xref = tam;
  emit(`xref\n0 ${total}\n0000000000 65535 f \n` + offsets.slice(1, total).map((o) => String(o).padStart(10, "0") + " 00000 n \n").join(""));
  emit(`trailer\n<< /Size ${total} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
  return new Blob(partes, { type: "application/pdf" });
}
