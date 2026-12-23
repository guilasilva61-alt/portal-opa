// Conciliação bancária — porta fiel de concilia/motor.py (regras) e concilia/resumo.py (resumo para a tela).
// Cartão: pelo TOTAL do grupo na data prevista de crédito. PIX: pelo total + 1 a 1 por valor no mesmo dia.
import { CREDITO, DEBITO, PIX, FORA_DO_BANCO, IGNORADO, GRUPOS_BANCO, brl, fmtData, somaDias, diaDaSemana } from "../util.js";
import { contraparte, documento } from "./extrato.js";

export const OK = "OK", DIVERGENTE = "DIVERGENTE", SEM_CREDITO = "SEM CRÉDITO", CREDITO_SEM_VENDA = "CRÉDITO SEM VENDA";
export const EXTRATO_NAO_IMPORTADO = "Extrato não importado", VENDAS_NAO_IMPORTADAS = "Vendas não importadas";
export const SITUACOES_PROBLEMA = [DIVERGENTE, SEM_CREDITO, CREDITO_SEM_VENDA];
export const SITUACOES_FALTA_DADO = [EXTRATO_NAO_IMPORTADO, VENDAS_NAO_IMPORTADAS];

// ------------------------------------------------------------- contas exatas (inteiros)

/** a/b arredondado “meio para cima” (para longe do zero), como ROUND_HALF_UP do Python. a, b inteiros. */
export function divMeioParaCima(a, b) {
  let A = BigInt(a), B = BigInt(b);
  if (B < 0n) { A = -A; B = -B; }
  const neg = A < 0n;
  if (neg) A = -A;
  let q = A / B;
  if ((A % B) * 2n >= B) q += 1n;
  return Number(neg ? -q : q);
}
/** % com 2 casas guardado em centésimos (321 = 3,21%) → "3,21%". */
export function pctCentesimos(h) {
  const neg = h < 0, a = Math.abs(h);
  return (neg ? "-" : "") + Math.floor(a / 100) + "," + String(a % 100).padStart(2, "0") + "%";
}
/** taxa do config (3.21) → centésimos (321). */
export const taxaCentesimos = (t) => Math.round(Number(t) * 100);
export const pctBr = (t) => pctCentesimos(taxaCentesimos(t));

// ------------------------------------------------------------- dias úteis

export const diaUtil = (iso, feriados) => { const w = diaDaSemana(iso); return w >= 1 && w <= 5 && !feriados.has(iso); };
/** Data prevista do crédito: n dias úteis depois (n = 0 → o próprio dia, PIX cai na hora até em fim de semana). */
export function somaDiasUteis(iso, n, feriados) {
  let atual = iso, contados = 0;
  while (contados < n) { atual = somaDias(atual, 1); if (diaUtil(atual, feriados)) contados++; }
  return atual;
}
function diasDeOrigem(x, prazo, feriados) {
  const r = [];
  for (let i = 0; i < prazo * 7 + 15; i++) { const d = somaDias(x, -i); if (somaDiasUteis(d, prazo, feriados) === x) r.push(d); }
  return r;
}

export function faixaDatas(dias) {
  const ds = [...dias].sort();
  if (!ds.length) return "nenhum";
  if (ds.length <= 6) return ds.map(fmtData).join(", ");
  return `${fmtData(ds[0])} a ${fmtData(ds[ds.length - 1])} (${ds.length} dias)`;
}

// ------------------------------------------------------------- conciliar

/**
 * vendas: resultado de lerVendas; extrato: de lerExtratos. Os pagamentos e lançamentos ganham situação e referências
 * (são cópias: o que veio da leitura não muda). → {vendas, extrato, linhas: Map("grupo|data" → linha), fora_do_banco, datas, avisos}
 */
