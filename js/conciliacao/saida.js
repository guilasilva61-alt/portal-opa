// Planilha .ods da conciliação (abas Painel, Vendas, Extrato, Ignorados, Avisos) — porta de concilia/saida_ods.py.
// A conciliação é guardada na nuvem já “achatada” (dadosPlanilha) para a planilha poder ser baixada de novo depois.
import { Planilha, dinheiro, pct, data, VERDE, VERMELHO, CINZA, AMARELO, AZUL, AZUL_ESCURO } from "../ods.js";
import { CREDITO, DEBITO, PIX, IGNORADO, GRUPOS_BANCO, brl, fmtData } from "../util.js";
import { OK, SITUACOES_PROBLEMA, SITUACOES_FALTA_DADO, faixaDatas, fmtGerado, ordenarAvisos } from "./motor.js";
import { contraparte, documento, detalhe, valorAssinado } from "./extrato.js";

export function corSituacao(sit) {
  if (sit === OK) return VERDE;
  if (SITUACOES_PROBLEMA.includes(sit) || sit === "TpQuitação desconhecido") return VERMELHO;
  if (SITUACOES_FALTA_DADO.includes(sit)) return CINZA;
  if (sit === "REVISAR") return AMARELO;
  return null;
}

const CAMPOS_P = ["data_venda", "hora", "nf", "documento", "tipo", "grupo", "valor", "total_venda", "data_prevista", "situacao",
  "credito_ref", "vendedor", "cliente", "vencimento", "arquivo", "linha"];
const CAMPOS_L = ["data", "historico", "natureza", "valor", "grupo", "situacao", "detalhes", "venda_ref", "revisar", "arquivo", "seq"];
const comprimir = (lista, campos) => lista.map((x) => campos.map((c) => x[c] ?? null));
const expandir = (lista, campos) => lista.map((a) => Object.fromEntries(campos.map((c, i) => [c, a[i]])));

/** Resultado da conciliação → objeto simples (vai para a nuvem). */
export function dadosPlanilha(res, cfg, avisos) {
  return {
    linhas: [...res.linhas.values()].map((l) => ({ ...l, pix_sem_credito: l.pix_sem_credito.length, pix_sem_venda: l.pix_sem_venda.length })),
    fora_do_banco: [...res.fora_do_banco.entries()], datas: res.datas,
    pagamentos: comprimir(res.vendas.pagamentos, CAMPOS_P), lancamentos: comprimir(res.extrato.lancamentos, CAMPOS_L),
    vendas: { arquivos: res.vendas.arquivos, dias: [...res.vendas.dias_cobertos] },
    extrato: { arquivos: res.extrato.arquivos, dias: [...res.extrato.dias_cobertos], saldos: res.extrato.saldos },
    avisos, cfg: { taxas: cfg.taxas, prazos: cfg.prazos, a_confirmar: [...cfg.taxasAConfirmar], tolerancia: cfg.tolerancia },
  };
}

