// Painel gerencial — contas puras (porta de gerencial/periodo.py, gerencial/rateio.py e gerencial/indicadores.py).
// Datas "AAAA-MM-DD", dinheiro em centavos. Resultado GERENCIAL — não substitui a contabilidade:
//   lucro bruto = vendas − custo;  MC = lucro bruto − perdas − folha direta − despesas variáveis − taxas de cartão;
//   resultado = MC − folha GERAL rateada − despesas fixas;  ponto de equilíbrio = custos fixos ÷ MC%.
import { normalizar } from "../fechamento/classificacao.js";

// ------------------------------------------------------------- período e filtros

export const TIPOS = { dia: "Dia", semana: "Semana", mes: "Mês", intervalo: "Intervalo" };
export const MAX_DIAS = 400;
export const NOMES_MES = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
const z = (n, w = 2) => String(n).padStart(w, "0");
const utc = (iso) => new Date(iso + "T00:00:00Z");
const iso = (d) => `${z(d.getUTCFullYear(), 4)}-${z(d.getUTCMonth() + 1)}-${z(d.getUTCDate())}`;
export const somar = (s, n) => { const d = utc(s); d.setUTCDate(d.getUTCDate() + n); return iso(d); };
export const diasEntre = (a, b) => Math.round((utc(b) - utc(a)) / 86400000);
export const diasNoMesAM = (a, m) => new Date(Date.UTC(a, m, 0)).getUTCDate();
export const ultimoDia = (a, m) => `${z(a, 4)}-${z(m)}-${z(diasNoMesAM(a, m))}`;
/** weekday() do Python: segunda = 0 … domingo = 6. */
export const diaSemana = (s) => (utc(s).getUTCDay() + 6) % 7;
function dataOk(txt) {
  const t = String(txt || "").trim().slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(t)) return null;
  const [a, m, d] = t.split("-").map(Number);
  return a >= 1 && m >= 1 && m <= 12 && d >= 1 && d <= diasNoMesAM(a, m) ? t : null;
}
const menosUmAno = (s) => { const a = +s.slice(0, 4) - 1, m = +s.slice(5, 7), d = +s.slice(8, 10); return `${z(a, 4)}-${z(m)}-${z(Math.min(d, diasNoMesAM(a, m)))}`; };
const br = (s, ano = true) => (ano ? `${s.slice(8, 10)}/${s.slice(5, 7)}/${s.slice(0, 4)}` : `${s.slice(8, 10)}/${s.slice(5, 7)}`);