export function conciliar(vendasIn, extratoIn, cfg) {
  const vendas = { ...vendasIn, pagamentos: vendasIn.pagamentos.map((p) => ({ ...p, data_prevista: null, situacao: "", credito_ref: "" })) };
  const extrato = { ...extratoIn, lancamentos: extratoIn.lancamentos.map((l) => ({ ...l, detalhes: [...l.detalhes] })) };
  const res = { vendas, extrato, linhas: new Map(), fora_do_banco: new Map(), datas: [], avisos: [] };
  const feriados = cfg.feriadosIso;
  const diasV = vendas.dias_cobertos, diasE = extrato.dias_cobertos;

  const vend = new Map();
  for (const p of vendas.pagamentos) {
    if (GRUPOS_BANCO.includes(p.grupo)) {
      p.data_prevista = somaDiasUteis(p.data_venda, cfg.prazos[p.grupo], feriados);
      const k = `${p.grupo}|${p.data_prevista}`;
      if (!vend.has(k)) vend.set(k, []);
      vend.get(k).push(p);
    } else if (p.grupo === FORA_DO_BANCO) {
      p.situacao = "Fora do banco";
      res.fora_do_banco.set(p.data_venda, (res.fora_do_banco.get(p.data_venda) || 0) + p.valor);
    } else p.situacao = "TpQuitação desconhecido";
  }
  const cred = new Map();
  for (const l of extrato.lancamentos) {
    if (GRUPOS_BANCO.includes(l.grupo)) {
      const k = `${l.grupo}|${l.data}`;
      if (!cred.has(k)) cred.set(k, []);
      cred.get(k).push(l);
    }
  }
  const chaves = [...new Set([...vend.keys(), ...cred.keys()])].map((k) => k.split("|"))
    .sort((a, b) => (a[1] < b[1] ? -1 : a[1] > b[1] ? 1 : GRUPOS_BANCO.indexOf(a[0]) - GRUPOS_BANCO.indexOf(b[0])));

  for (const [grupo, x] of chaves) {
    const k = `${grupo}|${x}`;
    const vs = vend.get(k) || [], cs = cred.get(k) || [];
    const taxa = taxaCentesimos(cfg.taxas[grupo]);
    const lin = { grupo, data: x, vendido: vs.reduce((s, p) => s + p.valor, 0), qtd_vendas: vs.length,
      recebido: cs.reduce((s, l) => s + l.valor, 0), qtd_creditos: cs.length, taxa: cfg.taxas[grupo], taxa_c: taxa,
      esperado: 0, diferenca: null, desconto_real: null, situacao: "", obs: [],
      pix_sem_credito: [], pix_sem_venda: [], pix_casados: 0, pix_conferido: false };
    lin.esperado = divMeioParaCima(lin.vendido * (10000 - taxa), 10000);
    const origem = diasDeOrigem(x, cfg.prazos[grupo], feriados);
    const faltamVendas = origem.filter((d) => !diasV.has(d));
    const extratoOk = diasE.has(x);

    if (lin.vendido && lin.recebido) {
      lin.diferenca = lin.recebido - lin.esperado;
      lin.desconto_real = divMeioParaCima((lin.vendido - lin.recebido) * 10000, lin.vendido);   // centésimos de %
      const tolMinimo = cfg.tolerancia.valor_minimo * 100, tolPct = lin.vendido * Number(cfg.tolerancia.percentual);
      lin.situacao = Math.abs(lin.diferenca) * 100 <= Math.max(tolMinimo, tolPct) ? OK : DIVERGENTE;
      if (faltamVendas.length) lin.obs.push("Vendas de " + faltamVendas.map(fmtData).join(", ") + " não importadas — total vendido pode estar incompleto");
    } else if (lin.vendido) lin.situacao = extratoOk ? SEM_CREDITO : EXTRATO_NAO_IMPORTADO;
    else lin.situacao = faltamVendas.length < origem.length ? CREDITO_SEM_VENDA : VENDAS_NAO_IMPORTADAS;
    if (cfg.taxasAConfirmar.has(grupo)) lin.obs.push(`Taxa de ${grupo} provisória (${String(cfg.taxas[grupo]).replace(".", ",")}%) — confirmar`);

    if (grupo === PIX) pixUmAUm(lin, vs, cs, extratoOk, !faltamVendas.length);
    else { vs.forEach((p) => { p.situacao = lin.situacao; }); cs.forEach((l) => { l.situacao = lin.situacao; }); }
    res.linhas.set(k, lin);
  }
  res.datas = [...new Set([...[...res.linhas.values()].map((l) => l.data), ...res.fora_do_banco.keys()])].sort();
  revisarIgnorados(res);
  return res;
}
export const linhaDe = (res, grupo, data) => res.linhas.get(`${grupo}|${data}`) || null;

const cmp = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
function pixUmAUm(lin, vendas, creditos, extratoOk, vendasOk) {
  if (!(extratoOk && vendasOk)) {
    vendas.forEach((p) => { p.situacao = !extratoOk ? EXTRATO_NAO_IMPORTADO : lin.situacao; });
    creditos.forEach((l) => { l.situacao = !vendasOk ? VENDAS_NAO_IMPORTADAS : lin.situacao; });
    return;
  }
  lin.pix_conferido = true;
  const porValor = new Map();
  for (const l of [...creditos].sort((a, b) => a.seq - b.seq)) {
    if (!porValor.has(l.valor)) porValor.set(l.valor, []);
    porValor.get(l.valor).push(l);
  }
  for (const p of [...vendas].sort((a, b) => cmp(a.data_venda, b.data_venda) || cmp(a.hora, b.hora) || cmp(a.nf, b.nf))) {
    const fila = porValor.get(p.valor);
    if (fila && fila.length) {
      const l = fila.shift();
      p.situacao = l.situacao = OK;
      p.credito_ref = contraparte(l);
      l.venda_ref = `NF ${p.nf} ${p.hora}`;
      lin.pix_casados++;
    } else { p.situacao = SEM_CREDITO; lin.pix_sem_credito.push(p); }
  }
  for (const fila of porValor.values()) for (const l of fila) { l.situacao = CREDITO_SEM_VENDA; lin.pix_sem_venda.push(l); }
  lin.pix_sem_venda.sort((a, b) => a.seq - b.seq);
  if (lin.pix_sem_credito.length || lin.pix_sem_venda.length) {
    lin.obs.push(`1 a 1: ${lin.pix_sem_credito.length} venda(s) PIX sem crédito, ${lin.pix_sem_venda.length} PIX recebido(s) sem venda`);
  }
}