/** Bytes do .ods a partir de dadosPlanilha. geradoEm: Date. */
export function gerarOds(dp, geradoEm) {
  const pl = new Planilha();
  const pags = expandir(dp.pagamentos, CAMPOS_P), lancs = expandir(dp.lancamentos, CAMPOS_L);
  const aConf = new Set(dp.cfg.a_confirmar);
  const linhas = new Map(dp.linhas.map((l) => [`${l.grupo}|${l.data}`, l]));
  const fora = new Map(dp.fora_do_banco);
  const linhaDe = (g, d) => linhas.get(`${g}|${d}`) || null;

  // ---------------- Painel
  const larg = [2.6, ...Array(2).fill([2.5, 2.5, 2.1, 2.1, 2.4, 3.6]).flat(), 2.5, 2.5, 2.4, 3.6, 2.0, 2.0, 2.6, 9.0];
  const t = pl.novaAba("Painel", larg);
  pl.linha(t, [{ v: "Conciliação bancária — Supermercado OPA (Siscomsoft × Sicoob)", negrito: true, tamanho: "14pt", corTexto: AZUL_ESCURO, span: 16 }]);
  pl.linha(t, [{ v: `Gerado em ${fmtGerado(geradoEm)}`, span: 16 }]);
  pl.linha(t, []);
  const cont = {};
  for (const l of dp.linhas) cont[l.situacao] = (cont[l.situacao] || 0) + 1;
  const nOk = cont[OK] || 0;
  const nProb = SITUACOES_PROBLEMA.reduce((s, x) => s + (cont[x] || 0), 0);
  const nFalta = SITUACOES_FALTA_DADO.reduce((s, x) => s + (cont[x] || 0), 0);
  const nErro = dp.avisos.filter((a) => a.nivel === "ERRO").length, nAten = dp.avisos.filter((a) => a.nivel === "ATENÇÃO").length;
  const saldos = dp.extrato.saldos;
  const saldosOk = saldos.length ? saldos.every((s) => s.ok) : null;
  const totalVendas = pags.reduce((s, p) => s + p.valor, 0);
  const ent = lancs.filter((l) => l.natureza === "C").reduce((s, l) => s + l.valor, 0);
  const sai = lancs.filter((l) => l.natureza === "D").reduce((s, l) => s + l.valor, 0);
  const resumoLinha = (rotulo, valor, det = "", cor = null) =>
    pl.linha(t, [{ v: rotulo, negrito: true, fundo: AZUL, span: 3 }, { v: valor, fundo: cor, negrito: true, span: 2 }, { v: det, span: 16 }]);
  resumoLinha("Vendas importadas", dinheiro(totalVendas), `${pags.length} pagamentos — dias: ${faixaDatas(dp.vendas.dias)} — arquivos: ${dp.vendas.arquivos.join(", ") || "nenhum"}`);
  resumoLinha("Extrato: entradas", dinheiro(ent), `${lancs.length} lançamentos (saídas ${brl(sai)}) — dias: ${faixaDatas(dp.extrato.dias)} — arquivos: ${dp.extrato.arquivos.join(", ") || "nenhum"}`);
  if (saldos.length) {
    const txt = saldos.map((s) => `${fmtData(s.data)}: ${brl(s.saldo_anterior)} → ${s.informado !== null ? brl(s.informado) : "?"} ${s.ok ? "confere" : "NÃO CONFERE"}`).join("; ");
    resumoLinha("Saldo do extrato", saldosOk ? "confere" : "NÃO CONFERE", txt, saldosOk ? VERDE : VERMELHO);
  } else resumoLinha("Saldo do extrato", "não validado", "", CINZA);
  resumoLinha("Conciliações OK", nOk, "linhas grupo × data dentro da tolerância", nOk ? VERDE : null);
  resumoLinha("Com problema", nProb, "DIVERGENTE / SEM CRÉDITO / CRÉDITO SEM VENDA — ver tabela abaixo", nProb ? VERMELHO : VERDE);
  resumoLinha("Falta dado", nFalta, "extrato ou vendas do dia ainda não importados (não é erro)", nFalta ? CINZA : null);
  resumoLinha("Avisos", `${nErro} erro(s), ${nAten} atenção`, "ver aba Avisos", nErro ? VERMELHO : nAten ? AMARELO : VERDE);
  const taxas = GRUPOS_BANCO.map((g) => `${g} ${String(dp.cfg.taxas[g]).replace(".", ",")}% D+${dp.cfg.prazos[g]}` + (aConf.has(g) ? " (PROVISÓRIA — confirmar)" : "")).join(" | ");
  resumoLinha("Taxas / prazos", "configurações", taxas + ` | tolerância: maior entre R$ ${brl(dp.cfg.tolerancia.valor_minimo)} e ${String(dp.cfg.tolerancia.percentual).replace(".", ",")}% do vendido`, aConf.size ? AMARELO : null);
  pl.linha(t, []);

  const cab = (v, span = 1) => ({ v, fundo: AZUL_ESCURO, corTexto: "#ffffff", negrito: true, centro: true, span });
  pl.linha(t, [cab("Data do crédito"), ...[CREDITO, DEBITO, PIX].map((g) => cab(g + (aConf.has(g) ? " (taxa provisória)" : ""), 6)), cab("Fora do banco"), cab("Observações")]);
  const cartao = ["Vendido", "Recebido", "Desconto real", "Taxa esperada", "Dif. vs esperado", "Situação"];
  const pix = ["Vendido", "Recebido", "Diferença", "Situação", "Vendas sem crédito", "PIX sem venda"];
  const linhasCab = pl.linha(t, ["Data", ...cartao, ...cartao, ...pix, "Dinheiro / Vale / Boleto (vendas do dia)", ""].map((h) => ({ v: h, fundo: AZUL, negrito: true, centro: true, quebra: true })));
  for (const d of dp.datas) {
    const cel = [{ v: data(d), negrito: true }], obs = [];
    for (const g of [CREDITO, DEBITO]) {
      const l = linhaDe(g, d);
      if (!l) { cel.push(...Array(6).fill(null)); continue; }
      cel.push(l.qtd_vendas ? dinheiro(l.vendido) : null, l.qtd_creditos ? dinheiro(l.recebido) : null,
        pct(l.desconto_real === null ? null : l.desconto_real / 100), { v: pct(l.taxa), fundo: aConf.has(g) ? AMARELO : null },
        dinheiro(l.diferenca), { v: l.situacao, fundo: corSituacao(l.situacao), negrito: true });
      obs.push(...l.obs.map((o) => `${g}: ${o}`));
    }
    const l = linhaDe(PIX, d);
    if (!l) cel.push(...Array(6).fill(null));
    else {
      const dif = l.qtd_vendas && l.qtd_creditos ? l.recebido - l.vendido : null;
      const casou = l.pix_conferido;
      cel.push(l.qtd_vendas ? dinheiro(l.vendido) : null, l.qtd_creditos ? dinheiro(l.recebido) : null, dinheiro(dif),
        { v: l.situacao, fundo: corSituacao(l.situacao), negrito: true },
        { v: casou ? l.pix_sem_credito : null, fundo: casou ? (l.pix_sem_credito ? VERMELHO : VERDE) : null },
        { v: casou ? l.pix_sem_venda : null, fundo: casou ? (l.pix_sem_venda ? VERMELHO : VERDE) : null });
      obs.push(...l.obs.map((o) => `PIX: ${o}`));
    }
    cel.push(dinheiro(fora.get(d) ?? null), { v: obs.join(" • "), quebra: true });
    pl.linha(t, cel);
  }
  pl.linha(t, []);
  pl.linha(t, [["Legenda:", null], ["OK", VERDE], ["DIVERGENTE / SEM CRÉDITO / CRÉDITO SEM VENDA", VERMELHO],
    ["Extrato/Vendas não importados", CINZA], ["Taxa provisória", AMARELO]].map(([txt, cor]) => ({ v: txt, fundo: cor, negrito: cor === null, span: cor === null ? 1 : 3 })));
  for (const n of [
    "Cartão: o sistema não informa a bandeira e o banco credita separado por bandeira, por isso a conciliação é pelo TOTAL do grupo (soma das vendas com crédito previsto na data × soma dos créditos do grupo na data).",
    "Desconto real = (vendido − recebido) ÷ vendido. Dif. vs esperado = recebido − vendido × (1 − taxa). PIX: além do total, cada venda é casada 1 a 1 com um PIX de mesmo valor no mesmo dia (ver abas Vendas e Extrato).",
    "'Fora do banco' (Dinheiro, Vale Funcionário, Boleto) é só informativo e aparece na data da venda.",
  ]) pl.linha(t, [{ v: n, span: 16 }]);
  pl.congelar(t, linhasCab, 1);

  // ---------------- Vendas
  const cmp = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
  const tv = pl.novaAba("Vendas", [2.4, 1.8, 1.6, 3.2, 4.2, 3.0, 2.2, 2.2, 2.6, 4.0, 5.5, 5.0, 6.0, 2.4, 4.0, 1.4]);
  pl.tabelaDados(tv, ["Data venda", "Hora", "Nº NF", "Documento", "TpQuitação", "Grupo", "Valor", "Total da venda", "Crédito previsto", "Situação",
    "PIX casado (pagador)", "Vendedor", "Cliente", "Vencimento", "Arquivo", "Linha"],
  [...pags].sort((a, b) => cmp(a.data_venda, b.data_venda) || cmp(a.hora, b.hora) || cmp(a.nf, b.nf) || cmp(a.documento, b.documento))
    .map((p) => [data(p.data_venda), p.hora, p.nf, p.documento, p.tipo, p.grupo, dinheiro(p.valor), dinheiro(p.total_venda), data(p.data_prevista),
      p.situacao, p.credito_ref, p.vendedor, p.cliente, data(p.vencimento), p.arquivo, p.linha]), { colSituacao: 9, corSituacao });
  pl.congelar(tv, 1);

  // ---------------- Extrato
  const te = pl.novaAba("Extrato", [2.4, 4.6, 1.2, 2.6, 3.2, 4.0, 6.5, 2.8, 5.5, 12.0, 5.0, 1.4]);
  pl.tabelaDados(te, ["Data", "Histórico", "C/D", "Valor", "Grupo", "Situação", "Pagador / favorecido / complemento", "Documento",
    "Venda casada / observação", "Detalhe completo", "Arquivo", "Seq."],
  [...lancs].sort((a, b) => cmp(a.data, b.data) || cmp(a.arquivo, b.arquivo) || a.seq - b.seq)
    .map((l) => [data(l.data), l.historico, l.natureza, dinheiro(valorAssinado(l)), l.grupo, l.situacao, contraparte(l), documento(l),
      l.venda_ref || l.revisar, detalhe(l), l.arquivo, l.seq]), { colSituacao: 5, corSituacao });
  pl.congelar(te, 1);

  // ---------------- Ignorados
  const ti = pl.novaAba("Ignorados", [2.4, 4.6, 2.8, 6.5, 2.8, 2.6, 11.0, 6.0, 12.0, 5.0]);
  pl.linha(ti, [{ v: "Créditos do extrato que NÃO são recebimento de venda (transferências, aportes etc.). Linhas REVISAR podem ser PIX de cliente com conta Sicoob — confira.", negrito: true, span: 9 }]);
  const ign = lancs.filter((l) => l.grupo === IGNORADO).sort((a, b) => ((a.situacao !== "REVISAR") - (b.situacao !== "REVISAR")) || cmp(a.data, b.data) || a.seq - b.seq);
  let li = ign.map((l) => [data(l.data), l.historico, dinheiro(l.valor), contraparte(l), documento(l), l.situacao, l.revisar, l.venda_ref, detalhe(l), l.arquivo]);
  if (!li.length) li = [["", "Nenhum crédito ignorado", "", "", "", "", "", "", "", ""]];
  pl.tabelaDados(ti, ["Data", "Histórico", "Valor", "Remetente", "Documento", "Situação", "Observação", "Bate com venda PIX?", "Detalhe completo", "Arquivo"],
    li, { colSituacao: 5, corSituacao, linhaInicial: 1 });
  pl.linha(ti, [{ v: "Total", negrito: true }, null, { v: dinheiro(ign.reduce((s, l) => s + l.valor, 0)), negrito: true }]);
  pl.congelar(ti, 2);

  // ---------------- Avisos
  const ta = pl.novaAba("Avisos", [2.4, 7.5, 26.0]);
  const cores = { ERRO: VERMELHO, "ATENÇÃO": AMARELO, INFO: VERDE };
  pl.linha(ta, ["Nível", "Origem", "Mensagem"].map((h) => ({ v: h, fundo: AZUL, negrito: true })));
  const lista = ordenarAvisos(dp.avisos);
  if (!lista.length) pl.linha(ta, ["INFO", "", "Nenhum aviso"]);
  for (const a of lista) pl.linha(ta, [{ v: a.nivel, fundo: cores[a.nivel] || null, negrito: true }, a.origem, { v: a.mensagem, quebra: true }]);
  pl.filtro(ta, `'Avisos'.A1:'Avisos'.C${lista.length + 1}`);
  pl.congelar(ta, 1);
  return pl.gerar();
}
