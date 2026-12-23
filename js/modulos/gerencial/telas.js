// Painel gerencial — telas (porta de web/gerencial.py + templates/gerencial/*). Abas com filtros globais, curva ABC,
// detalhe de vendas/compras e os lançamentos do painel: perdas (com foto e planilha), despesas, folha por seção e metas.
import { rota, ir } from "../../main.js";
import { html, cru, avisar, avisarDepois, acao, confirmar, $, $$ } from "../../ui.js";
import * as sessao from "../../sessao.js";
import { hojeIso } from "../../util.js";
import * as L from "../../fechamento/leitores.js";
import * as I from "../../gerencial/calculos.js";
import * as G from "../../gerencial/graficos.js";
import { SEM_SECAO, normalizar } from "../../fechamento/classificacao.js";
import * as fd from "../fechamento/dados.js";
import * as d from "./dados.js";
import * as A from "./alertas.js";
import * as S from "./saida.js";

export const NOTA = "Resultado gerencial — não substitui a contabilidade.";
const rs = (c) => (c === null || c === undefined ? "—" : L.reais(c));
const pct = (v) => (v === null || v === undefined ? "—" : v.toFixed(1).replace(".", ",") + "%");
const pct2 = (v) => (v === null || v === undefined ? "—" : v.toFixed(2).replace(".", ",") + "%");
const dataBr = (iso) => (iso ? `${String(iso).slice(8, 10)}/${String(iso).slice(5, 7)}/${String(iso).slice(0, 4)}` : "");
const mesTxt = (m) => fd.mesTxt(m);
const qs = (o) => new URLSearchParams(Object.entries(o).filter(([, v]) => v !== "" && v !== null && v !== undefined)).toString();
const hm = (m) => `${Math.floor(m / 60)}:${String(m % 60).padStart(2, "0")}`;
const qtdTxt = (q) => String(q).replace(".", ",");
const mesValido = (m) => (/^\d{4}-(0[1-9]|1[0-2])$/.test(m || "") ? m : hojeIso().slice(0, 7));
const nota = (htmlPronto) => cru(`<p class="nota" style="text-align:left">${htmlPronto}</p>`);   // recebe HTML já montado (html`…`)
const XLSX = () => window.XLSX;

export const ABAS = { visao: "📊 Visão geral", secoes: "🧺 Seções", perdas: "🗑 Perdas", pessoas: "👥 Pessoas", caixa: "💳 Caixa e recebimentos", socios: "🤝 Sócios", alertas: "🚨 Alertas" };
const destinoAba = (k) => (k === "visao" ? "" : `painel/${k}`);

/** Endereço com os mesmos filtros (trocando alguns): todo número leva ao detalhe do mesmo recorte. */
export function fazerLink(f, separar) {
  return (destino, trocar = {}) => {
    const a = f.args(trocar);
    if (separar && !("horti" in trocar)) a.horti = "separado";
    const q = qs(a);
    return `#/gerencial${destino ? "/" + destino : ""}${q ? "?" + q : ""}`;
  };
}

function cabecalho({ aba = "", lancar = "", mes, link = null, n = null }) {
  const dest = (k) => (link ? link(destinoAba(k)) : `#/gerencial${k === "visao" ? "" : "/painel/" + k}?mes=${mes}`);
  const graves = n ? n.alta + n.media : 0;
  const l = (k, rot) => cru(html`<a href="#/gerencial/${k}?mes=${mes}" class="${lancar === k ? "ativo" : ""}">${rot}</a>`);
  return cru(html`<nav class="submenu ger-abas nao-imprimir">${Object.entries(ABAS).map(([k, nome]) => cru(html`<a href="${dest(k)}" class="${aba === k ? "ativo" : ""}">${nome}${k === "alertas" && graves ? cru(html` <span class="ger-badge">${graves}</span>`) : ""}</a>`))}</nav>
    <nav class="ger-lancar nao-imprimir"><span>Lançar:</span>${l("perdas", "perdas e quebras")}${l("despesas", "despesas")}${l("folha", "folha por seção")}${l("metas", "metas")}</nav>
    <div class="ger-faixa">🔒 Painel gerencial — só para quem tem acesso a este painel. ${NOTA}</div>`);
}

function formFiltros(f, p, opcoes, { separar, por = null } = {}) {
  const op = (lista, atual) => lista.map((x) => cru(html`<option ${x === atual ? "selected" : ""}>${x}</option>`));
  return cru(html`<form class="ger-filtros nao-imprimir" id="ger-filtros">
    <label>Período <select name="periodo">${Object.entries(I.TIPOS).map(([k, nome]) => cru(html`<option value="${k}" ${p.tipo === k ? "selected" : ""}>${nome}</option>`))}</select></label>
    <label data-p="mes">Mês <input type="month" name="mes" value="${p.mes}"></label>
    <label data-p="dia semana">Dia <input type="date" name="dia" value="${p.ini}"></label>
    <label data-p="intervalo">De <input type="date" name="ini" value="${p.ini}"></label>
    <label data-p="intervalo">Até <input type="date" name="fim" value="${p.fim}"></label>
    <label>Empresa <select name="empresa"><option value="">todas</option>${op(opcoes.empresas, f.empresa)}</select></label>
    <label>Seção <select name="secao"><option value="">loja toda</option>${op(opcoes.secoes, f.secao)}</select></label>
    <label>Fornecedor <input name="fornecedor" value="${f.fornecedor}" list="ger-fornecedores" placeholder="todos" size="16"></label>
    <datalist id="ger-fornecedores">${opcoes.fornecedores.map((x) => cru(html`<option value="${x}">`))}</datalist>
    <label>Operadora <select name="operadora"><option value="">todas</option>${op(opcoes.operadoras, f.operadora)}</select></label>
    <label class="ger-check"><input type="checkbox" name="fechados" value="1" ${f.soFechados ? "checked" : ""}> só dados fechados</label>
    <label class="ger-check"><input type="checkbox" name="comparar" value="1" ${f.comparar ? "checked" : ""}> comparar com período anterior</label>
    ${separar ? cru('<input type="hidden" name="horti" value="separado">') : ""}${por ? cru(html`<input type="hidden" name="por" value="${por}">`) : ""}
    <button class="botao-pequeno destaque" type="submit">Aplicar</button> <a class="botao-pequeno" href="#" id="ger-limpar">limpar</a></form>`);
}
function ligarFiltros(tela, caminho) {
  const fm = $("#ger-filtros", tela);
  if (!fm) return;
  const mostrar = () => $$("[data-p]", fm).forEach((el) => { const ok = el.dataset.p.split(" ").includes(fm.periodo.value); el.style.display = ok ? "" : "none"; el.querySelector("input").disabled = !ok; });
  fm.periodo.onchange = mostrar; mostrar();
  fm.onsubmit = (ev) => {
    ev.preventDefault();
    const o = {};
    for (const [k, v] of new FormData(fm)) if (String(v).trim()) o[k] = String(v).trim();
    ir(`${caminho}?${qs(o)}`);
  };
  $("#ger-limpar", tela).onclick = (ev) => { ev.preventDefault(); ir(caminho); };
}
const varTxt = (v, inverso = false) => (v === null || v === undefined ? cru('<span class="nota">—</span>')
  : cru(html`<span class="${(inverso ? v > 0 : v <= 0) ? "ger-ruim" : "ger-bom"}">${v > 0 ? "+" : ""}${pct(v)}</span>`));

// ------------------------------------------------------------- painel (abas)

async function painel(tela, aba, q) {
  const f = I.Filtros.deArgs(q, hojeIso()), p = f.periodo, separar = q.horti === "separado";
  const [dd, opcoes] = await Promise.all([d.dados(f, !separar), d.opcoesFiltros(p)]);
  const link = fazerLink(f, separar), caminho = `gerencial${destinoAba(aba) ? "/" + destinoAba(aba) : ""}`;
  let alertas = [], n = null, an = null;
  if (dd) { alertas = await A.alertas(dd, link); n = A.resumo(alertas); if (aba === "perdas") an = d.analisePerdas(dd); }
  const topo = html`${cabecalho({ aba, mes: p.mes, link, n })}
    <h1>${ABAS[aba]} — ${p.rotulo()}${dd && dd.selecao ? ` · ${f.secao}` : ""}</h1>${formFiltros(f, p, opcoes, { separar })}
    ${dd ? cru(html`<p class="ger-saidas nao-imprimir"><button type="button" class="botao-pequeno destaque" id="ger-relatorio">🖨 Relatório gerencial (imprimir / PDF)</button>
      <button type="button" class="botao-pequeno" id="ger-ods">⬇ Planilha .ods</button></p>`) : ""}
    ${f.ativos.length ? cru(html`<p class="ger-ativos">Filtros: ${f.ativos.map((a) => cru(html`<span>${a}</span>`))}</p>`) : ""}`;
  if (!dd) {
    const perdas = await d.perdas(p.ini, p.fim), desp = [];
    for (const m of p.meses()) desp.push(...(await d.despesas(m)));
    tela.innerHTML = html`${cru(topo)}<div class="flash flash-aviso">As saídas de ${p.rotulo()} ainda não foram importadas no <a href="#/fechamento">Fechamento do mês</a>:
      sem elas não há indicadores. Lançamentos do período: perdas R$ ${rs(perdas.reduce((a, x) => a + x.valor, 0))} (${perdas.length}), despesas R$ ${rs(desp.reduce((a, x) => a + x.valor, 0))} (${desp.length}).</div>`;
    ligarFiltros(tela, caminho);
    return;
  }
  const avisos = html`${dd.parcial ? cru(`<div class="flash flash-aviso">Filtro de fornecedor: só os produtos que ele vende para a loja (vendas, custo, perdas e compras dele).
      Folha, despesas e taxas de cartão não entram — a “margem de contribuição” aqui é lucro bruto − perdas.</div>`) : ""}
    ${dd.custos.proporcional && !dd.parcial ? nota(`Período menor que o mês: despesas e folha entram proporcionais aos dias (${p.nDias} dia(s)).`) : ""}
    ${f.soFechados ? nota(`Só dados fechados: vendas e caixa só dos ${dd.controle.dias_fechados.size} dia(s) com todos os caixas FECHADOS.`) : ""}`;
  const ctx = { f, p, d: dd, link, separar, alertas, n, an, q };
  tela.innerHTML = html`${cru(topo)}${cru(avisos)}${cru(ABAS_HTML[aba](ctx))}`;
  ligarFiltros(tela, caminho);
  const ctxSaida = async () => S.contexto(f, dd, alertas);
  $("#ger-relatorio", tela).onclick = (ev) => acao(ev.currentTarget, async () => S.abrirRelatorio(await ctxSaida()));
  $("#ger-ods", tela).onclick = (ev) => acao(ev.currentTarget, async () => S.baixarOds(await ctxSaida()));
}

