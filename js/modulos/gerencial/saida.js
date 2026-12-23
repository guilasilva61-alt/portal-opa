// Painel gerencial — "Relatório gerencial" para imprimir/salvar em PDF (4 folhas A4 em pé: resumo executivo, seções,
// perdas e pessoas, caixa e sócios) e a mesma coisa em planilha .ods (porta de web/gerencial_saida.py).
// Rodapé com a assinatura e a nota "Resultado gerencial — não substitui a contabilidade." LGPD: nada de CPF, endereço ou celular.
import { html, cru } from "../../ui.js";
import * as L from "../../fechamento/leitores.js";
import * as G from "../../gerencial/graficos.js";
import { SEM_SECAO } from "../../fechamento/classificacao.js";
import { Planilha, AMARELO, AZUL, ASSINATURA, dinheiro, pct as pctOds, baixar } from "../../ods.js";
import * as A from "./alertas.js";
import * as gd from "./dados.js";

const NOTA = "Resultado gerencial — não substitui a contabilidade.";
export const TOP = 10;                 // linhas das listas longas na folha impressa (o .ods traz todas)
const rs = (c) => (c === null || c === undefined ? "—" : L.reais(c));
const pctT = (v, casas = 1) => (v === null || v === undefined ? "—" : v.toFixed(casas).replace(".", ",") + "%");
const pct = (v) => pctT(v), pct2 = (v) => pctT(v, 2);
const hm = (m) => (m ? `${Math.floor(m / 60)}:${String(m % 60).padStart(2, "0")}` : "");
const hm0 = (m) => `${Math.floor(m / 60)}:${String(m % 60).padStart(2, "0")}`;
const z = (n) => String(n).padStart(2, "0");
const agoraTxt = (dt) => `${z(dt.getDate())}/${z(dt.getMonth() + 1)}/${dt.getFullYear()} ${z(dt.getHours())}:${z(dt.getMinutes())}`;
const truncar = (s, n) => (s.length <= n ? s : s.slice(0, n - 3).replace(/\s+\S*$/, "") + "...");

export function contexto(f, d, alertas, gerado = new Date()) {
  const t = d.total;
  return { f, p: f.periodo, mes: f.periodo.mes, d, t, alertas, n_alertas: A.resumo(alertas), an: gd.analisePerdas(d), gerado,
    numeros: [["Faturamento", t.vendas, `${d.vendas.projecao.dias_com_venda} dia(s) com venda`], ["Lucro bruto", t.lucro_bruto, `margem bruta ${pctT(t.margem_bruta)}`],
      ["Margem de contribuição", t.mc, `${pctT(t.mc_pct)} da venda`], ["Resultado gerencial", t.resultado, `${pctT(t.resultado_pct)} da venda`],
      ["Perdas e quebras", t.perdas, `${pctT(t.pct_perdas, 2)} da venda`]] };
}

