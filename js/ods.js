// Planilha .ods (LibreOffice Calc) feita no próprio navegador — porta da classe Planilha de concilia/saida_ods.py:
// estilos com fundo/negrito/cor/borda, R$ com 2 casas, datas, %, células mescladas, filtro automático, linhas
// congeladas, A4 paisagem com a assinatura no rodapé. Uso:
//   const pl = new Planilha(); const t = pl.novaAba("Painel", [2.6, 3]); pl.linha(t, ["texto", dinheiro(1234)]);
//   baixar(pl.gerar(), "arquivo.ods");
import { brl, fmtData } from "./util.js";

export const ASSINATURA = "Desenvolvido por Guilherme Silva";
export const VERDE = "#c6efce", VERMELHO = "#ffc7ce", CINZA = "#e0e0e0", AMARELO = "#fff2cc", AZUL = "#dce6f1", AZUL_ESCURO = "#1f4e79";

class Dinheiro { constructor(c) { this.c = c; } }
class Pct { constructor(v) { this.v = v; } }            // v em % (3.21 → 3,21%)
class Data { constructor(iso) { this.iso = iso; } }
/** Valor em centavos que aparece como 1.234,56 (número de verdade na planilha). */
export const dinheiro = (c) => (c === null || c === undefined ? null : new Dinheiro(c));
export const pct = (v) => (v === null || v === undefined ? null : new Pct(v));
export const data = (iso) => (iso ? new Data(iso) : null);

const xml = (t) => String(t).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
export function colLetra(i) {
  let s = ""; i += 1;
  while (i) { const r = (i - 1) % 26; s = String.fromCharCode(65 + r) + s; i = Math.floor((i - 1) / 26); }
  return s;
}
const pctTexto = (v) => Number(v).toFixed(2).replace(".", ",") + "%";

export class Planilha {
  /** umaPagina: na impressão reduz para caber em UMA página. */
  constructor({ umaPagina = false } = {}) {
    this.umaPagina = umaPagina;
    this.estilos = new Map();
    this.estilosXml = [];
    this.colunasXml = [];
    this.abas = [];          // {nome, colunas: [nomeEstilo], linhas: [xml]}
    this.filtros = [];
    this.congelados = {};
  }

  estilo({ dado = null, fundo = null, negrito = false, corTexto = null, centro = false, tamanho = null, quebra = false, bordaGrossa = "" } = {}) {
    const chave = JSON.stringify([dado, fundo, negrito, corTexto, centro, tamanho, quebra, bordaGrossa]);
    if (!this.estilos.has(chave)) {
      const nome = "c" + this.estilos.size;
      const fina = "0.5pt solid #b0b0b0", grossa = "1.5pt solid #000000";
      let cp = bordaGrossa
        ? `fo:border-left="${fina}" fo:border-right="${fina}" fo:border-top="${["topo", "ambas"].includes(bordaGrossa) ? grossa : fina}" fo:border-bottom="${["baixo", "ambas"].includes(bordaGrossa) ? grossa : fina}"`
        : `fo:border="${fina}"`;
      if (fundo) cp += ` fo:background-color="${fundo}"`;
      if (quebra) cp += ` fo:wrap-option="wrap"`;
      cp += ` style:vertical-align="middle"`;
      let tp = "";
      if (negrito) tp += ` fo:font-weight="bold"`;
      if (corTexto) tp += ` fo:color="${corTexto}"`;
      if (tamanho) tp += ` fo:font-size="${tamanho}"`;
      this.estilosXml.push(`<style:style style:name="${nome}" style:family="table-cell"${dado ? ` style:data-style-name="${dado}"` : ""}>` +
        `<style:table-cell-properties ${cp}/>${tp ? `<style:text-properties${tp}/>` : ""}` +
        `${centro ? '<style:paragraph-properties fo:text-align="center"/>' : ""}</style:style>`);
      this.estilos.set(chave, nome);
    }
    return this.estilos.get(chave);
  }

  novaAba(nome, largurasCm) {
    const aba = { nome, colunas: [], linhas: [] };
    largurasCm.forEach((w, i) => {
      const sn = `col_${this.abas.length}_${i}`;
      this.colunasXml.push(`<style:style style:name="${sn}" style:family="table-column"><style:table-column-properties style:column-width="${w}cm"/></style:style>`);
      aba.colunas.push(sn);
    });
    this.abas.push(aba);
    return aba;
  }