const ABAS_HTML = {
  visao({ f, p, d: dd, link, separar, alertas, n }) {
    const t = dd.total, v = dd.vendas, c = dd.custos, pj = v.projecao, cp = dd.comparativos;
    const ant = f.comparar && cp.mes_anterior.variacao ? cp.mes_anterior.variacao : null;
    const mes = p.mes, despLink = `#/gerencial/despesas?mes=${mes}`;
    const destDre = ["vendas", "vendas", "vendas", "perdas", "pessoas", "despesas", "caixa", "secoes", "pessoas", "despesas", "secoes"];
    const destino = (k) => (k === "vendas" ? link("detalhe/vendas") : k === "despesas" ? despLink : link(`painel/${k}`));
    const graves = alertas.filter((a) => a.nivel !== "info");
    const k = dd.controle, falhas = dd.metas_status.filter((m) => !m.ok);
    const cv = (val, tipo) => (tipo === "rs" ? rs(val) : pct(val));
    return html`<div class="ger-cartoes">
      <a class="ger-cartao" href="${link("detalhe/vendas")}"><span>Faturamento</span><b>R$ ${rs(t.vendas)}</b>
        <small>${pj.dias_com_venda} dia(s) com venda${pj.projecao && !pj.completo ? ` · projeção R$ ${rs(pj.projecao)}` : ""}
        ${ant ? cru(html` · ${varTxt(ant.vendas)} vs ${cp.mes_anterior.rotulo}${cp.mes_anterior.parcial ? ` (parcial: ${cp.mes_anterior.valores.dias} dia(s))` : ""}`) : ""}</small></a>
      <a class="ger-cartao" href="${link("detalhe/vendas")}"><span>Lucro bruto</span><b>R$ ${rs(t.lucro_bruto)}</b><small>margem ${pct(t.margem_bruta)}${ant ? cru(html` · ${varTxt(ant.lucro_bruto)}`) : ""}</small></a>
      <a class="ger-cartao" href="${link("painel/secoes")}"><span>Margem de contribuição</span><b>R$ ${rs(t.mc)}</b><small>${pct(t.mc_pct)} da venda${ant ? cru(html` · ${varTxt(ant.mc)}`) : ""}</small></a>
      <a class="ger-cartao ${t.resultado < 0 ? "ger-alerta" : ""}" href="${link("painel/secoes")}"><span>Resultado gerencial</span><b>R$ ${rs(t.resultado)}</b><small>${pct(t.resultado_pct)} da venda${ant ? cru(html` · ${varTxt(ant.resultado)}`) : ""}</small></a>
      <a class="ger-cartao" href="${link("painel/caixa")}"><span>Cupons · ticket médio${v.cupons_da_loja ? " (loja toda)" : ""}</span><b>${v.cupons.cupons || "—"} · R$ ${rs(v.cupons.ticket)}</b>
        <small>${v.cupons.dias} dia(s) com relatório de caixa${v.cupons.cupons_dia ? ` · ${v.cupons.cupons_dia} cupons/dia` : ""}</small></a>
      <a class="ger-cartao" href="${despLink}"><span>Ponto de equilíbrio</span><b>${c.pe !== null ? "R$ " + rs(c.pe) : "—"}</b><small>custos fixos R$ ${rs(c.custos_fixos)} ÷ MC ${pct(c.mc_pct)}</small></a>
    </div>
    ${graves.length ? cru(html`<div class="ger-alertas-resumo"><b><a href="${link("painel/alertas")}">🚨 ${graves.length} alerta(s)</a></b>${n.alta ? ` · ${n.alta} de atenção` : ""}
      <ul>${graves.slice(0, 5).map((a) => cru(html`<li class="ger-nivel-${a.nivel}">${a.link ? cru(html`<a href="${a.link}">${a.titulo}</a>`) : a.titulo}</li>`))}</ul>
      ${graves.length > 5 ? cru(html`<a href="${link("painel/alertas")}">ver todos os ${alertas.length}</a>`) : ""}</div>`) : ""}
    <div class="ger-duas"><section><h2>DRE gerencial</h2>${cru(G.svgCascata(G.cascata(dd.dre, dd.dre_curtos)))}
      <table class="tabela ger-dre">${dd.dre.map(([nome, valor, tipo], i) => cru(html`<tr class="ger-dre-${tipo}"><td><a href="${destino(destDre[i])}">${nome}</a></td><td class="num">${rs(valor)}</td>
        <td class="num nota">${t.vendas ? pct((valor / t.vendas) * 100) : ""}</td></tr>`))}</table>
      ${!dd.selecao ? nota(html`Compras de uso e consumo no período (notas): <a href="${link("detalhe/compras", { secao: "USO E CONSUMO" })}">R$ ${rs(c.uso_consumo)}</a> — lance em Despesas o que deve entrar no resultado.`) : ""}
    </section><section><h2>Custos</h2><table class="tabela">
      <tr><td><a href="${link("painel/pessoas")}">Custo de pessoal ÷ venda</a></td><td class="num"><b>${pct(c.pessoal_venda)}</b></td><td class="num">R$ ${rs(c.folha)}</td></tr>
      <tr><td><a href="${link("painel/caixa")}">Taxa efetiva de cartão</a> <small>(${c.cartao.fonte}${c.cartao.dias ? `, ${c.cartao.dias} dia(s)` : ""})</small></td>
        <td class="num"><b>${pct2(c.cartao.taxa)}</b></td><td class="num">R$ ${rs(c.cartao.custo)} de R$ ${rs(c.cartao.vendido)}</td></tr>
      <tr><td><a href="${despLink}">Despesas ÷ venda</a></td><td class="num"><b>${pct(c.despesas_venda)}</b></td><td class="num">fixas R$ ${rs(c.fixas)} · variáveis R$ ${rs(c.variaveis)}</td></tr>
      <tr><td>Ponto de equilíbrio${p.tipo !== "mes" ? " do período" : ""}</td><td class="num"><b>${c.pe !== null ? "R$ " + rs(c.pe) : "—"}</b></td>
        <td class="num">${c.pe && pj.projecao ? `projeção ${pj.projecao >= c.pe ? "acima" : "ABAIXO"} do ponto de equilíbrio` : c.pe ? `venda ${t.vendas >= c.pe ? "acima" : "ABAIXO"} do ponto de equilíbrio` : ""}</td></tr></table>
      <h2>Metas</h2>${dd.metas_status.length ? cru(html`<p><b>${dd.metas_status.length - falhas.length} de ${dd.metas_status.length}</b> metas atingidas${falhas.length ? "" : " ✓"}.
        ${falhas.length ? cru(html`<a href="${link("painel/alertas")}">Ver as não atingidas</a> ·`) : ""} <a href="#/gerencial/metas" class="nota">editar metas</a></p>`)
        : nota(html`Nenhuma meta cadastrada. <a href="#/gerencial/metas">Cadastrar metas</a>`)}
      <h2>Controle</h2><table class="tabela">
        <tr><td><a href="${link("painel/caixa")}">Diferenças de caixa</a></td><td class="num ${k.caixa.total < 0 ? "ger-ruim" : ""}">R$ ${rs(k.caixa.total)}</td><td class="nota">${k.caixa.abertos} fechamento(s) ainda aberto(s)</td></tr>
        <tr><td><a href="${link("painel/pessoas")}">Vales de funcionário a descontar</a></td><td class="num">R$ ${rs(k.vales.funcionarios)}</td><td></td></tr>
        <tr><td><a href="${link("painel/pessoas")}">Faltas · horas extras</a></td><td class="num">${k.pessoas.faltas_dias} dia(s)</td><td class="num">${hm(k.pessoas.horas_extras_min)} h extras</td></tr>
        <tr><td><a href="${link("painel/socios")}">Consumo dos sócios na loja</a></td><td class="num">R$ ${rs(k.socios.consumo)}</td><td class="num nota">retiradas R$ ${rs(k.socios.retiradas)}</td></tr></table>
    </section></div>
    <h2>Vendas por dia</h2>${cru(G.svgColunas(G.colunas(v.por_dia), (iso) => link("", { periodo: "dia", dia: iso, mes: "", ini: "", fim: "" })))}
    <h2>Seções <small class="nota">${separar ? cru(html`<a href="${link("", { horti: "" })}">juntar Hortifruti</a>`) : cru(html`<a href="${link("", { horti: "separado" })}">ver Hortifruti separado</a>`)}
      · <a href="${link("painel/secoes")}">tabela completa e gráfico</a></small></h2>
    <div class="rolagem"><table class="tabela ger-secoes"><thead><tr><th>Seção</th><th>Vendas</th><th>%</th><th>Margem bruta</th><th>Perdas</th><th>Margem de contribuição</th><th>MC %</th><th>Resultado</th>${ant ? cru("<th>Vendas vs anterior</th>") : ""}</tr></thead><tbody>
      ${dd.secoes.map((s) => { const sa = cp.mes_anterior.valores ? cp.mes_anterior.valores.secoes[s.secao] : null;
        return cru(html`<tr class="${s.grupo.length ? "ger-grupo" : ""} ${s.secao === SEM_SECAO ? "problema" : ""}"><td><a href="${link("", { secao: s.secao })}"><b>${s.secao}</b></a>${s.grupo.length ? cru(html`<br><small>${s.grupo.join(" + ")}</small>`) : ""}</td>
        <td class="num"><a href="${link("detalhe/vendas", { secao: s.secao })}">${rs(s.vendas)}</a></td><td class="num">${pct(s.pct_vendas)}</td><td class="num">${pct(s.margem_bruta)}</td>
        <td class="num"><a href="${link("painel/perdas", { secao: s.secao })}">${rs(s.perdas)}</a></td><td class="num"><b>${rs(s.mc)}</b></td><td class="num"><b>${pct(s.mc_pct)}</b></td>
        <td class="num ${s.resultado < 0 ? "ger-ruim" : ""}">${rs(s.resultado)}</td>${ant ? cru(html`<td class="num">${varTxt(sa && sa.vendas ? ((s.vendas - sa.vendas) / sa.vendas) * 100 : null)}</td>`) : ""}</tr>`); })}</tbody>
      ${!dd.selecao ? cru(html`<tfoot><tr><td><b>LOJA</b></td><td class="num">${rs(t.vendas)}</td><td class="num">100,0%</td><td class="num">${pct(t.margem_bruta)}</td><td class="num">${rs(t.perdas)}</td>
        <td class="num"><b>${rs(t.mc)}</b></td><td class="num"><b>${pct(t.mc_pct)}</b></td><td class="num">${rs(t.resultado)}</td>${ant ? cru(html`<td class="num">${varTxt(ant.vendas)}</td>`) : ""}</tr></tfoot>`) : ""}</table></div>
    <div class="ger-duas"><section><h2>Curva ABC</h2><table class="tabela"><thead><tr><th>Classe</th><th colspan="2">Por venda</th><th colspan="2">Por lucro</th></tr></thead>
      ${["A", "B", "C"].map((cl) => { const a = dd.abc_venda.resumo[cl], b = dd.abc_lucro.resumo[cl];
        return cru(html`<tr><td><b>${cl}</b></td><td class="num">${a.produtos} produtos (${pct(a.pct_produtos)})</td><td class="num">${pct(a.pct_valor)} da venda</td>
          <td class="num">${b.produtos} produtos (${pct(b.pct_produtos)})</td><td class="num">${pct(b.pct_valor)} do lucro</td></tr>`); })}
      ${dd.abc_lucro.negativos.length ? cru(html`<tr class="problema"><td>Prejuízo</td><td colspan="2"></td><td colspan="2"><a href="${link("abc", { por: "lucro", ancora: "negativos" })}">${dd.abc_lucro.negativos.length} produto(s) abaixo do custo</a></td></tr>`) : ""}</table>
      <p><a class="botao-pequeno" href="${link("abc")}">Ver curva por venda</a> <a class="botao-pequeno" href="${link("abc", { por: "lucro" })}">Ver curva por lucro</a></p></section>
    <section><h2>Comparativos</h2><table class="tabela"><thead><tr><th></th><th>${p.rotulo()}</th>
      ${[["mes_anterior", p.tipo === "mes" ? "Mês anterior" : "Período anterior"], ["ano_anterior", "Ano anterior"]].map(([kk, nome]) => { const o = cp[kk];
        return cru(html`<th>${nome}<br><small>${o.rotulo}</small>${o.parcial ? cru(html`<br><small class="ger-ruim">só ${o.valores.dias} dia(s) com venda</small>`) : ""}</th>`); })}</tr></thead>
      ${[["vendas", "Vendas", "rs"], ["lucro_bruto", "Lucro bruto", "rs"], ["margem", "Margem bruta", "pct"], ["perdas", "Perdas", "rs"], ["mc", "Margem de contribuição", "rs"], ["compras", "Compras", "rs"]].map(([kk, nome, tipo]) =>
        cru(html`<tr><td>${nome}</td><td class="num">${cv(cp.atual[kk], tipo)}</td>${[cp.mes_anterior, cp.ano_anterior].map((o) => cru(o.valores
          ? html`<td class="num"><a href="${link("", { ...o.periodo.args(), ...(o.periodo.tipo === "mes" ? { dia: "", ini: "", fim: "" } : o.periodo.tipo === "intervalo" ? { mes: "", dia: "" } : { mes: "", ini: "", fim: "" }) })}">${cv(o.valores[kk], tipo)}</a> <small>${varTxt(o.variacao[kk], kk === "perdas")}</small></td>`
          : '<td class="num"><span class="nota">sem dados</span></td>'))}</tr>`))}</table>
      ${!cp.mes_anterior.valores ? nota(`Importe as saídas de ${cp.mes_anterior.rotulo} no Fechamento do mês para comparar.`) : ""}</section></div>`;
  },

  secoes({ f, p, d: dd, link, separar, q }) {
    const t = dd.total, cp = dd.comparativos, mes = p.mes;
    const ant = f.comparar && cp.mes_anterior.valores ? cp.mes_anterior.valores.secoes : null;
    const eixoMc = q.eixo === "mc", folhaL = `#/gerencial/folha?mes=${mes}`, despL = `#/gerencial/despesas?mes=${mes}`;
    const secsGraf = dd.selecao ? dd.secoes : dd.secoes.filter((s) => s.secao !== SEM_SECAO);
    return html`${nota(html`${separar ? cru(html`<a href="${link("painel/secoes", { horti: "" })}">juntar Hortifruti</a>`) : cru(html`<a href="${link("painel/secoes", { horti: "separado" })}">ver Hortifruti separado</a>`)}
      · clique na seção para filtrar o painel inteiro por ela; clique nos valores para ver a origem.`)}
    <div class="rolagem"><table class="tabela ger-secoes"><thead><tr><th>Seção</th><th>Vendas</th><th>%</th><th>Margem bruta</th><th>Perdas</th><th>% perda</th><th>Folha do setor</th>
      <th>Desp. variáveis + cartão</th><th>Margem de contribuição</th><th>MC %</th><th>Folha geral + desp. fixas</th><th>Resultado</th><th>Compras</th><th>Compras ÷ vendas</th>
      ${ant ? cru(html`<th>Vendas vs ${cp.mes_anterior.rotulo}</th><th>Margem (pontos)</th>`) : ""}</tr></thead><tbody>
      ${dd.secoes.map((s) => { const sa = ant ? ant[s.secao] : null;
        let dm = "—";
        if (sa && sa.margem !== null && s.margem_bruta !== null) { const x = s.margem_bruta - sa.margem; dm = cru(html`<span class="${x >= 0 ? "ger-bom" : "ger-ruim"}">${x > 0 ? "+" : ""}${x.toFixed(1).replace(".", ",")}</span>`); }
        return cru(html`<tr class="${s.grupo.length ? "ger-grupo" : ""} ${s.secao === SEM_SECAO ? "problema" : ""}"><td><a href="${link("", { secao: s.secao })}"><b>${s.secao}</b></a>${s.grupo.length ? cru(html`<br><small>${s.grupo.join(" + ")}</small>`) : ""}</td>
        <td class="num"><a href="${link("detalhe/vendas", { secao: s.secao })}">${rs(s.vendas)}</a></td><td class="num">${pct(s.pct_vendas)}</td>
        <td class="num"><a href="${link("detalhe/vendas", { secao: s.secao })}">${pct(s.margem_bruta)}</a></td>
        <td class="num"><a href="${link("painel/perdas", { secao: s.secao })}">${rs(s.perdas)}</a></td><td class="num">${pct2(s.pct_perdas)}</td>
        <td class="num"><a href="${folhaL}">${rs(s.folha)}</a></td><td class="num"><a href="${despL}">${rs(s.desp_variaveis + s.cartao)}</a></td><td class="num"><b>${rs(s.mc)}</b></td><td class="num"><b>${pct(s.mc_pct)}</b></td>
        <td class="num"><a href="${despL}">${rs(s.folha_geral + s.desp_fixas)}</a></td><td class="num ${s.resultado < 0 ? "ger-ruim" : ""}">${rs(s.resultado)}</td>
        <td class="num"><a href="${link("detalhe/compras", { secao: s.secao })}">${rs(s.compras)}</a></td>
        <td class="num ${s.vendas && s.compras > s.vendas ? "ger-ruim" : ""}">${s.vendas ? pct((s.compras / s.vendas) * 100) : "—"}</td>
        ${ant ? cru(html`<td class="num">${varTxt(sa && sa.vendas ? ((s.vendas - sa.vendas) / sa.vendas) * 100 : null)}</td><td class="num">${dm}</td>`) : ""}</tr>`); })}</tbody>
      ${!dd.selecao ? cru(html`<tfoot><tr><td><b>LOJA</b></td><td class="num">${rs(t.vendas)}</td><td class="num">100,0%</td><td class="num">${pct(t.margem_bruta)}</td><td class="num">${rs(t.perdas)}</td><td class="num">${pct2(t.pct_perdas)}</td>
        <td class="num">${rs(t.folha)}</td><td class="num">${rs(t.desp_variaveis + t.cartao)}</td><td class="num"><b>${rs(t.mc)}</b></td><td class="num"><b>${pct(t.mc_pct)}</b></td>
        <td class="num">${rs(t.folha_geral + t.desp_fixas)}</td><td class="num">${rs(t.resultado)}</td><td class="num">${rs(t.compras)}</td><td class="num">${t.vendas ? pct((t.compras / t.vendas) * 100) : ""}</td>
        ${ant ? cru("<td></td><td></td>") : ""}</tr></tfoot>`) : ""}</table></div>
    ${nota(html`Compras sem as notas de uso e consumo e sem bonificação${dd.base.itens.length ? cru(html`; uso e consumo no período: <a href="${link("detalhe/compras", { secao: "USO E CONSUMO" })}">R$ ${rs(dd.custos.uso_consumo)}</a>`) : ""}.`)}
    <h2>Margem × participação nas vendas</h2>
    <p class="nota nao-imprimir" style="text-align:left">Eixo vertical: <a class="botao-pequeno ${!eixoMc ? "destaque" : ""}" href="${link("painel/secoes")}">margem bruta</a>
      <a class="botao-pequeno ${eixoMc ? "destaque" : ""}" href="${link("painel/secoes", { eixo: "mc" })}">margem de contribuição</a></p>
    ${cru(G.svgDispersao(G.dispersao(secsGraf, eixoMc ? t.mc_pct : t.margem_bruta, eixoMc ? "mc_pct" : "margem_bruta"), eixoMc ? "Margem de contribuição" : "Margem bruta"))}
    ${nota(html`Cada bolha é uma seção (tamanho = venda). A linha horizontal é a margem da loja; a vertical, a participação média (100% ÷ nº de seções).
      <b style="color:#1f6f2b">Verde</b>: vende muito com margem acima da loja · <b style="color:#f7941d">laranja</b>: vende muito com margem abaixo (volume) ·
      <b style="color:#4a90c2">azul</b>: vende pouco com margem boa (pode crescer) · <b style="color:#c0392b">vermelho</b>: vende pouco e com margem baixa.`)}`;
  },

  perdas({ p, d: dd, link, an }) {
    const mes = p.mes, pl = `#/gerencial/perdas?mes=${mes}`;
    const topo = html`<div class="ger-cartoes"><a class="ger-cartao" href="${pl}"><span>Perdas e quebras lançadas</span><b>R$ ${rs(an.total)}</b><small>${an.lista.length} lançamento(s) · ${pct2(an.pct_venda)} da venda</small></a>
      <a class="ger-cartao" href="${link("painel/secoes")}"><span>Margem de contribuição depois das perdas</span><b>R$ ${rs(dd.total.mc)}</b><small>${pct(dd.total.mc_pct)} da venda</small></a></div>`;
    if (!an.lista.length) return html`${cru(topo)}${nota(html`Nenhuma perda lançada neste período. <a href="${pl}">Lançar perdas</a>`)}`;
    const mx = an.motivos[0][1];
    return html`${cru(topo)}<div class="ger-duas"><section><h2>Por seção</h2>
      <table class="tabela"><thead><tr><th>Seção</th><th>Perdas</th><th>% da venda da seção</th><th>Meta (máx.)</th></tr></thead><tbody>
      ${an.secoes.map((s) => cru(html`<tr class="${s.ok === false ? "problema" : ""}"><td><a href="${link("painel/perdas", { secao: s.secao })}">${s.secao}</a></td>
        <td class="num"><a href="#/gerencial/perdas?${qs({ mes, secao: s.secao })}">${rs(s.valor)}</a></td><td class="num">${s.pct !== null ? pct2(s.pct) : "—"}</td>
        <td class="num">${s.meta !== null ? `${pct2(s.meta)} ${s.ok ? "✓" : "✗ acima"}` : cru('<span class="nota">—</span>')}</td></tr>`))}</tbody></table>
      <h2>Por motivo</h2><table class="tabela ger-graf">${an.motivos.map(([m, v]) => cru(html`<tr><td>${m}</td><td class="ger-graf-barra"><div class="ger-barra"><span style="width: ${(v / mx) * 100}%"></span></div></td>
        <td class="num">${rs(v)}</td><td class="num nota">${pct((v / an.total) * 100)}</td></tr>`))}</table>
      <h2>Por responsável</h2><table class="tabela">${an.responsaveis.map(([r, v]) => cru(html`<tr><td>${r}</td><td class="num">${rs(v)}</td></tr>`))}</table></section>
    <section><h2>Produtos que mais perderam</h2><table class="tabela"><thead><tr><th>Produto</th><th>Seção</th><th>Qtd</th><th>Vezes</th><th>Valor</th></tr></thead><tbody>
      ${an.produtos.map((x) => cru(html`<tr><td>${x.codigo} — ${x.descricao}</td><td>${x.secao}</td><td class="num">${qtdTxt(x.qtd)}</td><td class="num">${x.vezes}</td>
        <td class="num"><a href="${link("detalhe/vendas", { q: x.codigo, secao: "" })}">${rs(x.valor)}</a></td></tr>`))}</tbody></table>
      <h2>Por dia</h2>${cru(G.svgColunas(G.colunas(an.por_dia)))}</section></div>
    <h2>Lançamentos</h2>${cru(tabelaPerdas(an.lista, false))}<p><a class="botao-pequeno" href="${pl}">Lançar ou excluir perdas</a></p>`;
  },

  pessoas({ f, p, d: dd }) {
    const c = dd.custos, fo = c.folha_det, k = dd.controle, pe = k.pessoas, mes = p.mes;
    const rel = `#/funcionarios/relatorio?${qs({ ano: +mes.slice(0, 4), mes: +mes.slice(5, 7), empresa: f.empresa })}`;
    return html`<div class="ger-cartoes">
      <a class="ger-cartao" href="#/gerencial/folha?mes=${mes}"><span>Folha + gratificações${c.proporcional ? " (proporcional)" : ""}</span><b>R$ ${rs(c.folha)}</b><small>${pct(c.pessoal_venda)} da venda</small></a>
      <a class="ger-cartao" href="${rel}"><span>Faltas</span><b>${pe.faltas_dias} dia(s)</b><small>${pe.faltas_injustificadas} injustificada(s) · ${pe.pessoas_com_falta} pessoa(s)</small></a>
      <a class="ger-cartao" href="${rel}"><span>Atestados</span><b>${pe.atestado_dias} dia(s)</b><small>&nbsp;</small></a>
      <a class="ger-cartao" href="${rel}"><span>Horas extras · atrasos</span><b>${hm(pe.horas_extras_min)} h</b><small>${pe.atrasos} atraso(s), ${hm(pe.atrasos_min)} h</small></a>
      <a class="ger-cartao" href="${rel}"><span>Vales de funcionário a descontar</span><b>R$ ${rs(k.vales.funcionarios)}</b><small>${k.vales.desconhecidos ? `+ R$ ${rs(k.vales.desconhecidos)} sem dono` : cru("&nbsp;")}</small></a></div>
    <div class="ger-duas"><section><h2>Folha por seção</h2>
      ${dd.parcial ? nota("Não se aplica ao filtro de fornecedor.") : !fo.total ? nota(html`Nenhum lançamento na <a href="#/folha">Gestão de Folha</a> para este período.`)
        : cru(html`<table class="tabela"><thead><tr><th>Seção</th><th>Folha do setor</th><th>Parte da folha geral</th><th>Total</th><th>÷ venda da seção</th></tr></thead><tbody>
        ${dd.secoes.filter((s) => s.folha || s.folha_geral).map((s) => cru(html`<tr><td>${s.secao}</td><td class="num">${rs(s.folha)}</td><td class="num">${rs(s.folha_geral)}</td>
          <td class="num"><b>${rs(s.folha + s.folha_geral)}</b></td><td class="num">${s.vendas ? pct(((s.folha + s.folha_geral) / s.vendas) * 100) : "—"}</td></tr>`))}</tbody></table>
        <h3>Por setor do cadastro</h3><table class="tabela"><thead><tr><th>Setor</th><th>Vai para</th><th>Pessoas</th><th>Valor</th></tr></thead><tbody>
        ${fo.por_setor.map((x) => cru(html`<tr><td>${x.setor}</td><td>${x.secao}</td><td class="num">${x.pessoas}</td><td class="num">${rs(x.valor)}</td></tr>`))}</tbody></table>
        <p><a class="botao-pequeno" href="#/gerencial/folha?mes=${mes}">Ajustar setor → seção</a> <a class="botao-pequeno" href="#/folha/resumo?comp=${mes}">Resumo da folha de ${mesTxt(mes)}</a></p>`)}</section>
    <section><h2>Ocorrências por funcionário</h2>
      ${pe.por_funcionario.length ? cru(html`<table class="tabela"><thead><tr><th>Funcionário</th><th>Setor</th><th>Faltas</th><th>Atestado</th><th>H. extras</th><th>Atrasos</th></tr></thead><tbody>
        ${pe.por_funcionario.map((x) => cru(html`<tr class="${x.injustificadas ? "problema" : ""}"><td><a href="#/funcionarios/ficha/${x.id}">${x.nome}</a></td><td>${x.setor}</td>
          <td class="num">${x.faltas || ""}${x.injustificadas ? cru(html` <small>(${x.injustificadas} injust.)</small>`) : ""}</td><td class="num">${x.atestado || ""}</td>
          <td class="num">${x.he_min ? hm(x.he_min) : ""}</td><td class="num">${x.atrasos ? `${x.atrasos} · ${hm(x.atraso_min)}` : ""}</td></tr>`))}</tbody></table>`)
        : nota("Nenhuma falta, atestado, hora extra ou atraso lançado no período.")}
      <h2>Vales a descontar</h2>
      ${k.vales.por_funcionario.length ? cru(html`<table class="tabela"><thead><tr><th>Funcionário</th><th>Vales no período</th></tr></thead><tbody>
        ${k.vales.por_funcionario.map(([nome, v]) => cru(html`<tr><td>${nome}</td><td class="num">${rs(v)}</td></tr>`))}</tbody></table>`)
        : nota("Nenhum vale de funcionário nos relatórios de caixa do período.")}</section></div>`;
  },

  caixa({ f, p, d: dd, link }) {
    const v = dd.vendas, k = dd.controle, rc = k.recebimentos, c = dd.custos;
    const barra = (val, mx) => cru(html`<div class="ger-barra"><span style="width: ${mx ? (val / mx) * 100 : 0}%"></span></div>`);
    const medias = v.dia_semana.map((x) => x.media).filter((x) => x !== null), mxS = medias.length ? Math.max(...medias) : 0;
    const mh = v.cupons.por_hora.length ? Math.max(...v.cupons.por_hora.map((x) => x.total)) : 0;
    return html`<div class="ger-cartoes">
      <a class="ger-cartao" href="#/caixa?data=${p.ini}"><span>Cupons${v.cupons_da_loja ? " (loja toda)" : ""}</span><b>${v.cupons.cupons || "—"}</b><small>${v.cupons.dias} dia(s) com relatório${v.cupons.cupons_dia ? ` · ${v.cupons.cupons_dia}/dia` : ""}</small></a>
      <div class="ger-cartao"><span>Ticket médio</span><b>R$ ${rs(v.cupons.ticket)}</b><small>vendido no caixa R$ ${rs(v.cupons.total)}</small></div>
      <a class="ger-cartao" href="#/conciliacao"><span>Taxa efetiva de cartão</span><b>${pct2(c.cartao.taxa)}</b><small>${c.cartao.fonte} · R$ ${rs(c.cartao.custo)}</small></a>
      <a class="ger-cartao ${k.caixa.total < 0 ? "ger-alerta" : ""}" href="#/caixa/historico?${qs({ operadora: f.operadora })}"><span>Diferenças de caixa</span><b>R$ ${rs(k.caixa.total)}</b><small>${k.caixa.abertos} fechamento(s) ainda aberto(s)</small></a></div>
    <div class="ger-duas"><section><h2>Formas de recebimento</h2>
      ${rc.grupos.length ? cru(html`<table class="tabela ger-graf">${rc.grupos.map((g) => cru(html`<tr><td>${g.grupo}</td><td class="ger-graf-barra">${barra(g.valor, rc.grupos[0].valor)}</td>
        <td class="num">${rs(g.valor)}</td><td class="num nota">${pct(g.pct)}</td></tr>`))}<tfoot><tr><td><b>Total</b></td><td></td><td class="num"><b>${rs(rc.total)}</b></td><td></td></tr></tfoot></table>
        <details><summary class="nota">ver por tipo de quitação</summary><table class="tabela">${rc.tipos.map(([t, val]) => cru(html`<tr><td>${t}</td><td class="num">${rs(val)}</td></tr>`))}</table></details>`)
        : nota("Sem relatório de vendas do caixa no período.")}
      <h2>Vendas por operadora</h2>${rc.operadoras.length ? cru(html`<table class="tabela"><thead><tr><th>Operadora</th><th>Cupons</th><th>Vendido</th><th>Ticket</th></tr></thead><tbody>
        ${rc.operadoras.map((o) => cru(html`<tr><td><a href="${link("painel/caixa", { operadora: o.operadora })}">${o.operadora}</a></td><td class="num">${o.cupons}</td><td class="num">${rs(o.total)}</td><td class="num">${rs(o.ticket)}</td></tr>`))}</tbody></table>`) : ""}</section>
    <section><h2>Vendas por hora</h2>${v.cupons.por_hora.length ? cru(html`<table class="tabela ger-graf">${v.cupons.por_hora.map((x) => cru(html`<tr><td>${x.hora}h</td><td class="ger-graf-barra">${barra(x.total, mh)}</td>
        <td class="num">${rs(x.total)}</td><td class="num nota">${x.cupons} cupons</td></tr>`))}</table>`) : nota("Sem relatório de vendas do caixa no período.")}
      <h2>Vendas por dia da semana <small class="nota">(média por dia, relatório de saídas)</small></h2>
      ${medias.length ? cru(html`<table class="tabela ger-graf">${v.dia_semana.map((x) => cru(html`<tr><td>${x.dia}</td><td class="ger-graf-barra">${x.media ? barra(x.media, mxS) : ""}</td>
        <td class="num">${x.media ? rs(x.media) : "—"}</td><td class="num nota">${x.dias} dia(s)</td></tr>`))}</table>`) : ""}</section></div>
    <h2>Diferenças de caixa por operadora <small class="nota">(fechamentos FECHADOS)</small></h2>
    ${k.caixa.operadoras.length ? cru(html`<div class="rolagem"><table class="tabela"><thead><tr><th>Operadora</th><th>Fechamentos</th><th>Com falta</th><th>Com sobra</th><th>Diferença no período</th><th>Dias com diferença</th></tr></thead>
      ${k.caixa.operadoras.map((o) => cru(html`<tr class="${o.faltas >= 3 ? "problema" : ""}"><td><a href="#/caixa/historico?${qs({ operadora: o.operadora })}">${o.nomes.join(", ")}</a></td>
        <td class="num">${o.fechamentos}</td><td class="num">${o.faltas}</td><td class="num">${o.sobras}</td><td class="num ${o.diferenca < 0 ? "ger-ruim" : ""}"><b>${rs(o.diferenca)}</b></td>
        <td>${o.dias.map((x) => cru(html`<a href="#/caixa/f/${x.fid}/resultado" class="ger-chip ${x.diferenca < 0 ? "ger-ruim" : ""}">${x.data.slice(8, 10)}/${x.data.slice(5, 7)} ${rs(x.diferenca)}</a> `))}</td></tr>`))}
      <tfoot><tr><td><b>Total</b></td><td></td><td></td><td></td><td class="num"><b>${rs(k.caixa.total)}</b></td><td></td></tr></tfoot></table></div>`)
      : nota("Nenhum fechamento de caixa FECHADO no período.")}
    ${k.caixa.lista_abertos.length ? cru(html`<h3>Fechamentos ainda abertos (${k.caixa.abertos})</h3><p>${k.caixa.lista_abertos.map((x) => cru(html`<a class="ger-chip" href="#/caixa/f/${x.fid}/resultado">${x.data.slice(8, 10)}/${x.data.slice(5, 7)} · ${x.operadora} · ${x.status}</a> `))}</p>`) : ""}`;
  },

  socios({ p, d: dd }) {
    const s = dd.controle.socios, a = +p.mes.slice(0, 4), m = +p.mes.slice(5, 7), rel = `#/socios/relatorio?ano=${a}&mes=${m}`;
    return html`<div class="ger-cartoes">
      <a class="ger-cartao" href="${rel}"><span>Consumo dos sócios na loja</span><b>R$ ${rs(s.consumo)}</b><small>${dd.loja.vendas ? pct2((s.consumo / dd.loja.vendas) * 100) + " da venda da loja" : ""}</small></a>
      <a class="ger-cartao" href="${rel}"><span>Retiradas</span><b>R$ ${rs(s.retiradas)}</b><small>&nbsp;</small></a>
      <a class="ger-cartao" href="${rel}"><span>Entradas (aportes)</span><b>R$ ${rs(s.entradas)}</b><small>&nbsp;</small></a>
      <a class="ger-cartao" href="#/socios/vales?ano=${a}&mes=${m}"><span>Vales de sócio no caixa</span><b>R$ ${rs(dd.controle.vales.socios)}</b><small>relatórios de vendas do caixa</small></a></div>
    <table class="tabela"><thead><tr><th>Sócio</th><th>Consumo na loja</th><th>Retiradas</th><th>Entradas</th><th>Saldo do período</th></tr></thead><tbody>
      ${s.socios.length ? s.socios.map((x) => cru(html`<tr><td>${x.id ? cru(html`<a href="#/socios/ficha/${x.id}">${x.socio}</a>`) : x.socio}</td><td class="num">${rs(x.consumo)}</td><td class="num">${rs(x.retiradas)}</td>
        <td class="num">${rs(x.entradas)}</td><td class="num">${rs(x.entradas - x.consumo - x.retiradas)}</td></tr>`)) : cru('<tr><td colspan="5" class="nota">Nenhuma movimentação dos sócios no período.</td></tr>')}</tbody>
      ${s.socios.length ? cru(html`<tfoot><tr><td><b>Total</b></td><td class="num">${rs(s.consumo)}</td><td class="num">${rs(s.retiradas)}</td><td class="num">${rs(s.entradas)}</td><td class="num">${rs(s.entradas - s.consumo - s.retiradas)}</td></tr></tfoot>`) : ""}</table>
    ${nota(html`Consumo e retiradas dos sócios não entram no resultado gerencial (são do sócio, não da loja); aparecem aqui para controle. Detalhe completo em <a href="${rel}">Gestão Financeira dos Sócios</a>.`)}`;
  },

  alertas({ link, alertas, n, q }) {
    const so = A.NIVEIS[q.nivel] ? q.nivel : "";
    const lista = so ? alertas.filter((a) => a.nivel === so) : alertas;
    return html`<div class="ger-cartoes">${Object.entries(A.NIVEIS).map(([nivel, nome]) => cru(html`<a class="ger-cartao ger-nivel-${nivel}" href="${link("painel/alertas", { nivel: so === nivel ? "" : nivel })}">
      <span>${nome}</span><b>${n[nivel]}</b><small>${so === nivel ? "mostrando só estes · clique para ver todos" : "clique para ver só estes"}</small></a>`))}</div>
    ${!lista.length ? cru(html`<p>✓ Nenhum alerta ${so ? "deste nível " : ""}no período.</p>`) : ""}
    ${lista.map((a) => cru(html`<div class="ger-alerta-item ger-nivel-${a.nivel}"><div class="ger-alerta-topo"><span class="ger-alerta-nivel">${a.rotulo}</span> <span class="ger-alerta-grupo">${a.grupo}</span></div>
      <b>${a.link ? cru(html`<a href="${a.link}">${a.titulo}</a>`) : a.titulo}</b>${a.detalhe ? cru(html`<div>${a.detalhe}</div>`) : ""}${a.sugestao ? cru(html`<div class="ger-sugestao">👉 ${a.sugestao}</div>`) : ""}</div>`))}
    ${nota(html`Os alertas são recalculados a cada abertura, com os mesmos filtros do painel. Limites: compras acima de 100% das vendas da seção; 3 ou mais faltas de caixa da mesma operadora
      (ou faltas somando mais de R$ 50,00); perda acima de 3% da venda numa seção sem meta; metas em <a href="#/gerencial/metas">🎯 Metas</a>.`)}`;
  },
};