export class Periodo {
  constructor(tipo, ini, fim) { this.tipo = tipo; this.ini = ini; this.fim = fim; Object.freeze(this); }
  static doMes(mes) { const a = +mes.slice(0, 4), m = +mes.slice(5, 7); return new Periodo("mes", `${mes}-01`, ultimoDia(a, m)); }
  static daSemana(d) { const ini = somar(d, -diaSemana(d)); return new Periodo("semana", ini, somar(ini, 6)); }
  /** ?periodo=dia|semana|mes|intervalo com mes, dia, ini/fim. Inválido → mês atual. */
  static deArgs(args, hoje) {
    const g = (k) => (args[k] === undefined || args[k] === null ? "" : String(args[k]));
    const tipo = g("periodo") || "mes";
    if (tipo === "dia" && dataOk(g("dia"))) { const d = dataOk(g("dia")); return new Periodo("dia", d, d); }
    if (tipo === "semana" && dataOk(g("dia"))) return Periodo.daSemana(dataOk(g("dia")));
    if (tipo === "intervalo" && dataOk(g("ini")) && dataOk(g("fim"))) {
      const [a, b] = [dataOk(g("ini")), dataOk(g("fim"))].sort();
      const lim = somar(a, MAX_DIAS - 1);
      return new Periodo("intervalo", a, b < lim ? b : lim);
    }
    const mes = g("mes");
    return Periodo.doMes(/^\d{4}-(0[1-9]|1[0-2])$/.test(mes) ? mes : hoje.slice(0, 7));
  }
  get nDias() { return diasEntre(this.ini, this.fim) + 1; }
  dias() { return Array.from({ length: this.nDias }, (_, i) => somar(this.ini, i)); }
  contem(d) { const x = dataOk(d); return x !== null && this.ini <= x && x <= this.fim; }
  get mes() { return this.ini.slice(0, 7); }
  meses() {
    const out = [];
    let a = +this.ini.slice(0, 4), m = +this.ini.slice(5, 7);
    const fa = +this.fim.slice(0, 4), fm = +this.fim.slice(5, 7);
    while (a < fa || (a === fa && m <= fm)) { out.push(`${z(a, 4)}-${z(m)}`); if (m === 12) { a++; m = 1; } else m++; }
    return out;
  }
  /** [dias do período dentro do mês, dias do mês]. */
  diasNoMes(mes) {
    const a = +mes.slice(0, 4), m = +mes.slice(5, 7), ini = `${mes}-01`, fim = ultimoDia(a, m);
    const dentro = diasEntre(ini > this.ini ? ini : this.ini, fim < this.fim ? fim : this.fim) + 1;
    return [Math.max(dentro, 0), diasNoMesAM(a, m)];
  }
  mesInteiro(mes) { const [d, t] = this.diasNoMes(mes); return d === t; }
  proporcional(valor, mes) { const [d, t] = this.diasNoMes(mes); return d === t ? valor : roundPy((valor * d) / t); }
  anterior() {
    if (this.tipo === "mes") return Periodo.doMes(somar(this.ini, -1).slice(0, 7));
    return new Periodo(this.tipo, somar(this.ini, -this.nDias), somar(this.ini, -1));
  }
  anoAnterior() {
    if (this.tipo === "mes") return Periodo.doMes(`${z(+this.ini.slice(0, 4) - 1, 4)}-${this.ini.slice(5, 7)}`);
    return new Periodo(this.tipo, menosUmAno(this.ini), menosUmAno(this.fim));
  }
  rotulo() {
    if (this.tipo === "mes") return `${NOMES_MES[+this.ini.slice(5, 7) - 1]}/${+this.ini.slice(0, 4)}`;
    if (this.tipo === "dia") return br(this.ini);
    return `${this.tipo === "semana" ? "semana de " : ""}${br(this.ini, this.ini.slice(0, 4) !== this.fim.slice(0, 4))} a ${br(this.fim)}`;
  }
  args() {
    if (this.tipo === "mes") return { periodo: "mes", mes: this.mes };
    if (this.tipo === "dia" || this.tipo === "semana") return { periodo: this.tipo, dia: this.ini };
    return { periodo: "intervalo", ini: this.ini, fim: this.fim };
  }
}

export class Filtros {
  constructor(periodo, { empresa = "", secao = "", fornecedor = "", operadora = "", soFechados = false, comparar = false } = {}) {
    Object.assign(this, { periodo, empresa, secao, fornecedor, operadora, soFechados, comparar });
    Object.freeze(this);
  }
  static deArgs(args, hoje) {
    const txt = (k, n = 80) => String(args[k] || "").trim().slice(0, n);
    return new Filtros(Periodo.deArgs(args, hoje), { empresa: txt("empresa"), secao: txt("secao"), fornecedor: txt("fornecedor"),
      operadora: txt("operadora", 40), soFechados: args.fechados === "1", comparar: args.comparar === "1" });
  }
  comPeriodo(p) { return new Filtros(p, this); }
  get ativos() {
    const out = [];
    for (const [nome, v] of [["empresa", this.empresa], ["seção", this.secao], ["fornecedor", this.fornecedor], ["operadora", this.operadora]]) if (v) out.push(`${nome}: ${v}`);
    if (this.soFechados) out.push("só dias com o caixa fechado");
    return out;
  }
  args(trocar = {}) {
    const a = { ...this.periodo.args(), empresa: this.empresa, secao: this.secao, fornecedor: this.fornecedor, operadora: this.operadora,
      fechados: this.soFechados ? "1" : "", comparar: this.comparar ? "1" : "", ...trocar };
    return Object.fromEntries(Object.entries(a).filter(([, v]) => v !== "" && v !== null && v !== undefined));
  }
}

// ------------------------------------------------------------- arredondamento igual ao round() do Python (metade para o par)