  celula(valor, o = {}) {
    const span = o.span || 1;
    const sp = span > 1 ? ` table:number-columns-spanned="${span}"` : "";
    const est = (dado, extra = {}) => this.estilo({ dado, fundo: o.fundo, negrito: o.negrito, corTexto: o.corTexto,
      centro: o.centro, tamanho: o.tamanho, quebra: o.quebra, bordaGrossa: o.bordaGrossa, ...extra });
    if (valor instanceof Pct && (valor.v === null || valor.v === undefined)) valor = null;
    if (valor === null || valor === undefined || valor === "") return `<table:table-cell table:style-name="${est(null)}"${sp}/>`;
    if (valor instanceof Pct) {
      return `<table:table-cell table:style-name="${est("nPCT", { quebra: false })}" office:value-type="percentage" office:value="${valor.v / 100}"${sp}><text:p>${pctTexto(valor.v)}</text:p></table:table-cell>`;
    }
    if (valor instanceof Data) {
      return `<table:table-cell table:style-name="${est("nDATA", { centro: true, quebra: false })}" office:value-type="date" office:date-value="${valor.iso}"${sp}><text:p>${fmtData(valor.iso)}</text:p></table:table-cell>`;
    }
    if (valor instanceof Dinheiro) {
      return `<table:table-cell table:style-name="${est("nBRL", { quebra: false })}" office:value-type="float" office:value="${(valor.c / 100).toFixed(2)}"${sp}><text:p>${brl(valor.c)}</text:p></table:table-cell>`;
    }
    if (typeof valor === "boolean") valor = valor ? "sim" : "não";
    if (typeof valor === "number") {
      return `<table:table-cell table:style-name="${est("nINT", { quebra: false })}" office:value-type="float" office:value="${valor}"${sp}><text:p>${valor}</text:p></table:table-cell>`;
    }
    const linhas = String(valor).split("\n").map((l) => `<text:p>${xml(l)}</text:p>`).join("");
    return `<table:table-cell table:style-name="${est(null)}" office:value-type="string"${sp}>${linhas}</table:table-cell>`;
  }

  /** celulas: valores ou {v, fundo, negrito, corTexto, centro, tamanho, span, quebra, bordaGrossa}. */
  linha(aba, celulas, { altura = null } = {}) {
    let x = "";
    for (const item of celulas) {
      const o = item && typeof item === "object" && !(item instanceof Dinheiro) && !(item instanceof Pct) && !(item instanceof Data) ? { ...item } : { v: item };
      const v = o.v; delete o.v;
      x += this.celula(v, o);
      for (let i = 1; i < (o.span || 1); i++) x += "<table:covered-table-cell/>";
    }
    let est = "";
    if (altura) {
      const nome = "ro" + altura.toString().replace(".", "_");
      if (!this.colunasXml.some((s) => s.includes(`"${nome}"`))) {
        this.colunasXml.push(`<style:style style:name="${nome}" style:family="table-row"><style:table-row-properties style:row-height="${altura}cm" style:use-optimal-row-height="false"/></style:style>`);
      }
      est = ` table:style-name="${nome}"`;
    }
    aba.linhas.push(`<table:table-row${est}>${x}</table:table-row>`);
    return aba.linhas.length;
  }

  /** Cabeçalho + linhas com filtro automático e cor na coluna de situação (corSituacao: texto → cor ou null). */
  tabelaDados(aba, cabecalho, linhas, { colSituacao = null, corSituacao = null, linhaInicial = 0 } = {}) {
    this.linha(aba, cabecalho.map((h) => ({ v: h, fundo: AZUL, negrito: true, centro: true, quebra: true })));
    for (const valores of linhas) {
      const cel = [...valores];
      if (colSituacao !== null && corSituacao) {
        const cor = corSituacao(cel[colSituacao]);
        if (cor) cel[colSituacao] = { v: cel[colSituacao], fundo: cor };
      }
      this.linha(aba, cel);
    }
    const ult = colLetra(cabecalho.length - 1);
    this.filtros.push([aba.nome, `'${aba.nome}'.A${linhaInicial + 1}:'${aba.nome}'.${ult}${linhaInicial + 1 + Math.max(linhas.length, 1)}`]);
  }

  congelar(aba, linhas, colunas = 0) { this.congelados[aba.nome] = [linhas, colunas]; }
  filtro(aba, faixa) { this.filtros.push([aba.nome, faixa]); }