rota("gerencial", "Painel gerencial", "gerencial", async (tela, _p, q) => painel(tela, "visao", q));
rota("gerencial/painel/:aba", "Painel gerencial", "gerencial", async (tela, prm, q) => {
  if (!ABAS[prm.aba] || prm.aba === "visao") { ir(`gerencial?${qs(q)}`); return; }
  return painel(tela, prm.aba, q);
});

// ------------------------------------------------------------- curva ABC e detalhes

async function semSaidas(tela, f) {
  avisarDepois("As saídas deste período ainda não foram importadas no Fechamento do mês.", "erro");
  ir(`gerencial?${qs(f.args())}`);
}
rota("gerencial/abc", "Curva ABC", "gerencial", async (tela, _p, q) => {
  const f = I.Filtros.deArgs(q, hojeIso()), por = q.por === "lucro" ? "lucro" : "venda";
  const dd = await d.dados(f);
  if (!dd) return semSaidas(tela, f);
  const curva = dd[`abc_${por}`], rot = por === "venda" ? "Venda" : "Lucro bruto", a = f.args();
  tela.innerHTML = html`${cabecalho({ mes: f.periodo.mes })}<h1>Curva ABC por ${por} — ${f.periodo.rotulo()}${f.secao ? ` · ${f.secao}` : ""}</h1>
    ${nota(html`${f.ativos.length ? `Filtros: ${f.ativos.join(" · ")}. ` : ""}<a href="#/gerencial?${qs(a)}">← voltar ao painel</a>`)}
    <p><a class="botao-pequeno ${por === "venda" ? "destaque" : ""}" href="#/gerencial/abc?${qs(a)}">Por venda</a> <a class="botao-pequeno ${por === "lucro" ? "destaque" : ""}" href="#/gerencial/abc?${qs({ ...a, por: "lucro" })}">Por lucro</a></p>
    ${nota(html`Classe <b>A</b>: produtos que somam os primeiros 80% ${por === "venda" ? "da venda" : "do lucro bruto"}; <b>B</b>: até 95%; <b>C</b>: o resto. Total R$ ${rs(curva.total)}.`)}
    <div class="rolagem"><table class="tabela"><thead><tr><th>#</th><th>Classe</th><th>Código</th><th>Produto</th><th>Seção</th><th>${rot}</th><th>%</th><th>Acumulado</th></tr></thead><tbody>
      ${curva.linhas.map((x, i) => cru(html`<tr class="ger-abc-${x.classe}"><td class="num">${i + 1}</td><td><b>${x.classe}</b></td><td class="num">${x.codigo}</td><td>${x.descricao}</td><td>${x.secao}</td>
        <td class="num">${rs(x.valor)}</td><td class="num">${pct2(x.pct)}</td><td class="num">${pct(x.acumulado)}</td></tr>`))}</tbody></table></div>
    ${curva.negativos.length ? cru(html`<h2 id="negativos">Vendidos sem lucro ou abaixo do custo (${curva.negativos.length})</h2>
      <table class="tabela"><thead><tr><th>Código</th><th>Produto</th><th>Seção</th><th>${rot}</th></tr></thead>${curva.negativos.map((x) => cru(html`<tr><td class="num">${x.codigo}</td><td>${x.descricao}</td><td>${x.secao}</td><td class="num ger-ruim">${rs(x.valor)}</td></tr>`))}</table>`) : ""}`;
  if (q.ancora === "negativos") { const el = $("#negativos", tela); if (el) el.scrollIntoView(); }
});