export function roundPy(x) {
  const f = Math.floor(x), r = x - f;
  if (Math.abs(r - 0.5) < 1e-12) return f % 2 === 0 ? f : f + 1;
  return Math.round(x);
}

// ------------------------------------------------------------- rateio

export const TOTAL_PCT = 10000, GERAL = "GERAL", SEM_SETOR = "(SEM SETOR)";
/** Divide `valor` proporcionalmente aos pesos; os centavos que sobram vão para as maiores frações (soma exata). */
export function ratear(valor, pesos) {
  const ps = Object.fromEntries(Object.entries(pesos).filter(([, p]) => p > 0));
  const soma = Object.values(ps).reduce((a, b) => a + b, 0);
  if (!soma || !valor) return valor === 0 ? Object.fromEntries(Object.keys(ps).map((k) => [k, 0])) : {};
  const sinal = valor < 0 ? -1 : 1, v = BigInt(Math.abs(valor)), S = BigInt(soma);
  const base = {};
  for (const [k, p] of Object.entries(ps)) base[k] = (v * BigInt(p)) / S;
  let sobra = Number(v - Object.values(base).reduce((a, b) => a + b, 0n));
  const ordem = Object.keys(ps).sort((a, b) => {
    const ra = (v * BigInt(ps[a])) % S, rb = (v * BigInt(ps[b])) % S;
    return ra !== rb ? (rb > ra ? 1 : -1) : a < b ? -1 : a > b ? 1 : 0;
  });
  for (const k of ordem.slice(0, sobra)) base[k] += 1n;
  return Object.fromEntries(Object.entries(base).map(([k, x]) => [k, sinal * Number(x)]));
}
/** '12,5' / '12.5' / '12,5%' → 1250 (centésimos de %); vazio → 0; inválido → null. */
export function lerPct(txt) {
  const t = String(txt || "").trim().replaceAll("%", "").replaceAll(" ", "").replaceAll(",", ".");
  if (!t) return 0;
  if (!/^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/.test(t) && !/^[+-]?(inf|infinity|nan)$/i.test(t)) return null;
  const f = Number(t);
  if (!Number.isFinite(f)) return null;
  const v = roundPy(f * 100);
  return v >= 0 && v <= TOTAL_PCT ? v : null;
}
export const pctTxt = (c) => (c / 100).toFixed(2).replace(".", ",") + "%";
export const rateioDaDespesa = (d, vendasPorSecao) => (d.rateio === "manual" ? ratear(d.valor, d.pcts) : ratear(d.valor, vendasPorSecao));
export function secaoPadraoDoSetor(setor, secoes) {
  const n = normalizar(setor);
  return secoes.find((s) => normalizar(s) === n) || GERAL;
}
export const chaveSetor = (setor) => normalizar(setor) || SEM_SETOR;
/** Folha + gratificações do mês por seção (o que é GERAL é rateado pelas vendas das seções). */
export function folhaPorSecao(lancamentos, setorDe, dePara, secoes, vendasPorSecao) {
  const direto = new Map(), porSetor = new Map();
  for (const l of lancamentos) {
    const valor = l.total !== null && l.total !== undefined ? l.total : l.folha || 0;
    const setor = chaveSetor(setorDe[l.funcionario_id] || "");
    const secao = dePara[setor] || secaoPadraoDoSetor(setor, secoes);
    if (!porSetor.has(setor)) porSetor.set(setor, { setor, secao, valor: 0, pessoas: 0 });
    const ps = porSetor.get(setor);
    ps.valor += valor; ps.pessoas += 1;
    direto.set(secao, (direto.get(secao) || 0) + valor);
  }
  const geral = direto.get(GERAL) || 0;
  direto.delete(GERAL);
  const rateado = geral ? ratear(geral, vendasPorSecao) : {};
  const final = {};
  for (const s of new Set([...direto.keys(), ...Object.keys(rateado)])) final[s] = (direto.get(s) || 0) + (rateado[s] || 0);
  return { por_setor: [...porSetor.values()].sort((a, b) => b.valor - a.valor), direto: Object.fromEntries(direto), geral, rateado, final,
    total: Object.values(final).reduce((a, b) => a + b, 0) + (Object.keys(rateado).length ? 0 : geral) };
}