const ESTILO = `@page { size: A4 portrait; margin: 9mm 9mm 8mm; }
* { box-sizing: border-box; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
body { margin: 0; font-family: Calibri, "Segoe UI", Arial, sans-serif; font-size: 8.6pt; color: #111; background: #fff; }
.pagina { width: 192mm; height: 279mm; margin: 0 auto; display: flex; flex-direction: column; overflow: hidden; break-after: page; page-break-after: always; }
.pagina:last-child { break-after: auto; page-break-after: auto; }
.cab { display: flex; align-items: center; gap: 4mm; border-bottom: 2px solid #f07c00; padding-bottom: 1.2mm; margin-bottom: 2mm; }
.cab img { height: 10mm; } .cab h1 { margin: 0; font-size: 14pt; flex: 1; line-height: 1.1; } .cab h1 small { display: block; font-size: 9pt; font-weight: 400; color: #444; }
.cab .meta { text-align: right; font-size: 7.4pt; color: #444; line-height: 1.35; }
.conteudo { flex: 1; } .rodape { border-top: 0.6pt solid #bbb; padding-top: 1mm; display: flex; justify-content: space-between; font-size: 7.2pt; color: #666; } .rodape b { color: #333; }
h2 { font-size: 10.5pt; margin: 2.4mm 0 1mm; display: flex; align-items: center; gap: 1.5mm; } h2::before { content: ""; width: 1.2mm; height: 3.6mm; background: #f07c00; border-radius: .4mm; }
table { border-collapse: collapse; width: 100%; } th, td { border: 0.5pt solid #aaa; padding: .3mm 1.2mm; line-height: 1.18; vertical-align: top; }
thead th { background: #fdebd3; font-size: .92em; text-align: center; } td.num { text-align: right; white-space: nowrap; font-variant-numeric: tabular-nums; }
tr.total td, tr.sub td { font-weight: 700; background: #f3f3f3; } tr.res td { font-weight: 800; background: #222; color: #fff; } tr.grupo td { background: #fff8ef; }
.ruim { color: #c62828; font-weight: 700; } .bom { color: #145a24; font-weight: 700; }
.numeros { display: grid; grid-template-columns: repeat(5, 1fr); gap: 2mm; margin: 1mm 0 2mm; }
.numeros div { border: 0.6pt solid #bbb; border-left: 1.4mm solid #f07c00; border-radius: 1.5mm; padding: 1.2mm 2mm; } .numeros div.neg { border-left-color: #c62828; }
.numeros span { display: block; color: #555; font-size: .92em; } .numeros b { font-size: 12.5pt; display: block; margin: .4mm 0; } .numeros small { color: #555; }
.duas { display: grid; grid-template-columns: 1fr 1fr; gap: 4mm; }
.alerta { border: 0.5pt solid #ddd; border-left: 1.4mm solid #4a90c2; border-radius: 1mm; padding: .6mm 2mm; margin-bottom: 1mm; break-inside: avoid; }
.alerta.alta { border-left-color: #c62828; background: #fff6f6; } .alerta.media { border-left-color: #f07c00; background: #fffaf2; } .alerta b { display: block; } .alerta small { color: #444; }
.nota { color: #555; font-size: .9em; margin: 1mm 0 0; } .linha-info { margin: .6mm 0; }
svg { width: 100%; height: auto; display: block; } svg .ger-grade { stroke: #eee; } svg .ger-ref { stroke: #888; stroke-dasharray: 4 3; }
svg .ger-eixo { font-size: 10px; fill: #555; } svg .ger-quad { font-size: 10px; fill: #aaa; font-style: italic; }
svg .ger-rotulo { font-size: 10.5px; font-weight: 700; fill: #222; paint-order: stroke; stroke: #fff; stroke-width: 3px; }
@media screen { body { background: #eee; font-size: 9.5pt; } .pagina { background: #fff; margin: 6mm auto; padding: 8mm; height: auto; min-height: 297mm; width: 210mm; box-shadow: 0 2px 10px rgba(0,0,0,.2); } }
.barra { background: #222; color: #fff; padding: 8px 12px; display: flex; flex-wrap: wrap; gap: 10px; align-items: center; font-family: "Segoe UI", Arial, sans-serif; font-size: 14px; }
.barra button { font-size: 14px; padding: 5px 12px; border-radius: 6px; border: 0; cursor: pointer; background: #f07c00; color: #fff; font-weight: 700; }
@media print { .barra { display: none; } }`;