function membrosDoFiltro(f) {
  if (!f.secao) return null;
  return new Set(f.secao === I.HORTI_TOTAL ? I.GRUPO_HORTI : [f.secao]);
}
rota("gerencial/detalhe/:tipo", "Detalhe — Painel gerencial", "gerencial", async (tela, prm, q) => {
  const tipo = prm.tipo;
  if (tipo !== "vendas" && tipo !== "compras") { ir("nao-encontrado"); return; }
  const f = I.Filtros.deArgs(q, hojeIso()), p = f.periodo;
  const dd = await d.dados(f, false);
  if (!dd) return semSaidas(tela, f);
  const b = dd.base, membros = membrosDoFiltro(f), busca = normalizar(q.q || ""), a = f.args(), mes = p.mes;
  const formBusca = (rotulo) => cru(html`<form class="em-linha nao-imprimir" id="busca"><label>${rotulo} <input name="q" value="${q.q || ""}" class="campo-curto"></label> <button class="botao-pequeno" type="submit">Buscar</button></form>`);
  const voltar = cru(html`${f.ativos.length ? `Filtros: ${f.ativos.join(" · ")}. ` : ""}<a href="#/gerencial?${qs(a)}">← voltar ao painel</a>`);
  if (tipo === "vendas") {
    const linhas = [...b.vpp.values()].filter((x) => (!membros || membros.has(x.secao)) && (!busca || normalizar(x.descricao).includes(busca) || busca === x.codigo)).sort((x, y) => y.vendas - x.vendas);
    const tot = { vendas: linhas.reduce((s, x) => s + x.vendas, 0), custo: linhas.reduce((s, x) => s + x.custo, 0) }, mostra = linhas.slice(0, 1500);
    tela.innerHTML = html`${cabecalho({ mes })}<h1>Vendas por produto — ${p.rotulo()}${dd.selecao ? ` · ${f.secao}` : ""}</h1>
      ${nota(html`Origem: relatório de saídas do Siscomsoft importado no <a href="#/fechamento/mes/${mes}">Fechamento do mês</a>; seção pela classificação do mês. ${voltar}`)}
      ${formBusca("Produto")}
      <p><b>${linhas.length}</b> produto(s) · vendas R$ <b>${rs(tot.vendas)}</b> · custo R$ ${rs(tot.custo)} · lucro bruto R$ <b>${rs(tot.vendas - tot.custo)}</b>
        (${tot.vendas ? pct(((tot.vendas - tot.custo) / tot.vendas) * 100) : ""})${linhas.length > mostra.length ? ` — mostrando os ${mostra.length} maiores` : ""}</p>
      <div class="rolagem"><table class="tabela"><thead><tr><th>Código</th><th>Produto</th><th>Seção</th><th>Qtd</th><th>Vendas</th><th>Custo</th><th>Lucro bruto</th><th>Margem</th></tr></thead><tbody>
        ${mostra.map((x) => cru(html`<tr class="${x.lucro < 0 || x.secao === SEM_SECAO ? "problema" : ""}"><td class="num">${x.codigo}</td><td>${x.descricao}</td>
          <td><a href="#/fechamento/mes/${mes}/revisar?${qs({ secao: "TODAS", q: x.codigo })}" title="corrigir a seção">${x.secao}</a></td><td class="num">${qtdTxt(+x.qtd.toFixed(6))}</td>
          <td class="num">${rs(x.vendas)}</td><td class="num">${rs(x.custo)}</td><td class="num ${x.lucro < 0 ? "ger-ruim" : ""}">${rs(x.lucro)}</td><td class="num">${x.margem !== null ? pct(x.margem) : "—"}</td></tr>`))}</tbody></table></div>
      ${!busca ? cru(html`<h2>Por dia</h2><table class="tabela fech-estreita"><thead><tr><th>Dia</th><th>Vendas</th></tr></thead>
        ${dd.vendas.por_dia.map(([dia, v]) => cru(html`<tr><td><a href="#/gerencial?${qs(f.args({ periodo: "dia", dia, mes: "", ini: "", fim: "" }))}">${dataBr(dia)}</a></td><td class="num">${rs(v)}</td></tr>`))}</table>`) : ""}
      <p class="nota">${NOTA}</p>`;
  } else {
    const notas = new Map();
    for (const it of b.itens) {
      if (membros && !membros.has(it.secao)) continue;
      if (busca && !normalizar(it.descricao).includes(busca) && busca !== it.codigo && !normalizar(it.fornecedor).includes(busca)) continue;
      if (!notas.has(it.nota)) notas.set(it.nota, { id: it.nota, mes: it.mes, fornecedor: it.fornecedor, numero: it.numero, emissao: it.emissao, operacao: it.operacao, total: 0, bonificacao: 0, itens: 0, secoes: new Set() });
      const n = notas.get(it.nota);
      n[it.bonificacao ? "bonificacao" : "total"] += it.total; n.itens++; n.secoes.add(it.secao);
    }
    const lista = [...notas.values()].sort((x, y) => { const ex = String(x.emissao || ""), ey = String(y.emissao || ""); return ex < ey ? -1 : ex > ey ? 1 : x.fornecedor < y.fornecedor ? -1 : x.fornecedor > y.fornecedor ? 1 : 0; });
    tela.innerHTML = html`${cabecalho({ mes })}<h1>Notas de compra — ${p.rotulo()}${f.secao ? ` · ${f.secao}` : ""}</h1>
      ${nota(html`Origem: relatório de entradas do Siscomsoft importado no <a href="#/fechamento/mes/${mes}/fornecedores">Fechamento do mês</a> (clique na nota para ver os itens).
        Num período menor que o mês, entram as notas emitidas nas datas do período. ${voltar}`)}
      ${formBusca("Produto ou fornecedor")}
      <p><b>${lista.length}</b> nota(s) · compras R$ <b>${rs(lista.reduce((s, n) => s + n.total, 0))}</b>${f.secao ? ` (só os itens de ${f.secao})` : ""}</p>
      <div class="rolagem"><table class="tabela"><thead><tr><th>Emissão</th><th>Fornecedor</th><th>Nota</th><th>Operação</th><th>Itens</th><th>Seções</th><th>Compras</th><th>Bonificação</th></tr></thead><tbody>
        ${lista.map((n) => cru(html`<tr><td>${dataBr(n.emissao)}</td><td>${n.fornecedor}</td><td><a href="#/fechamento/mes/${n.mes}/nota/${n.id}">${n.numero}</a></td><td><small>${n.operacao}</small></td>
          <td class="num">${n.itens}</td><td><small>${[...n.secoes].sort().join(", ")}</small></td><td class="num">${rs(n.total)}</td><td class="num">${n.bonificacao ? rs(n.bonificacao) : ""}</td></tr>`))}</tbody></table></div>
      <p class="nota">${NOTA}</p>`;
  }
  $("#busca", tela).onsubmit = (ev) => { ev.preventDefault(); ir(`gerencial/detalhe/${tipo}?${qs({ ...a, q: ev.currentTarget.q.value.trim() })}`); };
});