// ------------------------------------------------------------- indicadores

export const HORTI_TOTAL = "HORTIFRUTI TOTAL", GRUPO_HORTI = ["HORTIFRUTI", "HORTIFRUTI MANUSEADO"];
export const DIAS_SEMANA = ["segunda", "terça", "quarta", "quinta", "sexta", "sábado", "domingo"];
export const pct = (a, b) => (b ? (a / b) * 100 : null);
const CAMPOS_SECAO = ["vendas", "custo", "perdas", "folha", "desp_variaveis", "cartao", "folha_geral", "desp_fixas", "compras"];

export class Secao {
  constructor(secao, v = {}) {
    this.secao = secao;
    for (const k of CAMPOS_SECAO) this[k] = v[k] || 0;
    this.pct_vendas = v.pct_vendas ?? null;
    this.grupo = v.grupo || [];
  }
  get lucro_bruto() { return this.vendas - this.custo; }
  get margem_bruta() { return pct(this.lucro_bruto, this.vendas); }
  get pct_perdas() { return pct(this.perdas, this.vendas); }
  get mc() { return this.lucro_bruto - this.perdas - this.folha - this.desp_variaveis - this.cartao; }
  get mc_pct() { return pct(this.mc, this.vendas); }
  get resultado() { return this.mc - this.folha_geral - this.desp_fixas; }
  get resultado_pct() { return pct(this.resultado, this.vendas); }
  somar(o) { for (const k of CAMPOS_SECAO) this[k] += o[k]; }
}