  _content() {
    const NS = 'xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:style="urn:oasis:names:tc:opendocument:xmlns:style:1.0" ' +
      'xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0" xmlns:table="urn:oasis:names:tc:opendocument:xmlns:table:1.0" ' +
      'xmlns:fo="urn:oasis:names:tc:opendocument:xmlns:xsl-fo-compatible:1.0" xmlns:number="urn:oasis:names:tc:opendocument:xmlns:datastyle:1.0"';
    const numeros = '<number:number-style style:name="nBRL" number:language="pt" number:country="BR"><number:number number:decimal-places="2" number:min-integer-digits="1" number:grouping="true"/></number:number-style>' +
      '<number:number-style style:name="nINT" number:language="pt" number:country="BR"><number:number number:decimal-places="0" number:min-integer-digits="1" number:grouping="true"/></number:number-style>' +
      '<number:date-style style:name="nDATA" number:language="pt" number:country="BR"><number:day number:style="long"/><number:text>/</number:text><number:month number:style="long"/><number:text>/</number:text><number:year number:style="long"/></number:date-style>' +
      '<number:percentage-style style:name="nPCT" number:language="pt" number:country="BR"><number:number number:decimal-places="2" number:min-integer-digits="1"/><number:text>%</number:text></number:percentage-style>';
    const tab = '<style:style style:name="tabPaisagem" style:family="table" style:master-page-name="Paisagem"><style:table-properties table:display="true"/></style:style>';
    const tabelas = this.abas.map((a) => `<table:table table:name="${xml(a.nome)}" table:style-name="tabPaisagem">` +
      a.colunas.map((c) => `<table:table-column table:style-name="${c}"/>`).join("") + a.linhas.join("") + "</table:table>").join("");
    const nomes = this.abas.map((a) => a.nome);
    const filtros = this.filtros.length ? "<table:database-ranges>" + this.filtros.map(([n, f]) =>
      `<table:database-range table:name="__Anonymous_Sheet_DB__${nomes.indexOf(n)}" table:target-range-address="${xml(f)}" table:display-filter-buttons="true"/>`).join("") + "</table:database-ranges>" : "";
    return `<?xml version="1.0" encoding="UTF-8"?><office:document-content ${NS} office:version="1.2"><office:automatic-styles>${numeros}${tab}` +
      `${this.colunasXml.join("")}${this.estilosXml.join("")}</office:automatic-styles><office:body><office:spreadsheet>${tabelas}${filtros}</office:spreadsheet></office:body></office:document-content>`;
  }

  _styles() {
    return '<?xml version="1.0" encoding="UTF-8"?><office:document-styles xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" ' +
      'xmlns:style="urn:oasis:names:tc:opendocument:xmlns:style:1.0" xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0" ' +
      'xmlns:fo="urn:oasis:names:tc:opendocument:xmlns:xsl-fo-compatible:1.0" office:version="1.2"><office:automatic-styles>' +
      `<style:page-layout style:name="pgPaisagem"><style:page-layout-properties style:print-orientation="landscape" fo:page-width="29.7cm" fo:page-height="21cm" fo:margin="1cm" style:scale-to-X="1" style:scale-to-Y="${this.umaPagina ? 1 : 0}"/>` +
      '<style:footer-style><style:header-footer-properties fo:min-height="0.5cm" fo:margin-top="0.2cm"/></style:footer-style></style:page-layout>' +
      '<style:style style:name="pAssinatura" style:family="paragraph"><style:paragraph-properties fo:text-align="center"/><style:text-properties fo:font-size="7pt" fo:color="#9a9a9a"/></style:style>' +
      `</office:automatic-styles><office:master-styles><style:master-page style:name="Paisagem" style:page-layout-name="pgPaisagem"><style:footer><text:p text:style-name="pAssinatura">${ASSINATURA}</text:p></style:footer></style:master-page></office:master-styles></office:document-styles>`;
  }