// ------------------------------------------------------------- metas

const formMes = (mes) => cru(html`<form class="em-linha nao-imprimir" id="form-mes"><label>Mês <input type="month" name="mes" value="${mes}" class="campo-curto"></label></form>`);
const ligarMes = (tela, caminho) => { const fm = $("#form-mes", tela); if (fm) fm.mes.onchange = () => ir(`${caminho}?mes=${fm.mes.value}`); };
export function lerDinheiro(txt) {
  let t = String(txt || "").trim().replace("R$", "").trim();
  if (/^-?\d{1,3}(\.\d{3})+$/.test(t)) t = t.replaceAll(".", "");          // “1.500” = mil e quinhentos
  return t ? L.centavos(t) : null;
}

rota("gerencial/metas", "Metas — Painel gerencial", "gerencial", async (tela, _p, q) => {
  const mes = mesValido(q.mes), metas = await d.metas(), secs = (await d.secoes()).filter((s) => s !== "USO E CONSUMO"), ed = sessao.podeEditar();
  const vm = d.meta(metas, "vendas_mes");
  tela.innerHTML = html`${cabecalho({ lancar: "metas", mes })}<h1>🎯 Metas</h1>
    ${nota(html`Valem para todos os meses. A meta da <b>loja</b> vale para as seções sem meta própria. Deixe em branco para não ter meta. A meta de vendas é comparada com a projeção do mês.`)}
    <form id="form-metas"><p><label>${d.METAS.vendas_mes} <input class="campo-curto num" name="vendas_mes|" inputmode="decimal" value="${vm !== undefined ? rs(vm) : ""}" placeholder="ex.: 900.000,00"></label></p>
    <div class="rolagem"><table class="tabela fech-estreita"><thead><tr><th>Seção</th><th>${d.METAS.margem_min}</th><th>${d.METAS.mc_min}</th><th>${d.METAS.perda_max}</th></tr></thead><tbody>
      ${["", ...secs].map((s) => cru(html`<tr><td><b>${s || "LOJA (padrão)"}</b></td>${["margem_min", "mc_min", "perda_max"].map((k) => { const v = d.meta(metas, k, s);
        return cru(html`<td><input class="campo-curto num" name="${k}|${s}" inputmode="decimal" style="width:90px" value="${v !== undefined ? I.pctTxt(v).slice(0, -1) : ""}" placeholder="%"></td>`); })}</tr>`))}</tbody></table></div>
    ${ed ? cru('<p><button class="botao-pequeno destaque" type="submit">Gravar metas</button></p>') : ""}</form>`;
  $("#form-metas", tela).onsubmit = (ev) => {
    ev.preventDefault();
    const fm = ev.currentTarget;
    acao(fm.querySelector("button"), async () => {
      const ruins = [];
      let n = 0;
      for (const chave of Object.keys(d.METAS)) for (const s of chave === "vendas_mes" ? [""] : ["", ...secs]) {
        const txt = String(fm.elements[`${chave}|${s}`].value || "").trim();
        let v, ok;
        if (chave === "vendas_mes") { v = txt ? lerDinheiro(txt) : null; ok = v === null ? !txt : v > 0; }
        else { v = txt ? I.lerPct(txt) : null; ok = !txt || v !== null; }
        if (!ok) { ruins.push(`${d.METAS[chave]} ${s || "loja"}`); continue; }
        n += (await d.definirMeta(chave, s, v)) ? 1 : 0;
      }
      for (const r of ruins) avisarDepois(`Valor inválido: ${r}.`, "erro");
      avisarDepois(`Metas gravadas (${n} alteração(ões)).`, "ok");
      ir(`gerencial/metas?mes=${mes}`);
    });
  };
});