function revisarIgnorados(res) {
  for (const l of res.extrato.lancamentos) {
    if (l.grupo !== IGNORADO) continue;
    l.situacao = l.revisar ? "REVISAR" : "Ignorado";
    if (!l.revisar) continue;
    const lin = linhaDe(res, PIX, l.data);
    if (lin) {
      const iguais = lin.pix_sem_credito.filter((p) => p.valor === l.valor);
      if (iguais.length) l.venda_ref = "Valor igual a venda PIX sem crédito: NF " + iguais.map((p) => p.nf).join(", ");
    }
    res.avisos.push({ nivel: "ATENÇÃO", origem: l.arquivo, mensagem: `${fmtData(l.data)} ${l.historico} ${brl(l.valor)} (${contraparte(l)}) ignorado — ${l.revisar}` });
  }
}

// ------------------------------------------------------------- resumo (o que a tela mostra)

const ORDEM_NIVEL = { ERRO: 0, "ATENÇÃO": 1, INFO: 2 };
export const ordenarAvisos = (avisos) => avisos.map((a, i) => [a, i])
  .sort((x, y) => (ORDEM_NIVEL[x[0].nivel] ?? 9) - (ORDEM_NIVEL[y[0].nivel] ?? 9) || x[1] - y[1]).map(([a]) => a);

export function classeSituacao(sit) {
  if (sit === OK) return "ok";
  if (SITUACOES_PROBLEMA.includes(sit) || sit === "TpQuitação desconhecido") return "problema";
  if (SITUACOES_FALTA_DADO.includes(sit)) return "falta";
  if (sit === "REVISAR") return "revisar";
  return "";
}

export const todosAvisos = (cfg, res) => [...cfg.avisos, ...res.vendas.avisos, ...res.extrato.avisos, ...res.avisos];

function validacaoVendas(v) {
  const titulo = "Total das vendas confere com o relatório";
  if (!v.conferencias.length) return { titulo, ok: null, detalhe: "Nenhum relatório de vendas enviado" };
  const partes = v.conferencias.map((c) => c.total_relatorio === null
    ? `${c.arquivo}: ${brl(c.soma)} (${c.qtd} pagamentos) — rodapé “Totais Vendas” não encontrado`
    : `${c.arquivo}: ${c.qtd} pagamentos = ${brl(c.soma)} ${c.ok ? "=" : "≠"} “Totais Vendas” ${brl(c.total_relatorio)}`);
  return { titulo, ok: v.conferencias.every((c) => c.ok), detalhe: partes.join("; ") };
}
function validacaoSaldo(e) {
  const titulo = "Saldo do extrato confere";
  if (!e.arquivos.length) return { titulo, ok: null, detalhe: "Nenhum extrato enviado" };
  if (!e.saldos.length) return { titulo, ok: false, detalhe: "Não foi possível validar (saldo anterior não encontrado)" };
  const partes = e.saldos.map((s) => `${fmtData(s.data)}: ${brl(s.saldo_anterior)} → ${s.informado !== null ? brl(s.informado) : "?"} ${s.ok ? "confere" : "NÃO CONFERE (calculado " + brl(s.calculado) + ")"}`);
  return { titulo, ok: e.saldos.every((s) => s.ok), detalhe: partes.join("; ") };
}
function bloco(l, provisoria) {
  const dif = l.grupo === PIX ? (l.qtd_vendas && l.qtd_creditos ? l.recebido - l.vendido : null) : l.diferenca;
  return { vendido: l.qtd_vendas ? brl(l.vendido) : "", qtd_vendas: l.qtd_vendas, recebido: l.qtd_creditos ? brl(l.recebido) : "",
    qtd_creditos: l.qtd_creditos, desconto: l.desconto_real !== null ? pctCentesimos(l.desconto_real) : "", taxa: pctCentesimos(l.taxa_c),
    esperado: l.qtd_vendas ? brl(l.esperado) : "", diferenca: dif !== null ? brl(dif) : "", situacao: l.situacao,
    classe: classeSituacao(l.situacao), provisoria, obs: [...l.obs], pix_conferido: l.pix_conferido,
    pix_sem_credito: l.pix_sem_credito.length, pix_sem_venda: l.pix_sem_venda.length };
}