export function htmlRelatorio(c, logo) {
  const { d, t, f, p, an } = c, cu = d.custos, k = d.controle, cp = d.comparativos;
  const titulo = `Relatório gerencial — ${p.rotulo()}`;
  const cab = (secao) => cru(html`<div class="cab"><img src="${logo}" alt="OPA"><h1>${titulo}${d.selecao ? ` · ${f.secao}` : ""}<small>${secao}</small></h1>
    <div class="meta">OPA Frigorífico &amp; Hortifruti<br>${f.ativos.length ? cru(html`${f.ativos.join(" · ")}<br>`) : ""}Gerado em ${agoraTxt(c.gerado)}</div></div>`);
  const rod = (n) => cru(html`<div class="rodape"><span><b>${NOTA}</b></span><span>${ASSINATURA} · folha ${n} de 4</span></div>`);
  const graves = c.alertas.filter((a) => a.nivel !== "info"), info = c.alertas.filter((a) => a.nivel === "info");
  const secsGraf = d.selecao ? d.secoes : d.secoes.filter((s) => s.secao !== SEM_SECAO);
  const pe = k.pessoas, fo = cu.folha_det, rc = k.recebimentos, vc = d.vendas.cupons;
  const cv = (v, tipo) => (tipo === "rs" ? rs(v) : pct(v));
  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>${html`${titulo}`}</title><style>${ESTILO}</style></head><body>` + html`
<div class="barra"><button type="button" onclick="window.print()">🖨 Imprimir / Salvar PDF</button></div>
<div class="pagina">${cab("Resumo executivo")}<div class="conteudo">
  <div class="numeros">${c.numeros.map(([nome, valor, obs]) => cru(html`<div class="${valor < 0 ? "neg" : ""}"><span>${nome}</span><b>R$ ${rs(valor)}</b><small>${obs}</small></div>`))}</div>
  <p class="linha-info">Cupons <b>${vc.cupons || "—"}</b> · ticket médio <b>R$ ${rs(vc.ticket)}</b> (${vc.dias} dia(s) com relatório de caixa)${d.vendas.projecao.projecao && !d.vendas.projecao.completo ? cru(html` · projeção do mês <b>R$ ${rs(d.vendas.projecao.projecao)}</b>`) : ""}
    · ponto de equilíbrio <b>${cu.pe !== null ? "R$ " + rs(cu.pe) : "—"}</b> · pessoal ÷ venda <b>${pct(cu.pessoal_venda)}</b> · taxa de cartão <b>${pct2(cu.cartao.taxa)}</b> (${cu.cartao.fonte}).</p>
  <div class="duas"><div><h2>DRE gerencial</h2><table>${d.dre.map(([nome, valor, tipo]) => cru(html`<tr class="${tipo === "subtotal" || tipo === "receita" ? "sub" : tipo === "resultado" ? "res" : ""}"><td>${nome}</td><td class="num">${rs(valor)}</td><td class="num">${t.vendas ? pct((valor / t.vendas) * 100) : ""}</td></tr>`))}</table>
    ${cru(G.svgCascata(G.cascata(d.dre, d.dre_curtos, 640, 230)))}</div>
  <div><h2>Alertas (${c.n_alertas.alta} de atenção · ${c.n_alertas.media} a verificar · ${c.n_alertas.info} informações)</h2>
    ${graves.slice(0, 11).map((a) => cru(html`<div class="alerta ${a.nivel}"><b>${a.titulo}</b>${a.sugestao ? cru(html`<small>${truncar(a.sugestao, 150)}</small>`) : ""}</div>`))}
    ${graves.length > 11 ? cru(html`<p class="nota">+ ${graves.length - 11} alerta(s) — lista completa na planilha .ods.</p>`) : ""}
    ${!graves.length ? cru("<p>✓ Nenhum alerta de atenção ou para verificar.</p>") : ""}
    ${info.length ? cru(html`<p class="nota">Informações: ${info.map((a) => a.titulo).join(" · ")}.</p>`) : ""}
    ${d.metas_status.length ? cru(html`<p class="linha-info"><b>Metas:</b> ${d.metas_status.filter((m) => m.ok).length} de ${d.metas_status.length} atingidas.</p>`) : ""}
    <h2>Comparativos</h2><table><thead><tr><th></th><th>${p.rotulo()}</th><th>${cp.mes_anterior.rotulo}</th><th>${cp.ano_anterior.rotulo}</th></tr></thead>
      ${[["vendas", "Vendas", "rs"], ["lucro_bruto", "Lucro bruto", "rs"], ["margem", "Margem bruta", "pct"], ["mc", "Margem de contribuição", "rs"], ["resultado", "Resultado", "rs"]].map(([kk, nome, tipo]) =>
        cru(html`<tr><td>${nome}</td><td class="num">${cv(cp.atual[kk], tipo)}</td>${[cp.mes_anterior, cp.ano_anterior].map((o) => { if (!o.valores) return cru('<td class="num">sem dados</td>');
          const x = o.variacao[kk]; return cru(html`<td class="num">${cv(o.valores[kk], tipo)} ${x !== null ? cru(html`<small class="${x >= 0 ? "bom" : "ruim"}">${x > 0 ? "+" : ""}${pct(x)}</small>`) : ""}</td>`); })}</tr>`))}</table></div></div>
  ${d.parcial ? cru('<p class="nota">Filtro de fornecedor: folha, despesas e cartão não entram.</p>') : ""}
  ${cu.proporcional && !d.parcial ? cru(html`<p class="nota">Período menor que o mês: despesas e folha proporcionais aos dias (${p.nDias} dia(s)).</p>`) : ""}
  <p class="nota">Margem de contribuição = lucro bruto − perdas − folha do setor − despesas variáveis − taxas de cartão. Resultado = margem de contribuição − folha geral − despesas fixas. Ponto de equilíbrio = custos fixos ÷ margem de contribuição %.</p>
</div>${rod(1)}</div>

<div class="pagina">${cab("Seções")}<div class="conteudo"><table><thead><tr><th>Seção</th><th>Vendas</th><th>%</th><th>Margem bruta</th><th>Perdas</th><th>Folha do setor</th><th>Desp. var. + cartão</th>
  <th>Margem de contribuição</th><th>MC %</th><th>Folha geral + fixas</th><th>Resultado</th><th>Compras ÷ vendas</th></tr></thead><tbody>
  ${d.secoes.map((s) => cru(html`<tr class="${s.grupo.length ? "grupo" : ""}"><td><b>${s.secao}</b></td><td class="num">${rs(s.vendas)}</td><td class="num">${pct(s.pct_vendas)}</td><td class="num">${pct(s.margem_bruta)}</td>
    <td class="num">${rs(s.perdas)}</td><td class="num">${rs(s.folha)}</td><td class="num">${rs(s.desp_variaveis + s.cartao)}</td><td class="num"><b>${rs(s.mc)}</b></td><td class="num"><b>${pct(s.mc_pct)}</b></td>
    <td class="num">${rs(s.folha_geral + s.desp_fixas)}</td><td class="num ${s.resultado < 0 ? "ruim" : ""}">${rs(s.resultado)}</td><td class="num ${s.vendas && s.compras > s.vendas ? "ruim" : ""}">${s.vendas ? pct((s.compras / s.vendas) * 100) : "—"}</td></tr>`))}</tbody>
  <tfoot><tr class="total"><td>${d.selecao ? "TOTAL" : "LOJA"}</td><td class="num">${rs(t.vendas)}</td><td class="num">${pct(t.pct_vendas)}</td><td class="num">${pct(t.margem_bruta)}</td><td class="num">${rs(t.perdas)}</td>
    <td class="num">${rs(t.folha)}</td><td class="num">${rs(t.desp_variaveis + t.cartao)}</td><td class="num">${rs(t.mc)}</td><td class="num">${pct(t.mc_pct)}</td><td class="num">${rs(t.folha_geral + t.desp_fixas)}</td>
    <td class="num">${rs(t.resultado)}</td><td class="num">${t.vendas ? pct((t.compras / t.vendas) * 100) : ""}</td></tr></tfoot></table>
  <h2>Margem bruta × participação nas vendas</h2>${cru(G.svgDispersao(G.dispersao(secsGraf, t.margem_bruta, "margem_bruta", 640, 340)))}
  <p class="nota">Bolha = seção (tamanho = venda). Linha horizontal = margem da loja; vertical = participação média. Verde: vende muito com margem acima da loja · laranja: vende muito com margem abaixo · azul: vende pouco com margem boa · vermelho: vende pouco e margem baixa.</p>
  <h2>Curva ABC</h2><table><thead><tr><th>Classe</th><th>Por venda</th><th>Por lucro</th></tr></thead>
    ${["A", "B", "C"].map((cl) => { const a = d.abc_venda.resumo[cl], b = d.abc_lucro.resumo[cl];
      return cru(html`<tr><td><b>${cl}</b></td><td>${a.produtos} produtos (${pct(a.pct_produtos)}) = ${pct(a.pct_valor)} da venda</td><td>${b.produtos} produtos (${pct(b.pct_produtos)}) = ${pct(b.pct_valor)} do lucro</td></tr>`); })}
    ${d.abc_lucro.negativos.length ? cru(html`<tr><td>Prejuízo</td><td></td><td class="ruim">${d.abc_lucro.negativos.length} produto(s) vendido(s) abaixo do custo</td></tr>`) : ""}</table>
</div>${rod(2)}</div>

<div class="pagina">${cab("Perdas e pessoas")}<div class="conteudo">
  <h2>Perdas e quebras — R$ ${rs(an.total)} (${pct2(an.pct_venda)} da venda, ${an.lista.length} lançamento(s))</h2>
  ${an.lista.length ? cru(html`<div class="duas"><table><thead><tr><th>Seção</th><th>Perdas</th><th>% da venda</th><th>Meta (máx.)</th></tr></thead>
      ${an.secoes.map((s) => cru(html`<tr><td>${s.secao}</td><td class="num">${rs(s.valor)}</td><td class="num">${s.pct !== null ? pct2(s.pct) : "—"}</td><td class="num ${s.ok === false ? "ruim" : ""}">${s.meta !== null ? `${pct2(s.meta)} ${s.ok ? "✓" : "✗"}` : "—"}</td></tr>`))}</table>
    <table><thead><tr><th>Motivo</th><th>Perdas</th><th>%</th></tr></thead>${an.motivos.map(([m, v]) => cru(html`<tr><td>${m}</td><td class="num">${rs(v)}</td><td class="num">${pct((v / an.total) * 100)}</td></tr>`))}</table></div>
    <h2>Produtos que mais perderam</h2><table><thead><tr><th>Produto</th><th>Seção</th><th>Qtd</th><th>Vezes</th><th>Valor</th></tr></thead>
      ${an.produtos.slice(0, TOP).map((x) => cru(html`<tr><td>${x.codigo} — ${x.descricao}</td><td>${x.secao}</td><td class="num">${String(x.qtd).replace(".", ",")}</td><td class="num">${x.vezes}</td><td class="num">${rs(x.valor)}</td></tr>`))}</table>`)
    : cru("<p>Nenhuma perda lançada no período.</p>")}
  <h2>Pessoas — folha + gratificações R$ ${rs(cu.folha)} (${pct(cu.pessoal_venda)} da venda)</h2>
  <p class="linha-info">Faltas <b>${pe.faltas_dias}</b> dia(s) (${pe.faltas_injustificadas} injustificadas, ${pe.pessoas_com_falta} pessoa(s)) · atestados <b>${pe.atestado_dias}</b> dia(s) ·
    horas extras <b>${hm0(pe.horas_extras_min)}</b> · atrasos <b>${pe.atrasos}</b> · vales de funcionário a descontar <b>R$ ${rs(k.vales.funcionarios)}</b></p>
  <div class="duas"><div>${fo.total ? cru(html`<table><thead><tr><th>Seção</th><th>Folha do setor</th><th>Folha geral rateada</th><th>÷ venda</th></tr></thead>
      ${d.secoes.filter((s) => s.folha || s.folha_geral).map((s) => cru(html`<tr><td>${s.secao}</td><td class="num">${rs(s.folha)}</td><td class="num">${rs(s.folha_geral)}</td><td class="num">${s.vendas ? pct(((s.folha + s.folha_geral) / s.vendas) * 100) : "—"}</td></tr>`))}</table>`)
      : cru("<p>Folha do período não lançada.</p>")}</div>
    <div>${pe.por_funcionario.length ? cru(html`<table><thead><tr><th>Funcionário</th><th>Faltas</th><th>Atest.</th><th>H. extras</th><th>Atrasos</th></tr></thead>
      ${pe.por_funcionario.slice(0, TOP + 4).map((x) => cru(html`<tr><td>${x.nome}</td><td class="num">${x.faltas || ""}</td><td class="num">${x.atestado || ""}</td><td class="num">${hm(x.he_min)}</td><td class="num">${x.atrasos || ""}</td></tr>`))}</table>`)
      : cru("<p>Nenhuma falta, atestado, hora extra ou atraso lançado.</p>")}</div></div>
</div>${rod(3)}</div>

<div class="pagina">${cab("Caixa e recebimentos")}<div class="conteudo">
  <p class="linha-info">Cupons <b>${vc.cupons || "—"}</b> · ticket médio <b>R$ ${rs(vc.ticket)}</b> · ${vc.dias} dia(s) com relatório de caixa · taxa efetiva de cartão <b>${pct2(cu.cartao.taxa)}</b>
    (R$ ${rs(cu.cartao.custo)} sobre R$ ${rs(cu.cartao.vendido)}, ${cu.cartao.fonte}).</p>
  <div class="duas"><div><h2>Formas de recebimento</h2>
    ${rc.grupos.length ? cru(html`<table><thead><tr><th>Forma</th><th>Valor</th><th>%</th></tr></thead>${rc.grupos.map((g) => cru(html`<tr><td>${g.grupo}</td><td class="num">${rs(g.valor)}</td><td class="num">${pct(g.pct)}</td></tr>`))}
      <tr class="total"><td>Total</td><td class="num">${rs(rc.total)}</td><td></td></tr></table>`) : cru("<p>Sem relatório de vendas do caixa no período.</p>")}
    <h2>Vendas por hora</h2>${vc.por_hora.length ? cru(html`<table><thead><tr><th>Hora</th><th>Vendido</th><th>Cupons</th></tr></thead>${vc.por_hora.map((x) => cru(html`<tr><td>${x.hora}h</td><td class="num">${rs(x.total)}</td><td class="num">${x.cupons}</td></tr>`))}</table>`) : ""}</div>
  <div><h2>Vendas por operadora</h2>${rc.operadoras.length ? cru(html`<table><thead><tr><th>Operadora</th><th>Cupons</th><th>Vendido</th><th>Ticket</th></tr></thead>
      ${rc.operadoras.slice(0, TOP + 4).map((o) => cru(html`<tr><td>${o.operadora}</td><td class="num">${o.cupons}</td><td class="num">${rs(o.total)}</td><td class="num">${rs(o.ticket)}</td></tr>`))}</table>`) : ""}
    <h2>Diferenças de caixa (fechamentos FECHADOS)</h2>${k.caixa.operadoras.length ? cru(html`<table><thead><tr><th>Operadora</th><th>Fech.</th><th>Faltas</th><th>Sobras</th><th>Diferença</th></tr></thead>
      ${k.caixa.operadoras.map((o) => cru(html`<tr><td>${o.nomes.join(", ")}</td><td class="num">${o.fechamentos}</td><td class="num">${o.faltas}</td><td class="num">${o.sobras}</td><td class="num ${o.diferenca < 0 ? "ruim" : ""}">${rs(o.diferenca)}</td></tr>`))}
      <tr class="total"><td>Total</td><td></td><td></td><td></td><td class="num">${rs(k.caixa.total)}</td></tr></table>`) : cru("<p>Nenhum fechamento de caixa FECHADO no período.</p>")}
    ${k.caixa.abertos ? cru(html`<p class="nota ruim">${k.caixa.abertos} fechamento(s) ainda aberto(s).</p>`) : ""}
    <h2>Sócios</h2><table><thead><tr><th>Sócio</th><th>Consumo na loja</th><th>Retiradas</th><th>Entradas</th></tr></thead>
      ${k.socios.socios.length ? k.socios.socios.map((s) => cru(html`<tr><td>${s.socio}</td><td class="num">${rs(s.consumo)}</td><td class="num">${rs(s.retiradas)}</td><td class="num">${rs(s.entradas)}</td></tr>`)) : cru('<tr><td colspan="4">Nenhuma movimentação dos sócios no período.</td></tr>')}</table>
    <p class="nota">Consumo e retiradas dos sócios não entram no resultado gerencial.</p></div></div>
</div>${rod(4)}</div>` + "</body></html>";
}

export function abrirRelatorio(c) {
  const w = window.open("", "_blank");
  if (!w) throw new Error("O navegador bloqueou a janela do relatório: permita janelas deste site.");
  w.document.open(); w.document.write(htmlRelatorio(c, new URL("img/logo-opa.png", location.href).href)); w.document.close();
}

// ------------------------------------------------------------- .ods

const r = (c) => dinheiro(c), p_ = (v) => pctOds(v);
export function gerarOds(c) {
  const { d, t, f, p } = c, pl = new Planilha({ umaPagina: false });
  const titulo = `Relatório gerencial — ${p.rotulo()}` + (d.selecao ? ` · ${f.secao}` : "");
  const sub = (f.ativos.length ? f.ativos.join(" · ") + " · " : "") + `gerado em ${agoraTxt(c.gerado)}`;
  const topo = (tab, span) => { pl.linha(tab, [{ v: titulo, negrito: true, tamanho: "14pt", span }]); pl.linha(tab, [{ v: sub, span }]); pl.linha(tab, [{ v: NOTA, span, negrito: true }]); pl.linha(tab, []); };
  const cabec = (tab, nomes) => pl.linha(tab, nomes.map((h) => ({ v: h, fundo: AZUL, negrito: true, centro: true })));
  // ---- Resumo
  let tab = pl.novaAba("Resumo", [7.5, 3.6, 2.6, 6.0]);
  topo(tab, 4);
  pl.linha(tab, [{ v: "5 números do período", negrito: true, span: 4 }]);
  for (const [nome, valor, obs] of c.numeros) pl.linha(tab, [{ v: nome, negrito: true }, { v: r(valor), negrito: true }, null, obs]);
  pl.linha(tab, []);
  cabec(tab, ["DRE gerencial", "R$", "% da venda", ""]);
  for (const [nome, valor, tipo] of d.dre) { const dest = ["subtotal", "resultado", "receita"].includes(tipo); pl.linha(tab, [{ v: nome, negrito: dest }, { v: r(valor), negrito: dest }, p_(t.vendas ? (valor / t.vendas) * 100 : null), null]); }
  const cu = d.custos;
  pl.linha(tab, []);
  for (const [nome, v, obs] of [["Custo de pessoal ÷ venda", p_(cu.pessoal_venda), `folha R$ ${rs(cu.folha)}`], ["Taxa efetiva de cartão", p_(cu.cartao.taxa), cu.cartao.fonte],
    ["Despesas ÷ venda", p_(cu.despesas_venda), `fixas R$ ${rs(cu.fixas)} · variáveis R$ ${rs(cu.variaveis)}`], ["Ponto de equilíbrio (R$)", r(cu.pe), "custos fixos ÷ margem de contribuição %"],
    ["Cupons", d.vendas.cupons.cupons, `ticket médio R$ ${rs(d.vendas.cupons.ticket)}`]]) pl.linha(tab, [nome, v, null, obs]);
  const st = d.metas_status;
  if (st.length) {
    pl.linha(tab, []);
    pl.linha(tab, [{ v: `Metas: ${st.filter((m) => m.ok).length} de ${st.length} atingidas`, negrito: true, span: 4 }]);
    for (const m of st) if (!m.ok) pl.linha(tab, [{ v: `${m.meta} — ${m.secao || "loja"}`, fundo: AMARELO }, m.tipo === "R$" ? r(m.valor) : p_(m.valor), m.tipo === "R$" ? r(m.alvo) : p_(m.alvo), "não atingida"]);
  }
  pl.linha(tab, []);
  pl.linha(tab, [{ v: ASSINATURA, span: 4 }]);
  // ---- Alertas
  tab = pl.novaAba("Alertas", [3.0, 2.6, 12.0, 10.0, 14.0]);
  pl.tabelaDados(tab, ["Nível", "Grupo", "Alerta", "Detalhe", "O que fazer"], c.alertas.map((a) => [[...a.rotulo].slice(2).join(""), a.grupo, a.titulo, a.detalhe, a.sugestao]));
  pl.congelar(tab, 1, 0);
  // ---- Seções
  tab = pl.novaAba("Seções", [5.2, 3.2, 2.2, 2.4, 3.0, 2.2, 3.0, 3.0, 3.2, 2.2, 3.2, 3.2, 3.2, 2.4]);
  pl.tabelaDados(tab, ["Seção", "Vendas (R$)", "% vendas", "Margem bruta", "Perdas (R$)", "% perda", "Folha do setor (R$)", "Desp. variáveis + cartão (R$)", "Margem de contribuição (R$)", "MC %",
    "Folha geral + desp. fixas (R$)", "Resultado (R$)", "Compras (R$)", "Compras ÷ vendas"], [...d.secoes, t].map((s) => [s !== t ? s.secao : !d.selecao ? "LOJA" : `TOTAL — ${s.secao}`, r(s.vendas),
    p_(s.pct_vendas), p_(s.margem_bruta), r(s.perdas), p_(s.pct_perdas), r(s.folha), r(s.desp_variaveis + s.cartao), r(s.mc), p_(s.mc_pct), r(s.folha_geral + s.desp_fixas), r(s.resultado), r(s.compras),
    p_(s.vendas ? (s.compras / s.vendas) * 100 : null)]));
  pl.congelar(tab, 1, 1);
  // ---- Perdas
  tab = pl.novaAba("Perdas", [2.6, 1.8, 8.0, 4.4, 2.0, 2.6, 2.8, 5.0, 4.0]);
  pl.tabelaDados(tab, ["Data", "Código", "Produto", "Seção", "Qtd", "Custo un. (R$)", "Valor (R$)", "Motivo", "Responsável"],
    c.an.lista.map((x) => [x.data, x.codigo, x.descricao, x.secao, Number(x.qtd), r(x.custo_unit), r(x.valor), x.motivo, x.responsavel]));
  pl.congelar(tab, 1, 0);
  // ---- Pessoas
  const k = d.controle, pe = k.pessoas;
  tab = pl.novaAba("Pessoas", [6.0, 4.0, 2.4, 2.4, 2.6, 2.6]);
  pl.linha(tab, [{ v: `Folha + gratificações: R$ ${rs(cu.folha)} · ${pctT(cu.pessoal_venda)} da venda`, negrito: true, span: 6 }]);
  pl.linha(tab, [{ v: `Faltas ${pe.faltas_dias} dia(s) · atestados ${pe.atestado_dias} dia(s) · horas extras ${hm(pe.horas_extras_min)} · atrasos ${pe.atrasos} · vales a descontar R$ ${rs(k.vales.funcionarios)}`, span: 6 }]);
  pl.linha(tab, []);
  pl.tabelaDados(tab, ["Funcionário", "Setor", "Faltas (dias)", "Atestado (dias)", "Horas extras", "Atrasos"], pe.por_funcionario.map((x) => [x.nome, x.setor, x.faltas, x.atestado, hm(x.he_min), x.atrasos]), { linhaInicial: 3 });
  // ---- Caixa
  const rc = k.recebimentos, vc = d.vendas.cupons;
  tab = pl.novaAba("Caixa", [6.0, 3.4, 3.0, 3.0, 3.4]);
  pl.linha(tab, [{ v: `Cupons ${vc.cupons} · ticket médio R$ ${rs(vc.ticket)} · ${vc.dias} dia(s) com relatório · diferença de caixa R$ ${rs(k.caixa.total)} · ${k.caixa.abertos} fechamento(s) aberto(s)`, negrito: true, span: 5 }]);
  pl.linha(tab, []);
  cabec(tab, ["Forma de recebimento", "Valor (R$)", "%"]);
  for (const g of rc.grupos) pl.linha(tab, [g.grupo, r(g.valor), p_(g.pct)]);
  pl.linha(tab, []);
  cabec(tab, ["Operadora", "Fechamentos", "Com falta", "Com sobra", "Diferença (R$)"]);
  for (const o of k.caixa.operadoras) pl.linha(tab, [o.nomes.join(", "), o.fechamentos, o.faltas, o.sobras, r(o.diferenca)]);
  pl.linha(tab, []);
  cabec(tab, ["Sócio", "Consumo (R$)", "Retiradas (R$)", "Entradas (R$)"]);
  for (const s of k.socios.socios) pl.linha(tab, [s.socio, r(s.consumo), r(s.retiradas), r(s.entradas)]);
  // ---- Curva ABC
  tab = pl.novaAba("Curva ABC", [1.4, 1.8, 9.0, 4.4, 3.2, 2.2, 2.4]);
  pl.tabelaDados(tab, ["Classe", "Código", "Produto", "Seção", "Venda (R$)", "%", "Acumulado"], d.abc_venda.linhas.map((x) => [x.classe, x.codigo, x.descricao, x.secao, r(x.valor), p_(x.pct), p_(x.acumulado)]));
  pl.congelar(tab, 1, 0);
  return pl.gerar();
}
export const nomeOds = (p) => `relatorio_gerencial_${p.ini}_${p.fim}.ods`;
export function baixarOds(c) { baixar(gerarOds(c), nomeOds(c.p)); }