// ------------------------------------------------------------- perdas e quebras

function tabelaPerdas(lista, comExcluir) {
  return html`<div class="rolagem"><table class="tabela"><thead><tr><th>Data</th><th>Produto</th><th>Seção</th><th>Qtd</th><th>Custo un.</th><th>Valor</th><th>Motivo</th><th>Responsável</th><th>Foto</th>${comExcluir ? cru("<th></th>") : ""}</tr></thead><tbody>
    ${lista.length ? lista.map((x) => cru(html`<tr><td>${dataBr(x.data)}</td><td>${x.codigo} — ${x.descricao}${x.observacao ? cru(html`<br><small>${x.observacao}</small>`) : ""}</td>
      <td>${x.secao}</td><td class="num">${qtdTxt(x.qtd)}</td><td class="num">${rs(x.custo_unit)}</td><td class="num"><b>${rs(x.valor)}</b></td><td>${x.motivo}</td><td>${x.responsavel}</td>
      <td>${x.foto ? cru(html`<a href="#" data-foto="${x.foto}" title="ver a foto">📷</a>`) : ""}</td>
      ${comExcluir ? cru(html`<td><button type="button" class="botao-pequeno perigo" data-excluir="${x.id}" title="Excluir">🗑</button></td>`) : ""}</tr>`))
      : cru(`<tr><td colspan="${comExcluir ? 10 : 9}" class="nota">Nenhuma perda lançada neste mês.</td></tr>`)}</tbody></table></div>`;
}
const ligarFotos = (tela) => $$("[data-foto]", tela).forEach((a) => { a.onclick = (ev) => { ev.preventDefault(); acao(a, () => d.abrirFoto(a.dataset.foto)); }; });

/** Confere uma perda (do formulário ou de uma linha da planilha) → [dados, erros]. */
export async function validarPerda(fo) {
  const erros = [], data = String(fo.data || "");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(data) || isNaN(Date.parse(data))) erros.push("Data inválida.");
  const cod = String(fo.codigo || "").trim();
  const prod = /^\d{1,20}$/.test(cod) ? await d.catalogo("", [cod]) : [];
  if (!prod.length) erros.push(`Produto “${cod}” não encontrado nos relatórios importados (use a busca).`);
  const qtd = d.lerQtd(fo.qtd);
  if (qtd === null) erros.push("Quantidade inválida.");
  const custo = String(fo.custo_unit || "").trim() ? lerDinheiro(fo.custo_unit) : prod.length ? prod[0].custo_unit : null;
  if (custo === null || custo < 0) erros.push("Custo unitário inválido.");
  if (!d.MOTIVOS_PERDA.includes(fo.motivo)) erros.push("Escolha o motivo.");
  const secao = fo.secao || (prod.length ? prod[0].secao : "");
  if (!(await d.secoes()).includes(secao) && secao !== SEM_SECAO) erros.push("Seção inválida.");
  if (erros.length) return [null, erros];
  return [{ data, codigo: cod, descricao: prod[0].descricao, secao, qtd, custo_unit: custo, valor: d.valorDaPerda(qtd, custo), motivo: fo.motivo,
    responsavel: String(fo.responsavel || "").trim().slice(0, 60), observacao: String(fo.observacao || "").trim().slice(0, 300) }, []];
}
const FOTO_MAX = 8 * 1024 * 1024;
async function conferirFoto(arq) {
  if (!arq) return [null, null];
  const ext = (arq.name.match(/\.[^.]+$/) || [""])[0].toLowerCase();
  if (![".jpg", ".jpeg", ".png", ".webp"].includes(ext)) return [null, "A foto tem de ser .jpg, .png ou .webp."];
  if (arq.size > FOTO_MAX) return [null, "A foto passa de 8 MB."];
  const b = new Uint8Array(await arq.slice(0, 12).arrayBuffer());
  const jpg = b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff, png = b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47, webp = String.fromCharCode(...b.slice(8, 12)) === "WEBP";
  if (!jpg && !png && !webp) return [null, "O arquivo não parece uma foto."];
  return [arq, null];
}

rota("gerencial/perdas", "Perdas e quebras", "gerencial", async (tela, _p, q) => {
  const mes = mesValido(q.mes), [ini, fim] = [`${mes}-01`, I.Periodo.doMes(mes).fim], filtroSecao = q.secao || "";
  const [todas, secoes, fech] = await Promise.all([d.perdas(ini, fim), d.secoes(), fd.importacao(mes, "saidas")]);
  const lista = todas.filter((x) => !filtroSecao || x.secao === filtroSecao);
  const porSecao = new Map(), porMotivo = new Map();
  for (const x of lista) { porSecao.set(x.secao, (porSecao.get(x.secao) || 0) + x.valor); porMotivo.set(x.motivo, (porMotivo.get(x.motivo) || 0) + x.valor); }
  let vendas = {};
  if (fech) { const res = await fd.resumoDoMes(mes); vendas = Object.fromEntries(res.linhas.filter((l) => !l.fora_margem && l.secao !== SEM_SECAO && l.vendas > 0).map((l) => [l.secao, l.vendas])); }
  const ed = sessao.podeEditar(), ord = (m) => [...m].sort((a, b) => b[1] - a[1]), total = lista.reduce((s, x) => s + x.valor, 0);
  tela.innerHTML = html`${cabecalho({ lancar: "perdas", mes })}<h1>🗑 Perdas e quebras — ${mesTxt(mes)}</h1>${formMes(mes)}
    ${ed ? cru(html`<details class="ger-bloco" open><summary><b>Lançar perda</b></summary><form class="ger-form" id="form-perda">
      <label>Data <input type="date" name="data" value="${hojeIso()}" required></label>
      <label class="largo">Produto (código ou nome) <input id="busca" autocomplete="off" placeholder="digite 3 letras ou o código…"><input type="hidden" name="codigo" id="codigo">
        <div id="sugestoes" class="ger-sugestoes"></div><small id="escolhido" class="nota" style="text-align:left"></small></label>
      <label>Seção <select name="secao" id="secao"><option value="">(automática)</option>${secoes.map((s) => cru(html`<option>${s}</option>`))}</select></label>
      <label>Quantidade <input name="qtd" id="qtd" inputmode="decimal" required placeholder="ex.: 2,5"></label>
      <label>Custo unitário (R$) <input name="custo_unit" id="custo" inputmode="decimal" placeholder="do último relatório"></label>
      <label>Valor <output id="valor" class="ger-valor">—</output></label>
      <label>Motivo <select name="motivo" required><option value="">—</option>${d.MOTIVOS_PERDA.map((m) => cru(html`<option>${m}</option>`))}</select></label>
      <label>Responsável <input name="responsavel" maxlength="60"></label>
      <label class="largo">Observação <input name="observacao" maxlength="300"></label>
      <label>Foto (opcional) <input type="file" name="foto" accept="image/jpeg,image/png,image/webp" capture="environment"></label>
      <div class="largo"><button class="botao-pequeno destaque" type="submit">Lançar perda</button></div></form></details>
    <details class="ger-bloco"><summary><b>Importar várias por planilha</b></summary>
      ${nota(html`Planilha .xlsx ou .ods com os títulos na 1ª linha: <b>Data</b> · <b>Código</b> · <b>Quantidade</b> · Custo unitário (opcional — em branco usa o do último relatório) ·
        <b>Motivo</b> · Responsável · Observação. Motivos: ${d.MOTIVOS_PERDA.join(", ")}. Antes de gravar aparece a prévia.`)}
      <form class="em-linha" id="form-planilha"><input type="file" name="planilha" accept=".xlsx,.ods" required> <button class="botao-pequeno" type="submit">Ver prévia</button></form></details>`) : ""}
    <h2>Lançadas no mês${filtroSecao ? cru(html` — ${filtroSecao} <small><a href="#/gerencial/perdas?mes=${mes}">ver todas</a></small>`) : ""} — total R$ ${rs(total)}</h2>
    ${porSecao.size ? cru(html`<div class="ger-duas"><table class="tabela"><thead><tr><th>Seção</th><th>Perdas</th><th>% da venda da seção</th></tr></thead><tbody>
      ${ord(porSecao).map(([s, v]) => cru(html`<tr><td>${s}</td><td class="num">${rs(v)}</td><td class="num">${vendas[s] ? pct2((v / vendas[s]) * 100) : "—"}</td></tr>`))}</tbody></table>
      <table class="tabela"><thead><tr><th>Motivo</th><th>Perdas</th></tr></thead><tbody>${ord(porMotivo).map(([m, v]) => cru(html`<tr><td>${m}</td><td class="num">${rs(v)}</td></tr>`))}</tbody></table></div>`) : ""}
    ${cru(tabelaPerdas(lista, ed))}`;
  ligarMes(tela, "gerencial/perdas");
  ligarFotos(tela);
  $$("[data-excluir]", tela).forEach((b) => { b.onclick = () => acao(b, async () => {
    if (!(await confirmar("Excluir esta perda? (fica na auditoria)", "Excluir"))) return;
    const x = await d.perda(+b.dataset.excluir);
    await d.excluirPerda(+b.dataset.excluir);
    avisarDepois(`Perda excluída: ${x ? x.descricao : ""} (fica na auditoria).`, "ok");
    ir(`gerencial/perdas?${qs({ mes, secao: filtroSecao })}`);
  }); });
  if (!ed) return;
  const fm = $("#form-perda", tela), busca = $("#busca", tela), caixa = $("#sugestoes", tela), cod = $("#codigo", tela);
  const num = (s) => { s = String(s || "").trim(); if (s.includes(",")) s = s.replaceAll(".", "").replace(",", "."); return parseFloat(s); };
  const recalc = () => { const qv = num(fm.qtd.value), c = num(fm.custo_unit.value);
    $("#valor", tela).textContent = qv > 0 && c >= 0 ? "R$ " + (qv * c).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : "—"; };
  fm.qtd.oninput = recalc; fm.custo_unit.oninput = recalc;
  let tempo = null, vez = 0;
  busca.oninput = () => {
    clearTimeout(tempo); cod.value = "";
    const t = busca.value.trim();
    if (t.length < 2) { caixa.innerHTML = ""; return; }
    tempo = setTimeout(async () => {
      const minha = ++vez, lista = await d.catalogo(t.slice(0, 60));
      if (minha !== vez) return;
      caixa.innerHTML = lista.length ? "" : "Nenhum produto encontrado nos relatórios importados.";
      for (const pr of lista) {
        const b = document.createElement("button");
        b.type = "button"; b.textContent = `${pr.codigo} — ${pr.descricao} (${pr.secao}, custo ${pr.custo_txt})`;
        b.onclick = () => { cod.value = pr.codigo; busca.value = `${pr.codigo} — ${pr.descricao}`; fm.custo_unit.value = pr.custo_txt;
          $("#escolhido", tela).textContent = "Seção automática: " + pr.secao; fm.secao.value = ""; caixa.innerHTML = ""; recalc(); fm.qtd.focus(); };
        caixa.appendChild(b);
      }
    }, 250);
  };
  fm.onsubmit = (ev) => { ev.preventDefault(); acao(fm.querySelector("button[type=submit]"), async () => {
    const o = Object.fromEntries([...new FormData(fm)].filter(([k]) => k !== "foto"));
    if (!o.codigo && /^\d{1,20}$/.test(busca.value.trim())) o.codigo = busca.value.trim();
    const [dados, erros] = await validarPerda(o);
    const [foto, erroFoto] = await conferirFoto(fm.foto.files[0]);
    if (erroFoto) erros.push(erroFoto);
    if (erros.length) { avisar(erros.join(" "), "erro"); return; }
    dados.foto = foto ? await d.salvarFoto(foto) : "";
    await d.criarPerda(dados);
    avisarDepois(`Perda lançada: ${dados.descricao} — R$ ${rs(dados.valor)} (${dados.secao}).`, "ok");
    ir(`gerencial/perdas?mes=${dados.data.slice(0, 7)}`);
  }); };
  const fp = $("#form-planilha", tela);
  fp.onsubmit = (ev) => { ev.preventDefault(); acao(fp.querySelector("button"), async () => {
    const arq = fp.planilha.files[0];
    if (!arq || !/\.(xlsx|ods)$/i.test(arq.name)) { avisar("Envie uma planilha .xlsx ou .ods.", "erro"); return; }
    let plano;
    try { plano = await planejarImportacao(linhasDaPlanilha(await arq.arrayBuffer())); } catch (e) { avisar(`Não consegui ler a planilha: ${e.message || e}`, "erro"); return; }
    pendente = plano;
    ir("gerencial/perdas/previa");
  }); };
});