const z = (n) => String(n).padStart(2, "0");
export const fmtGerado = (d) => `${z(d.getDate())}/${z(d.getMonth() + 1)}/${d.getFullYear()} ${z(d.getHours())}:${z(d.getMinutes())}`;
export const isoGerado = (d) => `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}T${z(d.getHours())}:${z(d.getMinutes())}:${z(d.getSeconds())}`;

export function gerarResumo(res, cfg, avisos, geradoEm, ident = "") {
  const v = res.vendas, e = res.extrato;
  const painel = res.datas.map((d) => {
    const grupos = {};
    for (const g of GRUPOS_BANCO) { const l = linhaDe(res, g, d); grupos[g] = l ? bloco(l, cfg.taxasAConfirmar.has(g)) : null; }
    const fora = res.fora_do_banco.get(d);
    return { data: fmtData(d), grupos, fora_do_banco: fora ? brl(fora) : "" };
  });
  const contagem = { ok: 0, problema: 0, falta: 0 };
  for (const l of res.linhas.values()) { const c = classeSituacao(l.situacao); if (c in contagem) contagem[c]++; }
  let pixSemCredito = [], pixSemVenda = [], pixConferido = false;
  for (const l of [...res.linhas.values()].map((l, i) => [l, i]).sort((a, b) => cmp(a[0].data, b[0].data) || a[1] - b[1]).map(([l]) => l)) {
    if (l.grupo !== PIX) continue;
    pixConferido = pixConferido || l.pix_conferido;
    pixSemCredito = pixSemCredito.concat(l.pix_sem_credito.map((p) => ({ data: fmtData(p.data_venda), hora: p.hora, nf: p.nf, documento: p.documento, valor: brl(p.valor) })));
    pixSemVenda = pixSemVenda.concat(l.pix_sem_venda.map((x) => ({ data: fmtData(x.data), pagador: contraparte(x), documento: documento(x), valor: brl(x.valor) })));
  }
  const ignorados = e.lancamentos.filter((l) => l.grupo === IGNORADO)
    .sort((a, b) => ((a.situacao !== "REVISAR") - (b.situacao !== "REVISAR")) || cmp(a.data, b.data) || a.seq - b.seq)
    .map((l) => ({ data: fmtData(l.data), historico: l.historico, valor: brl(l.valor), contraparte: contraparte(l), documento: documento(l),
      situacao: l.situacao, revisar: l.revisar, obs: l.venda_ref, classe: classeSituacao(l.situacao) }));
  const datasCredito = [...new Set([...res.linhas.values()].map((l) => l.data))];
  return {
    id: ident,
    gerado_em: isoGerado(geradoEm),
    gerado_em_txt: fmtGerado(geradoEm),
    arquivos: { vendas: [...v.arquivos], extratos: [...e.arquivos] },
    periodo: { vendas: faixaDatas(v.dias_cobertos), extrato: faixaDatas(e.dias_cobertos), creditos: faixaDatas(datasCredito) },
    totais: { pagamentos: v.pagamentos.length, vendas: brl(v.pagamentos.reduce((s, p) => s + p.valor, 0)), lancamentos: e.lancamentos.length,
      entradas: brl(e.lancamentos.filter((l) => l.natureza === "C").reduce((s, l) => s + l.valor, 0)),
      saidas: brl(e.lancamentos.filter((l) => l.natureza === "D").reduce((s, l) => s + l.valor, 0)) },
    validacoes: [validacaoVendas(v), validacaoSaldo(e)],
    taxas: GRUPOS_BANCO.map((g) => ({ grupo: g, taxa: pctBr(cfg.taxas[g]), prazo: `D+${cfg.prazos[g]}`, provisoria: cfg.taxasAConfirmar.has(g) })),
    tolerancia: `maior entre R$ ${brl(cfg.tolerancia.valor_minimo)} e ${pctBr(cfg.tolerancia.percentual)} do vendido`,
    grupos: [...GRUPOS_BANCO],
    painel, contagem,
    pix_conferido: pixConferido, pix_sem_credito: pixSemCredito, pix_sem_venda: pixSemVenda, ignorados,
    avisos: ordenarAvisos(avisos).map((a) => ({ nivel: a.nivel, origem: a.origem, mensagem: a.mensagem })),
    n_erros: avisos.filter((a) => a.nivel === "ERRO").length,
  };
}

export { CREDITO, DEBITO, PIX };