/** linhas: [{secao, vendas, custo, compras, fora_margem}]; folha = folhaPorSecao(...). → [seções, total da loja]. */
export function montarSecoes(linhas, perdas, folha, despesas, vendasPorSecao, rateioDespesa = rateioDaDespesa, juntarHorti = true, cartao = 0) {
  const out = new Map();
  const de = (s) => { if (!out.has(s)) out.set(s, new Secao(s)); return out.get(s); };
  for (const l of linhas) if (!l.fora_margem) out.set(l.secao, new Secao(l.secao, { vendas: l.vendas, custo: l.custo, compras: l.compras }));
  for (const [s, v] of Object.entries(perdas)) de(s).perdas += v;
  for (const [s, v] of Object.entries(folha.direto || {})) de(s).folha += v;
  for (const [s, v] of Object.entries(folha.rateado || {})) de(s).folha_geral += v;
  for (const d of despesas) for (const [s, v] of Object.entries(rateioDespesa(d, vendasPorSecao))) { if (d.tipo === "FIXA") de(s).desp_fixas += v; else de(s).desp_variaveis += v; }
  for (const [s, v] of Object.entries(ratear(cartao, vendasPorSecao))) de(s).cartao += v;
  let lista = [...out.values()];
  const total = new Secao("TOTAL DA LOJA");
  for (const s of lista) total.somar(s);
  for (const s of lista) s.pct_vendas = pct(s.vendas, total.vendas);
  if (juntarHorti && out.has(GRUPO_HORTI[0])) {
    const grupo = new Secao(HORTI_TOTAL, { grupo: GRUPO_HORTI.filter((g) => out.has(g)) });
    for (const g of grupo.grupo) grupo.somar(out.get(g));
    grupo.pct_vendas = pct(grupo.vendas, total.vendas);
    const primeira = Math.min(...grupo.grupo.map((g) => lista.indexOf(out.get(g))));
    lista = lista.filter((s) => !grupo.grupo.includes(s.secao));
    lista.splice(primeira, 0, grupo);
  }
  total.pct_vendas = total.vendas ? 100.0 : null;
  return [lista, total];
}
export function pontoEquilibrio(custosFixos, mcPct) {
  if (mcPct === null || mcPct === undefined || mcPct <= 0) return null;
  return roundPy(custosFixos / (mcPct / 100));
}
export function projecaoMes(mes, vendasPorDia) {
  const a = +mes.slice(0, 4), m = +mes.slice(5, 7), diasMes = diasNoMesAM(a, m);
  const dias = Object.keys(vendasPorDia).filter((d) => d.startsWith(mes)).sort();
  const total = dias.reduce((s, d) => s + vendasPorDia[d], 0);
  if (!dias.length) return { dias_com_venda: 0, dias_mes: diasMes, total: 0, media_dia: null, projecao: null, ultimo_dia: null, completo: false };
  const ultimo = dias[dias.length - 1], decorridos = +ultimo.slice(8, 10), media = total / decorridos;
  return { dias_com_venda: dias.length, dias_mes: diasMes, decorridos, total, media_dia: roundPy(media),
    projecao: decorridos >= diasMes ? total : roundPy(media * diasMes), ultimo_dia: ultimo, completo: decorridos >= diasMes };
}
export function porDiaDaSemana(vendasPorDia) {
  const soma = Array(7).fill(0), qtd = Array(7).fill(0);
  for (const [d, v] of Object.entries(vendasPorDia)) { const w = diaSemana(d); soma[w] += v; qtd[w] += 1; }
  return DIAS_SEMANA.map((dia, i) => ({ dia, total: soma[i], dias: qtd[i], media: qtd[i] ? roundPy(soma[i] / qtd[i]) : null }));
}
/** Classe A até 80% do acumulado, B até 95%, C o resto; valores ≤ 0 ficam numa lista à parte. */
export function curvaAbc(itens, chave, limites = [80.0, 95.0]) {
  const pos = itens.filter((i) => i[chave] > 0).map((i, n) => [i, n]).sort((a, b) => b[0][chave] - a[0][chave] || a[1] - b[1]).map((x) => x[0]);
  const neg = itens.filter((i) => i[chave] <= 0).map((i, n) => [i, n]).sort((a, b) => a[0][chave] - b[0][chave] || a[1] - b[1]).map((x) => x[0]);
  const total = pos.reduce((s, i) => s + i[chave], 0);
  let acum = 0;
  const linhas = [], resumo = { A: { produtos: 0, valor: 0 }, B: { produtos: 0, valor: 0 }, C: { produtos: 0, valor: 0 } };
  for (const i of pos) {
    const antes = acum;
    acum += i[chave];
    const pAntes = total ? (antes / total) * 100 : 0;
    const classe = pAntes < limites[0] ? "A" : pAntes < limites[1] ? "B" : "C";
    linhas.push({ ...i, classe, pct: total ? (i[chave] / total) * 100 : 0, acumulado: total ? (acum / total) * 100 : 0 });
    resumo[classe].produtos += 1; resumo[classe].valor += i[chave];
  }
  for (const c of Object.values(resumo)) { c.pct_valor = pct(c.valor, total); c.pct_produtos = pct(c.produtos, pos.length); }
  return { linhas, resumo, total, negativos: neg };
}
/** Pagamentos do relatório do caixa (valores em centavos) → cupons, faturamento, ticket médio e vendas por hora. */
export function cuponsETicket(pagamentos) {
  const vendas = new Map();
  for (const p of pagamentos) {
    const k = `${p.data_venda}|${p.nf}`;
    if (!vendas.has(k)) vendas.set(k, { total: p.total_venda, hora: (p.hora || "").slice(0, 2), dia: p.data_venda });
  }
  const total = [...vendas.values()].reduce((s, v) => s + v.total, 0);
  const porHora = new Map();
  for (const v of vendas.values()) {
    const h = /^\d+$/.test(v.hora) ? v.hora : "??";
    if (!porHora.has(h)) porHora.set(h, { hora: h, cupons: 0, total: 0 });
    const x = porHora.get(h); x.cupons += 1; x.total += v.total;
  }
  const dias = new Set([...vendas.values()].map((v) => v.dia));
  return { cupons: vendas.size, total, ticket: vendas.size ? roundPy(total / vendas.size) : null, dias: dias.size,
    por_hora: [...porHora.values()].sort((a, b) => (a.hora < b.hora ? -1 : a.hora > b.hora ? 1 : 0)), cupons_dia: dias.size ? roundPy(vendas.size / dias.size) : null };
}
export function variacao(atual, anterior) {
  if (atual === null || atual === undefined || !anterior) return null;
  return ((atual - anterior) / Math.abs(anterior)) * 100;
}