// ---- importação em lote (planilha) → prévia → gravar

let pendente = null;             // a prévia fica só na memória deste navegador até gravar ou cancelar
const COLUNAS_PERDA = { DATA: "data", CODIGO: "codigo", COD: "codigo", QTD: "qtd", QUANTIDADE: "qtd", CUSTO: "custo_unit", "CUSTO UNITARIO": "custo_unit",
  MOTIVO: "motivo", RESPONSAVEL: "responsavel", OBSERVACAO: "observacao", OBS: "observacao" };

export function linhasDaPlanilha(buf) {
  const wb = XLSX().read(buf, { type: "array", cellDates: true });
  const ws = wb.Sheets[wb.SheetNames[0]];
  return XLSX().utils.sheet_to_json(ws, { header: 1, raw: true, defval: null });
}
const isoLocal = (dt) => `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, "0")}-${String(dt.getDate()).padStart(2, "0")}`;
export function txtCelula(v) {
  if (v instanceof Date) return isoLocal(new Date(v.getTime() + 30000));     // SheetJS pode vir alguns segundos antes da meia-noite
  if (typeof v === "number") return Number.isInteger(v) ? String(v) : v.toFixed(4).replace(/0+$/, "").replace(/\.$/, "").replace(".", ",");
  const t = String(v ?? "").trim();
  const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(t);
  return m ? `${m[3]}-${m[2]}-${m[1]}` : /^\d{4}-\d{2}-\d{2}/.test(t) ? t.slice(0, 10) : t;
}
export async function planejarImportacao(linhas) {
  let cab = null;
  const plano = [];
  for (const [i, lin] of linhas.entries()) {
    const textos = (lin || []).map((v) => normalizar(String(v ?? "")));
    if (!cab) {
      if (textos.includes("CODIGO") || textos.includes("COD")) cab = Object.fromEntries(textos.map((t, j) => [j, COLUNAS_PERDA[t]]).filter(([, c]) => c));
      continue;
    }
    if (!(lin || []).some((v) => String(v ?? "").trim())) continue;
    const f = Object.fromEntries(Object.entries(cab).map(([j, campo]) => [campo, +j < lin.length ? txtCelula(lin[+j]) : ""]));
    const mot = normalizar(f.motivo || "");
    f.motivo = d.MOTIVOS_PERDA.find((m) => normalizar(m) === mot || normalizar(m).startsWith(mot || "#")) || f.motivo || "";
    const [dados, erros] = await validarPerda(f);
    plano.push({ linha: i + 1, dados, erros, codigo: f.codigo || "", bruto: f });
  }
  if (!cab) throw new Error("Não achei a linha de títulos (precisa ter a coluna “Código”).");
  return plano;
}

rota("gerencial/perdas/previa", "Prévia da importação de perdas", "gerencial", async (tela) => {
  if (!pendente) { avisarDepois("A prévia expirou. Envie a planilha de novo.", "erro"); ir("gerencial/perdas"); return; }
  const plano = pendente, ok = plano.filter((x) => x.dados), ruins = plano.length - ok.length, total = ok.reduce((s, x) => s + x.dados.valor, 0);
  tela.innerHTML = html`${cabecalho({ lancar: "perdas", mes: hojeIso().slice(0, 7) })}<h1>Prévia: importação de perdas</h1>
    <p><b>${ok.length}</b> linha(s) prontas para gravar (R$ ${rs(total)})${ruins ? cru(html`, <b class="vermelho">${ruins}</b> com erro (serão ignoradas)`) : ""}. <b>Nada foi gravado ainda.</b></p>
    <div class="rolagem"><table class="tabela"><thead><tr><th>Linha</th><th>Situação</th><th>Data</th><th>Produto</th><th>Seção</th><th>Qtd</th><th>Custo un.</th><th>Valor</th><th>Motivo</th></tr></thead><tbody>
      ${plano.map((x) => { const y = x.dados; return cru(html`<tr class="${y ? "" : "problema"}"><td class="num">${x.linha}</td><td>${y ? "ok" : x.erros.join(" ")}</td>
        ${y ? cru(html`<td>${dataBr(y.data)}</td><td>${y.codigo} — ${y.descricao}</td><td>${y.secao}</td><td class="num">${qtdTxt(y.qtd)}</td><td class="num">${rs(y.custo_unit)}</td><td class="num">${rs(y.valor)}</td><td>${y.motivo}</td>`)
          : cru(html`<td colspan="7">${x.bruto.data || ""} · ${x.codigo} · ${x.bruto.qtd || ""} · ${x.bruto.motivo || ""}</td>`)}</tr>`); })}</tbody></table></div>
    <p class="botoes-linha">${ok.length ? cru(html`<button class="botao-pequeno destaque" id="gravar" type="button">Gravar ${ok.length} perda(s)</button>`) : ""} <button class="botao-pequeno" id="cancelar" type="button">Cancelar</button></p>`;
  $("#cancelar", tela).onclick = () => { pendente = null; avisarDepois("Importação cancelada. Nada foi gravado.", "ok"); ir("gerencial/perdas"); };
  const g = $("#gravar", tela);
  if (g) g.onclick = () => acao(g, async () => {
    const lista = ok.map((x) => x.dados);
    pendente = null;
    await d.criarPerdas(lista);
    avisarDepois(`${lista.length} perda(s) importada(s).`, "ok");
    ir(`gerencial/perdas?mes=${lista[0].data.slice(0, 7)}`);
  });
});

// ------------------------------------------------------------- despesas

const CATEGORIAS = ["Aluguel", "Energia", "Água", "Internet/telefone", "Contador", "Sistema", "Manutenção", "Impostos", "Embalagens", "Combustível", "Marketing", "Tarifas bancárias", "Outros"];
export async function validarDespesa(fo, secoes) {
  const erros = [], comp = String(fo.competencia || "");
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(comp)) erros.push("Mês de competência inválido.");
  const desc = String(fo.descricao || "").trim().slice(0, 120);
  if (!desc) erros.push("Informe a descrição.");
  const valor = lerDinheiro(fo.valor);
  if (valor === null || valor <= 0) erros.push("Valor inválido.");
  if (!d.TIPOS_DESPESA.includes(fo.tipo)) erros.push("Escolha FIXA ou VARIÁVEL.");
  const rateio = fo.rateio || "vendas";
  if (!d.RATEIOS[rateio]) erros.push("Rateio inválido.");
  const pcts = {};
  if (rateio === "manual") {
    for (const s of secoes) { const v = I.lerPct(fo[`pct_${s}`]); if (v === null) erros.push(`Percentual inválido em ${s}.`); else if (v) pcts[s] = v; }
    const soma = Object.values(pcts).reduce((a, b) => a + b, 0);
    if (soma !== I.TOTAL_PCT && !erros.some((e) => e.includes("Percentual"))) erros.push(`Os percentuais do rateio somam ${I.pctTxt(soma)}: precisam somar 100,00%.`);
  }
  const data = String(fo.data || "").trim();
  if (data && (!/^\d{4}-\d{2}-\d{2}$/.test(data) || isNaN(Date.parse(data)))) erros.push("Data inválida.");
  if (erros.length) return [null, erros];
  return [{ competencia: comp, data: data || null, descricao: desc, categoria: String(fo.categoria || "").trim().slice(0, 60), empresa: String(fo.empresa || "").trim().slice(0, 40),
    valor, tipo: fo.tipo, rateio, pcts }, []];
}
async function vendasPorSecao(mes) {
  if (!(await fd.importacao(mes, "saidas"))) return {};
  const res = await fd.resumoDoMes(mes);
  return Object.fromEntries(res.linhas.filter((l) => !l.fora_margem && l.secao !== SEM_SECAO && l.vendas > 0).map((l) => [l.secao, l.vendas]));
}