  _settings() {
    const ci = (n, t, v) => `<config:config-item config:name="${n}" config:type="${t}">${v}</config:config-item>`;
    const tabs = Object.entries(this.congelados).map(([nome, [lin, col]]) => `<config:config-item-map-entry config:name="${xml(nome)}">` +
      ci("HorizontalSplitMode", "short", col ? 2 : 0) + ci("VerticalSplitMode", "short", lin ? 2 : 0) + ci("HorizontalSplitPosition", "int", col) +
      ci("VerticalSplitPosition", "int", lin) + ci("ActiveSplitRange", "short", 2) + ci("PositionLeft", "int", 0) + ci("PositionRight", "int", col) +
      ci("PositionTop", "int", 0) + ci("PositionBottom", "int", lin) + "</config:config-item-map-entry>").join("");
    return '<?xml version="1.0" encoding="UTF-8"?><office:document-settings xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" ' +
      'xmlns:config="urn:oasis:names:tc:opendocument:xmlns:config:1.0" office:version="1.2"><office:settings><config:config-item-set config:name="ooo:view-settings">' +
      '<config:config-item-map-indexed config:name="Views"><config:config-item-map-entry>' + ci("ViewId", "string", "view1") +
      `<config:config-item-map-named config:name="Tables">${tabs}</config:config-item-map-named>` + ci("ActiveTable", "string", xml(this.abas[0] ? this.abas[0].nome : "")) +
      "</config:config-item-map-entry></config:config-item-map-indexed></config:config-item-set></office:settings></office:document-settings>";
  }

  /** Bytes do arquivo .ods (Uint8Array). */
  gerar() {
    const manifest = '<?xml version="1.0" encoding="UTF-8"?><manifest:manifest xmlns:manifest="urn:oasis:names:tc:opendocument:xmlns:manifest:1.0" manifest:version="1.2">' +
      '<manifest:file-entry manifest:full-path="/" manifest:version="1.2" manifest:media-type="application/vnd.oasis.opendocument.spreadsheet"/>' +
      '<manifest:file-entry manifest:full-path="content.xml" manifest:media-type="text/xml"/><manifest:file-entry manifest:full-path="styles.xml" manifest:media-type="text/xml"/>' +
      '<manifest:file-entry manifest:full-path="settings.xml" manifest:media-type="text/xml"/></manifest:manifest>';
    return zipar([["mimetype", "application/vnd.oasis.opendocument.spreadsheet"], ["content.xml", this._content()],
      ["styles.xml", this._styles()], ["settings.xml", this._settings()], ["META-INF/manifest.xml", manifest]]);
  }
}

// ------------------------------------------------------------- zip simples (sem compressão), suficiente para .ods

const TABELA_CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
function crc32(b) { let c = 0xffffffff; for (let i = 0; i < b.length; i++) c = TABELA_CRC[(c ^ b[i]) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }

export function zipar(arquivos) {
  const enc = new TextEncoder();
  const partes = [], central = [];
  let pos = 0;
  for (const [nome, conteudo] of arquivos) {
    const n = enc.encode(nome), dados = typeof conteudo === "string" ? enc.encode(conteudo) : conteudo;
    const crc = crc32(dados);
    const h = new DataView(new ArrayBuffer(30));
    h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(6, 0x0800, true); h.setUint16(8, 0, true);
    h.setUint32(14, crc, true); h.setUint32(18, dados.length, true); h.setUint32(22, dados.length, true); h.setUint16(26, n.length, true);
    partes.push(new Uint8Array(h.buffer), n, dados);
    const c = new DataView(new ArrayBuffer(46));
    c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true); c.setUint16(8, 0x0800, true);
    c.setUint32(16, crc, true); c.setUint32(20, dados.length, true); c.setUint32(24, dados.length, true); c.setUint16(28, n.length, true);
    c.setUint32(42, pos, true);
    central.push(new Uint8Array(c.buffer), n);
    pos += 30 + n.length + dados.length;
  }
  const tamCentral = central.reduce((s, p) => s + p.length, 0);
  const f = new DataView(new ArrayBuffer(22));
  f.setUint32(0, 0x06054b50, true); f.setUint16(8, arquivos.length, true); f.setUint16(10, arquivos.length, true);
  f.setUint32(12, tamCentral, true); f.setUint32(16, pos, true);
  const tudo = [...partes, ...central, new Uint8Array(f.buffer)];
  const saida = new Uint8Array(tudo.reduce((s, p) => s + p.length, 0));
  let o = 0;
  for (const p of tudo) { saida.set(p, o); o += p.length; }
  return saida;
}

/** Faz o navegador baixar os bytes como arquivo. */
export function baixar(bytes, nome, tipo = "application/vnd.oasis.opendocument.spreadsheet") {
  const url = URL.createObjectURL(new Blob([bytes], { type: tipo }));
  const a = document.createElement("a");
  a.href = url; a.download = nome;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}