rota("gerencial/despesas", "Despesas — Painel gerencial", "gerencial", async (tela, _p, q) => {
  const mes = mesValido(q.mes), fo = await import("../folha/dados.js");
  const [lista, vendas, secs, emps] = await Promise.all([d.despesas(mes), vendasPorSecao(mes), d.secoes(), fo.empresas()]);
  const totalSecao = Object.fromEntries(secs.map((s) => [s, 0]));
  let semRateio = 0;
  for (const x of lista) {
    x.rateado = I.rateioDaDespesa(x, vendas);
    if (!Object.keys(x.rateado).length) semRateio += x.valor;
    for (const [s, v] of Object.entries(x.rateado)) totalSecao[s] = (totalSecao[s] || 0) + v;
  }
  const e = /^\d+$/.test(q.editar || "") ? await d.despesa(+q.editar) : null, ed = sessao.podeEditar();
  const total = lista.reduce((s, x) => s + x.valor, 0), fixas = lista.filter((x) => x.tipo === "FIXA").reduce((s, x) => s + x.valor, 0);
  tela.innerHTML = html`${cabecalho({ lancar: "despesas", mes })}<h1>💸 Despesas — ${mesTxt(mes)}</h1>${formMes(mes)}
    ${ed ? cru(html`<details class="ger-bloco" open><summary><b>${e ? "Editar despesa" : "Lançar despesa"}</b></summary><form class="ger-form" id="form-despesa">
      <label>Competência <input type="month" name="competencia" value="${e ? e.competencia : mes}" required></label>
      <label class="largo">Descrição <input name="descricao" maxlength="120" required value="${e ? e.descricao : ""}" placeholder="ex.: Energia elétrica"></label>
      <label>Categoria <input name="categoria" maxlength="60" value="${e ? e.categoria : ""}" placeholder="ex.: Energia" list="cats"></label>
      <datalist id="cats">${CATEGORIAS.map((c) => cru(html`<option>${c}</option>`))}</datalist>
      <label>Empresa <select name="empresa"><option value=""></option>${emps.map((x) => cru(html`<option ${e && e.empresa === x.nome ? "selected" : ""}>${x.nome}</option>`))}</select></label>
      <label>Valor (R$) <input name="valor" inputmode="decimal" required value="${e ? rs(e.valor) : ""}"></label>
      <label>Data (opcional) <input type="date" name="data" value="${e ? e.data || "" : ""}"></label>
      <label>Tipo ${d.TIPOS_DESPESA.map((t) => cru(html`<span class="ger-radio"><input type="radio" name="tipo" value="${t}" required ${e && e.tipo === t ? "checked" : ""}> ${t}</span>`))}</label>
      <label class="largo">Rateio por seção <select name="rateio" id="rateio">${Object.entries(d.RATEIOS).map(([k, v]) => cru(html`<option value="${k}" ${e && e.rateio === k ? "selected" : ""}>${v}</option>`))}</select></label>
      <div class="largo" id="pcts" ${e && e.rateio === "manual" ? "" : "hidden"}>${nota(html`Percentual de cada seção (tem de somar 100%): <b id="soma-pct">0,00%</b>`)}
        <div class="ger-pcts">${secs.map((s) => cru(html`<label>${s} <input name="pct_${s}" class="pct" inputmode="decimal" value="${e && e.pcts[s] ? I.pctTxt(e.pcts[s]).slice(0, -1) : ""}" placeholder="0"></label>`))}</div></div>
      <div class="largo"><button class="botao-pequeno destaque" type="submit">${e ? "Salvar" : "Lançar despesa"}</button> ${e ? cru(html`<a class="botao-pequeno" href="#/gerencial/despesas?mes=${mes}">Cancelar edição</a>`) : ""}</div></form></details>
    <p><button type="button" class="botao-pequeno" id="copiar-fixas" title="Lança neste mês as despesas FIXAS do mês anterior (dá para editar depois)">⟳ Copiar despesas fixas do mês anterior</button></p>`) : ""}
    <h2>Despesas do mês — R$ ${rs(total)} <small class="nota">(fixas R$ ${rs(fixas)} · variáveis R$ ${rs(total - fixas)})</small></h2>
    ${!Object.keys(vendas).length ? cru('<div class="flash flash-aviso">As saídas deste mês ainda não foram importadas no Fechamento do mês: o rateio automático (pelas vendas) só aparece depois.</div>') : ""}
    <div class="rolagem"><table class="tabela"><thead><tr><th>Descrição</th><th>Categoria</th><th>Tipo</th><th>Valor</th><th>Rateio</th><th></th></tr></thead><tbody>
      ${lista.length ? lista.map((x) => cru(html`<tr><td><b>${x.descricao}</b>${x.empresa ? cru(html`<br><small>${x.empresa}</small>`) : ""}${x.data ? cru(html`<br><small>${dataBr(x.data)}</small>`) : ""}</td>
        <td>${x.categoria}</td><td><span class="selo ${x.tipo === "FIXA" ? "ok" : "revisar"}">${x.tipo}</span></td><td class="num"><b>${rs(x.valor)}</b></td>
        <td><small>${x.rateio === "manual" ? "manual" : "pelas vendas"}: ${Object.keys(x.rateado).length ? Object.entries(x.rateado).map((kv, i) => [kv, i]).sort((a, b) => b[0][1] - a[0][1] || a[1] - b[1]).map(([[s, v]]) => `${s} ${rs(v)}`).join(" · ") : "—"}</small></td>
        <td class="nowrap">${ed ? cru(html`<a class="botao-pequeno" href="#/gerencial/despesas?mes=${mes}&editar=${x.id}">Editar</a> <button type="button" class="botao-pequeno perigo" data-excluir="${x.id}" title="Excluir">🗑</button>`) : ""}</td></tr>`))
        : cru('<tr><td colspan="6" class="nota">Nenhuma despesa lançada neste mês.</td></tr>')}</tbody></table></div>
    ${lista.length ? cru(html`<h2>Despesas rateadas por seção</h2><table class="tabela fech-estreita"><thead><tr><th>Seção</th><th>Despesas</th></tr></thead><tbody>
      ${secs.filter((s) => totalSecao[s]).map((s) => cru(html`<tr><td>${s}</td><td class="num">${rs(totalSecao[s])}</td></tr>`))}
      ${semRateio ? cru(html`<tr class="problema"><td>Sem rateio (faltam as vendas do mês)</td><td class="num">${rs(semRateio)}</td></tr>`) : ""}</tbody></table>`) : ""}`;
  ligarMes(tela, "gerencial/despesas");
  $$("[data-excluir]", tela).forEach((b) => { b.onclick = () => acao(b, async () => {
    if (!(await confirmar("Excluir esta despesa? (fica na auditoria)", "Excluir"))) return;
    const x = await d.despesa(+b.dataset.excluir);
    await d.excluirDespesa(+b.dataset.excluir);
    avisarDepois(`Despesa excluída: ${x ? x.descricao : ""} (fica na auditoria).`, "ok");
    ir(`gerencial/despesas?mes=${mes}`);
  }); });
  if (!ed) return;
  const fm = $("#form-despesa", tela), sel = fm.rateio, soma = $("#soma-pct", tela);
  const atual = () => { $("#pcts", tela).hidden = sel.value !== "manual"; let t = 0;
    $$(".pct", fm).forEach((i) => { const v = parseFloat((i.value || "0").replace(",", ".")); if (!isNaN(v)) t += v; });
    soma.textContent = t.toFixed(2).replace(".", ",") + "%"; soma.className = Math.abs(t - 100) < 0.005 ? "verde" : "vermelho"; };
  sel.onchange = atual; $$(".pct", fm).forEach((i) => { i.oninput = atual; }); atual();
  fm.onsubmit = (ev) => { ev.preventDefault(); acao(fm.querySelector("button[type=submit]"), async () => {
    const [x, erros] = await validarDespesa(Object.fromEntries(new FormData(fm)), secs);
    if (erros.length) { avisar(erros.join(" "), "erro"); return; }
    if (e) { await d.alterarDespesa(e.id, x); avisarDepois("Despesa alterada.", "ok"); }
    else { await d.criarDespesa(x); avisarDepois(`Despesa lançada: ${x.descricao} — R$ ${rs(x.valor)}.`, "ok"); }
    ir(`gerencial/despesas?mes=${x.competencia}`);
  }); };
  $("#copiar-fixas", tela).onclick = (ev) => acao(ev.currentTarget, async () => {
    const ant = d.mesVizinho(mes, -1), nn = await d.copiarFixas(ant, mes);
    avisarDepois(nn ? `${nn} despesa(s) fixa(s) de ${ant.slice(5)}/${ant.slice(0, 4)} copiada(s) para este mês.` : "O mês anterior não tem despesas fixas.", nn ? "ok" : "aviso");
    ir(`gerencial/despesas?mes=${mes}`);
  });
});

// ------------------------------------------------------------- folha por setor → seção

export async function folhaDoMes(mes) {
  return d.folhaDoPeriodo(I.Periodo.doMes(mes), "", await vendasPorSecao(mes));
}
rota("gerencial/folha", "Folha por seção — Painel gerencial", "gerencial", async (tela, _p, q) => {
  const mes = mesValido(q.mes), p = I.Periodo.doMes(mes), fdr = await import("../funcionarios/dados.js"), rg = await import("../../rh/regras.js");
  const [secs, dePara, funcs, fo, vendas] = await Promise.all([d.secoes(), d.setorSecao(), fdr.todos(), folhaDoMes(mes), vendasPorSecao(mes)]);
  const setores = new Map();
  for (const x of funcs.filter((x) => A.ativoNoPeriodo(rg, x, p))) {
    const k = I.chaveSetor(x.setor || "");
    if (!setores.has(k)) setores.set(k, { setor: k, pessoas: 0 });
    setores.get(k).pessoas++;
  }
  for (const s of setores.values()) { s.secao = dePara[s.setor] || I.secaoPadraoDoSetor(s.setor, secs); s.gravado = s.setor in dePara; }
  const lista = [...setores.values()].sort((a, b) => (a.setor < b.setor ? -1 : a.setor > b.setor ? 1 : 0)), ed = sessao.podeEditar();
  tela.innerHTML = html`${cabecalho({ lancar: "folha", mes })}<h1>👥 Folha por seção — ${mesTxt(mes)}</h1>${formMes(mes)}
    ${nota(html`Vem da <b>Gestão de Folha</b> (valor total a receber de cada funcionário no mês = folha + gratificação) e do <b>setor</b> do cadastro do funcionário.
      Setor que não é uma seção (administrativo, frente de loja, sem setor) fica em <b>GERAL</b> e é rateado pelas vendas das seções.`)}
    <h2>Setor do cadastro → seção</h2><form id="form-depara"><table class="tabela fech-estreita"><thead><tr><th>Setor no cadastro</th><th>Pessoas ativas</th><th>Seção</th></tr></thead><tbody>
      ${lista.map((s) => cru(html`<tr class="${s.setor === I.SEM_SETOR ? "problema" : ""}"><td><b>${s.setor}</b>${s.setor === I.SEM_SETOR ? cru("<br><small>preencha o setor no cadastro do funcionário</small>") : ""}</td>
        <td class="num">${s.pessoas}</td><td><select name="setor:${s.setor}" class="campo-curto" ${ed ? "" : "disabled"}><option value="${I.GERAL}" ${s.secao === I.GERAL ? "selected" : ""}>GERAL (rateio pelas vendas)</option>
          ${secs.map((x) => cru(html`<option ${s.secao === x ? "selected" : ""}>${x}</option>`))}</select> ${s.gravado ? "" : cru("<small>sugestão</small>")}</td></tr>`))}</tbody></table>
      ${ed ? cru('<p><button class="botao-pequeno destaque" type="submit">Gravar de-para</button></p>') : ""}</form>
    <h2>Folha do mês por seção</h2>
    ${!fo.por_setor.length ? nota(`Nenhum lançamento na Gestão de Folha para ${mesTxt(mes)}.`) : cru(html`
      ${fo.geral && !Object.keys(vendas).length ? cru(html`<div class="flash flash-aviso">GERAL R$ ${rs(fo.geral)} ainda não foi rateado: faltam as saídas do mês no Fechamento do mês.</div>`) : ""}
      <div class="ger-duas"><table class="tabela"><thead><tr><th>Setor</th><th>Pessoas</th><th>Vai para</th><th>Valor</th></tr></thead><tbody>
        ${fo.por_setor.map((s) => cru(html`<tr><td>${s.setor}</td><td class="num">${s.pessoas}</td><td>${s.secao}</td><td class="num">${rs(s.valor)}</td></tr>`))}</tbody></table>
      <table class="tabela"><thead><tr><th>Seção</th><th>Direto</th><th>Rateio do GERAL</th><th>Total</th></tr></thead><tbody>
        ${secs.filter((s) => fo.final[s]).map((s) => cru(html`<tr><td>${s}</td><td class="num">${rs(fo.direto[s] || 0)}</td><td class="num">${rs(fo.rateado[s] || 0)}</td><td class="num"><b>${rs(fo.final[s])}</b></td></tr>`))}</tbody>
        <tfoot><tr><td><b>TOTAL</b></td><td></td><td class="num">${rs(fo.geral)}</td><td class="num"><b>${rs(fo.total)}</b></td></tr></tfoot></table></div>`)}`;
  ligarMes(tela, "gerencial/folha");
  const fm = $("#form-depara", tela);
  fm.onsubmit = (ev) => { ev.preventDefault(); acao(fm.querySelector("button"), async () => {
    for (const [k, v] of new FormData(fm)) if (k.startsWith("setor:") && (secs.includes(v) || v === I.GERAL)) await d.definirSetorSecao(k.slice(6), v);
    avisarDepois("De-para setor → seção gravado.", "ok");
    ir(`gerencial/folha?mes=${mes}`);
  }); };
});
