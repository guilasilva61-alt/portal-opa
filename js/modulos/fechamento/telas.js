// Fechamento do mês por seção — telas (porta de web/fechamento*.py e templates/fechamento/*).
// Importar → PRÉVIA (nada gravado) → Gravar. O resumo é calculado aqui no navegador com a classificação de agora.
import { rota, ir } from "../../main.js";
import { html, cru, avisar, avisarDepois, acao, confirmar, $, $$ } from "../../ui.js";
import * as sessao from "../../sessao.js";
import { fmtData, normaliza } from "../../util.js";
import * as L from "../../fechamento/leitores.js";
import * as C from "../../fechamento/classificacao.js";
import * as d from "./dados.js";
import { caixaDoPeriodo } from "../caixa/conferencia.js";
import { Planilha, AMARELO, AZUL, dinheiro, pct as pctOds, data as dataOds, baixar } from "../../ods.js";

const rs = (c) => (c === null || c === undefined ? "—" : L.reais(c));
const pct = (v) => (v === null || v === undefined ? "—" : v.toFixed(1).replace(".", ",") + "%");
const dataBr = (iso) => (iso ? fmtData(iso) : "?");
const mesTxt = d.mesTxt, cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const mesValido = (m) => /^\d{4}-(0[1-9]|1[0-2])$/.test(m || "");
const qs = (o) => new URLSearchParams(Object.entries(o).filter(([, v]) => v !== "" && v !== null && v !== undefined)).toString();
const pctDe = (a, b) => (b ? (a / b) * 100 : null);
const XLSX = () => window.XLSX;
const qtdTxt = (q) => String(q).replace(".", ",");
const difCls = (v) => (v < 0 ? "fech-neg" : v > 0 ? "fech-pos" : "");

function submenu(ativo, mes = null) {
  const it = (cam, rot, chave) => cru(html`<a href="#/${cam}" class="${ativo === chave ? "ativo" : ""}">${rot}</a>`);
  return cru(html`<nav class="submenu nao-imprimir">${it("fechamento", "📥 Meses e importação", "inicio")}
    ${mes ? cru(html`${it(`fechamento/mes/${mes}`, `📊 Resumo de ${mesTxt(mes)}`, "mes")}${it(`fechamento/mes/${mes}/fornecedores`, "🚚 Fornecedor × seção", "fornecedores")}
      ${it(`fechamento/mes/${mes}/conferir`, "⚖ Lançado × saídas × caixa", "conferir")}${it(`fechamento/mes/${mes}/revisar`, "🔎 Revisar seções", "revisar")}`) : ""}
    ${it("fechamento/regras", "🏷 Seções e palavras-chave", "regras")}</nav>`);
}
const semMes = (tela) => { tela.innerHTML = html`${submenu("inicio")}<h1>Mês inválido</h1>`; };

// ------------------------------------------------------------- início

rota("fechamento", "Fechamento do mês", "fechamento", async (tela) => {
  const [meses, invs, secoes, cor, ini] = await Promise.all([d.meses(), d.inventarios(), d.nomesSecoes(), d.correcoes(), d.inicial()]);
  for (const m of meses) {
    m.parcial = null;
    for (const t of ["saidas", "entradas"]) if (m[t]) m.parcial = m.parcial || C.periodoParcial(m.mes, m[t].ini, m[t].fim);
  }
  const ed = sessao.podeEditar();
  const quando = (em) => `${em.slice(8, 10)}/${em.slice(5, 7)} ${em.slice(11, 16)}`;
  tela.innerHTML = html`${submenu("inicio")}<h1>📈 Fechamento do mês por seção</h1>
    <p class="nota" style="text-align:left">Importe as <b>entradas</b> e as <b>saídas</b> do mês tiradas do Siscomsoft. O sistema separa os
      produtos por seção (açougue, hortifruti, padaria…) e mostra vendas, custo, margem e compras de cada uma. Nada é gravado antes da prévia.</p>
    <h2>Meses importados</h2>
    ${meses.length ? cru(html`<div class="rolagem"><table class="tabela"><thead><tr><th>Mês</th><th>Saídas (vendas)</th><th>Entradas (compras)</th><th></th></tr></thead><tbody>
      ${meses.map((m) => cru(html`<tr><td><a href="#/fechamento/mes/${m.mes}"><b>${mesTxt(m.mes)}</b></a>
          ${m.parcial ? cru(html`<br><span class="selo revisar">parcial: ${m.parcial}</span>`) : ""}</td>
        ${["saidas", "entradas"].map((t) => { const i = m[t]; return i
          ? cru(html`<td><b class="num">R$ ${rs(i.resumo.total)}</b><div class="nota" style="text-align:left">${i.arquivo} — ${i.por}, ${quando(i.em)}</div></td>`)
          : cru('<td><span class="selo problema">falta importar</span></td>'); })}
        <td><a class="botao-pequeno" href="#/fechamento/mes/${m.mes}">Abrir</a> <a class="botao-pequeno" href="#/fechamento/mes/${m.mes}/revisar">Revisar</a></td></tr>`))}
      </tbody></table></div>`) : cru('<p class="nota" style="text-align:left">Nenhum mês importado ainda.</p>')}
    ${ed ? cru(html`<h2>Importar relatório</h2><div class="fech-importar">
      ${[["saidas", ".xlsx", "Siscomsoft › “Listagem dos produtos vendidos” do mês (.xlsx)"], ["entradas", ".xls", "Siscomsoft › “Compra por Fornecedor / Produto” do mês (.xls)"]].map(([t, ext, ajuda]) =>
        cru(html`<form class="fech-cartao" data-tipo="${t}"><b>${d.TIPOS[t]}</b><span class="nota" style="text-align:left">${ajuda}</span>
          <input type="file" name="arquivo" accept="${ext}" required><button class="botao-pequeno destaque" type="submit">Ver prévia</button></form>`))}
    </div>`) : ""}
    <h2>Inventário por grupo <span class="nota">(diz de qual seção é cada produto)</span></h2>
    ${invs.length ? cru(html`<div class="rolagem"><table class="tabela"><thead><tr><th>Seção</th><th>Data</th><th>Produtos</th><th>Total do grupo</th><th>Estoque negativo</th><th>Arquivo</th></tr></thead><tbody>
      ${invs.map((i) => cru(html`<tr><td><b>${i.secao}</b></td><td>${dataBr(i.data)}</td><td class="num">${i.n_itens}</td><td class="num">${rs(i.total)}</td>
        <td class="num ${i.n_negativos ? "problema" : ""}">${i.n_negativos} produto(s) · ${rs(i.total_negativos)}</td><td>${i.arquivo} <span class="nota">(${i.por})</span></td></tr>`))}
      </tbody></table></div>`) : cru('<p class="nota" style="text-align:left">Nenhum inventário importado: a seção vem das palavras do nome do produto.</p>')}
    ${ed ? cru(html`<form class="em-linha" data-tipo="inventario">
        <label>“Registro de Inventário” de um grupo (.xlsx) <input type="file" name="arquivo" accept=".xlsx" required></label>
        <label>Seção <select name="secao" class="campo-curto"><option value="">(pelo nome do arquivo)</option>${secoes.map((s) => cru(html`<option>${s}</option>`))}</select></label>
        <button class="botao-pequeno" type="submit">Ver prévia</button></form>
      <details class="fech-detalhes"><summary>Classificação inicial por planilha (${Object.keys(ini).length} produto(s))</summary>
        <p class="nota" style="text-align:left">Planilha .xlsx com as colunas <b>Código</b> e <b>Seção final</b> (aba “Vendas por produto”). Vale depois das correções manuais e do inventário.</p>
        <form class="em-linha" data-tipo="inicial"><input type="file" name="arquivo" accept=".xlsx" required><button class="botao-pequeno" type="submit">Ver prévia</button></form></details>`) : ""}
    <p class="nota" style="text-align:left">Correções manuais guardadas: <b>${Object.keys(cor).length}</b> produto(s) — <a href="#/fechamento/regras">ver em Seções e palavras-chave</a>.</p>`;
  $$("form[data-tipo]", tela).forEach((f) => {
    f.onsubmit = (ev) => { ev.preventDefault(); acao(f.querySelector("button"), () => lerArquivo(f.dataset.tipo, f.arquivo.files[0], f.secao ? f.secao.value : "")); };
  });
});

// ------------------------------------------------------------- importar → prévia → gravar

let pendente = null;          // a prévia fica só na memória deste navegador até gravar ou cancelar

function mesDoRelatorio(dados) {
  const [ini, fim] = dados.periodo;
  if (!ini || !fim) throw new L.ErroLeitura("Não encontrei o período (datas) no relatório.");
  if (ini.slice(0, 7) !== fim.slice(0, 7)) throw new L.ErroLeitura(`O relatório vai de ${fmtData(ini)} a ${fmtData(fim)}: gere um relatório de um mês só.`);
  return ini.slice(0, 7);
}
function resumoLeitura(tipo, dados) {
  if (tipo === "entradas") {
    const itens = L.itensDasEntradas(dados);
    return { notas: dados.notas.length, fornecedores: L.fornecedoresDasEntradas(dados).size, itens: itens.length, total: L.totalProdutos(dados),
      avisos: dados.avisos, operacoes: [...new Set(dados.notas.map((n) => n.operacao))].sort() };
  }
  return { produtos: new Set(dados.vendas.map((v) => v.codigo)).size, linhas: L.nLinhasSaidas(dados), dias: Object.keys(dados.dias).length,
    total: L.totalSaidas(dados), custo: L.custoSaidas(dados), avisos: dados.avisos };
}
async function secaoDoArquivo(nome) {
  const base = C.normalizar(nome.replace(/\.[^.]*$/, "")).replaceAll("_", " ").replaceAll("-", " ");
  for (const s of await d.nomesSecoes()) if (base.includes(C.normalizar(s)) || C.normalizar(s).includes(base)) return s;
  return "";
}
async function lerArquivo(tipo, arquivo, secao) {
  if (!arquivo) { avisar("Escolha o arquivo.", "erro"); return; }
  const nome = arquivo.name, ext = (nome.match(/\.[^.]+$/) || [""])[0].toLowerCase();
  if (!d.EXTENSOES[tipo].includes(ext)) { avisar(`${d.TIPOS[tipo]}: o arquivo tem de ser ${d.EXTENSOES[tipo].join(" ou ")} (veio “${nome}”).`, "erro"); return; }
  const buf = await arquivo.arrayBuffer();
  let dados, mes = null;
  try {
    if (tipo === "inicial") dados = L.lerClassificacaoInicial(XLSX(), buf, nome);
    else {
      const linhas = L.linhasDoArquivo(XLSX(), buf, nome);
      dados = { entradas: L.lerEntradas, saidas: L.lerSaidas, inventario: L.lerInventario }[tipo](linhas, nome);
      if (tipo !== "inventario") mes = mesDoRelatorio(dados);
    }
  } catch (e) {
    if (e instanceof L.ErroLeitura) { avisar(e.message, "erro"); return; }
    throw e;
  }
  const secoes = await d.nomesSecoes();
  if (tipo === "inventario" && !secoes.includes(secao)) secao = await secaoDoArquivo(nome);
  pendente = { tipo, dados, arquivo: nome, mes, secao: tipo === "inventario" ? secao : "" };
  ir("fechamento/previa");
}

rota("fechamento/previa", "Prévia — Fechamento do mês", "fechamento", async (tela) => {
  const s = pendente;
  if (!s) { avisarDepois("A prévia expirou. Envie o arquivo de novo.", "erro"); ir("fechamento"); return; }
  const { tipo, dados } = s, rotulo = d.TIPOS[tipo], secoes = await d.nomesSecoes();
  const cancelar = '<button class="botao-pequeno" type="button" id="cancelar">Cancelar</button>';
  let corpo;
  if (tipo === "entradas" || tipo === "saidas") {
    const r = resumoLeitura(tipo, dados), existente = await d.importacao(s.mes, tipo), parcial = C.periodoParcial(s.mes, ...dados.periodo);
    let extra;
    if (tipo === "entradas") {
      const lista = await d.intragrupo(), ops = new Map();
      const intra = dados.notas.filter((n) => d.eIntragrupo(n.fornecedor, lista)).reduce((a, n) => a + n.total_produto, 0);
      for (const n of dados.notas) { const o = ops.get(n.operacao) || [0, 0]; o[0]++; o[1] += n.total_produto; ops.set(n.operacao, o); }
      extra = cru(html`<table class="tabela fech-estreita"><thead><tr><th>Operação</th><th>Notas</th><th>Total</th></tr></thead><tbody>
        ${[...ops].sort((a, b) => b[1][1] - a[1][1]).map(([op, nt]) => cru(html`<tr><td>${op || "(sem operação)"}</td><td class="num">${nt[0]}</td><td class="num">${rs(nt[1])}</td></tr>`))}</tbody></table>
        ${intra ? cru(html`<p class="nota" style="text-align:left">Compras intragrupo (lojas do grupo): <b>R$ ${rs(intra)}</b> — aparecem num aviso no resumo.</p>`) : ""}`);
    } else {
      extra = cru(html`<details class="fech-detalhes"><summary>Vendas por dia</summary><table class="tabela fech-estreita"><thead><tr><th>Dia</th><th>Vendido</th><th>Custo</th></tr></thead><tbody>
        ${Object.entries(dados.dias).sort().map(([dia, v]) => cru(html`<tr><td>${fmtData(dia)}</td><td class="num">${rs(v.total)}</td><td class="num">${rs(v.custo)}</td></tr>`))}</tbody></table></details>`);
    }
    corpo = html`<div class="fech-numeros">${tipo === "entradas"
        ? cru(html`<div><span>Notas</span><b>${r.notas}</b></div><div><span>Fornecedores</span><b>${r.fornecedores}</b></div><div><span>Itens</span><b>${r.itens}</b></div><div class="destaque"><span>Total dos produtos</span><b>R$ ${rs(r.total)}</b></div>`)
        : cru(html`<div><span>Produtos</span><b>${r.produtos}</b></div><div><span>Dias</span><b>${r.dias}</b></div><div><span>Custo</span><b>R$ ${rs(r.custo)}</b></div><div class="destaque"><span>Total vendido</span><b>R$ ${rs(r.total)}</b></div>`)}</div>
      ${parcial ? cru(html`<div class="flash flash-aviso">Período parcial: o relatório cobre só ${parcial}. Pode importar agora e substituir depois pelo mês completo.</div>`) : ""}
      ${r.avisos.map((a) => cru(html`<div class="flash flash-aviso">${a}</div>`))}${extra}
      <form class="botoes-linha" id="gravar">
        ${existente ? cru(html`<div class="flash flash-aviso" style="width:100%">${cap(mesTxt(s.mes))} JÁ TEM ${rotulo.toUpperCase()}: “${existente.arquivo}”
          (R$ ${rs(existente.resumo.total)}, importado por ${existente.por} em ${dataBr(existente.em.slice(0, 10))}).
          <label style="display:block;margin-top:6px"><input type="checkbox" name="substituir" value="1" required> <b>Substituir</b> pelo arquivo novo (o anterior fica guardado como backup)</label></div>`) : ""}
        <button class="botao-pequeno destaque" type="submit">${existente ? "Substituir" : "Gravar"}</button>${cru(cancelar)}</form>`;
    s.gravar = async () => {
      const resumo = resumoLeitura(tipo, dados);
      await (tipo === "entradas" ? d.gravarEntradas : d.gravarSaidas)(s.mes, dados, s.arquivo, resumo);
      avisarDepois(`${rotulo} de ${mesTxt(s.mes)} gravadas (${s.arquivo}).`);
      return `fechamento/mes/${s.mes}`;
    };
  } else if (tipo === "inventario") {
    const atual = await d.inventarioMapa(), cor = await d.correcoes();
    const mudam = dados.itens.filter((i) => atual[i.codigo] && atual[i.codigo].secao !== s.secao).sort((a, b) => (a.descricao < b.descricao ? -1 : 1));
    const corrigidos = dados.itens.filter((i) => i.codigo in cor).length;
    const somaNeg = dados.negativos.reduce((a, i) => a + i.total, 0);
    corpo = html`<div class="fech-numeros"><div><span>Produtos</span><b>${dados.itens.length}</b></div><div><span>Data</span><b>${dataBr(dados.data)}</b></div>
        <div class="destaque"><span>Total do grupo</span><b>R$ ${rs(dados.total)}</b></div>
        <div class="${dados.negativos.length ? "alerta" : ""}"><span>Estoque negativo</span><b>${dados.negativos.length} · R$ ${rs(somaNeg)}</b></div></div>
      ${dados.avisos.map((a) => cru(html`<div class="flash flash-aviso">${a}</div>`))}
      ${mudam.length ? cru(html`<p><b>${mudam.length}</b> produto(s) estavam no inventário de outra seção e passam para esta:
        ${mudam.slice(0, 30).map((i) => `${i.descricao} (${atual[i.codigo].secao})`).join(", ")}${mudam.length > 30 ? " …" : ""}</p>`) : ""}
      ${corrigidos ? cru(html`<p class="nota" style="text-align:left">${corrigidos} produto(s) deste inventário têm correção manual — a correção continua valendo.</p>`) : ""}
      <form class="botoes-linha" id="gravar"><label>Este inventário é da seção <select name="secao" class="campo-curto" required><option value="">— escolha —</option>
        ${secoes.map((x) => cru(html`<option ${x === s.secao ? "selected" : ""}>${x}</option>`))}</select></label>
        <button class="botao-pequeno destaque" type="submit">Gravar</button>${cru(cancelar)}</form>`;
    s.gravar = async (f) => {
      const secao = f.secao.value;
      if (!(await d.nomesSecoes()).includes(secao)) { avisar("Escolha de qual seção é esse inventário.", "erro"); return null; }
      await d.gravarInventario(secao, dados, s.arquivo);
      avisarDepois(`Inventário de ${secao} gravado: ${dados.itens.length} produtos passam a ser de ${secao}.`);
      return "fechamento";
    };
  } else {
    const por = new Map();
    for (const sec of Object.values(dados)) por.set(sec, (por.get(sec) || 0) + 1);
    const desconhecidas = [...por.keys()].filter((x) => !secoes.includes(x)).sort();
    corpo = html`<p><b>${Object.keys(dados).length}</b> produto(s) com seção na planilha:</p>
      <table class="tabela fech-estreita"><tbody>${[...por].sort((a, b) => b[1] - a[1]).map(([sec, q]) => cru(html`<tr class="${desconhecidas.includes(sec) ? "problema" : ""}"><td>${sec}</td><td class="num">${q}</td></tr>`))}</tbody></table>
      ${desconhecidas.length ? cru(html`<div class="flash flash-aviso">Seções que não existem no sistema serão IGNORADAS: ${desconhecidas.join(", ")}. Crie-as em “Seções e palavras-chave” antes, se quiser usá-las.</div>`) : ""}
      <form class="botoes-linha" id="gravar"><button class="botao-pequeno destaque" type="submit">Gravar (substitui a classificação inicial anterior)</button>${cru(cancelar)}</form>`;
    s.gravar = async () => {
      const validas = await d.nomesSecoes();
      const pares = Object.fromEntries(Object.entries(dados).filter(([, sec]) => validas.includes(sec)));
      await d.gravarInicial(pares, s.arquivo);
      avisarDepois(`Classificação inicial gravada: ${Object.keys(pares).length} produtos.`);
      return "fechamento";
    };
  }
  tela.innerHTML = html`${submenu("inicio")}<h1>Prévia: ${rotulo}</h1>
    <p>Arquivo <b>${s.arquivo}</b>${s.mes ? cru(html` — mês de <b>${mesTxt(s.mes)}</b> (${fmtData(dados.periodo[0])} a ${fmtData(dados.periodo[1])})`) : ""}. <b>Nada foi gravado ainda.</b></p>${cru(corpo)}`;
  $("#cancelar", tela).onclick = () => { pendente = null; avisarDepois("Importação cancelada. Nada foi gravado."); ir("fechamento"); };
  const f = $("#gravar", tela);
  f.onsubmit = (ev) => { ev.preventDefault(); acao(f.querySelector("button[type=submit]"), async () => {
    if (!sessao.podeEditar()) { avisar("Seu perfil (CONSULTA) só permite consultar o Fechamento do mês.", "erro"); return; }
    const destino = await s.gravar(f);
    if (destino) { pendente = null; ir(destino); }
  }); };
});

// ------------------------------------------------------------- resumo do mês

async function carregarMes(mes) {
  const [impEnt, impSai] = await Promise.all([d.importacao(mes, "entradas"), d.importacao(mes, "saidas")]);
  if (!impEnt && !impSai) return null;
  return { impEnt, impSai, res: await d.resumoDoMes(mes) };
}
const periodoTxt = (imp) => (imp ? `${fmtData(imp.ini)} a ${fmtData(imp.fim)} (${imp.arquivo})` : null);

rota("fechamento/mes/:mes", "Fechamento do mês", "fechamento", async (tela, p) => {
  const mes = p.mes;
  if (!mesValido(mes)) return semMes(tela);
  const m = await carregarMes(mes);
  if (!m) { avisarDepois(`Nada importado para ${mesTxt(mes)}.`, "erro"); ir("fechamento"); return; }
  const { res, impEnt, impSai } = m, avisos = await d.avisosDoMes(mes, res, impEnt, impSai), t = res.total;
  tela.innerHTML = html`${submenu("mes", mes)}<h1>Fechamento de ${mesTxt(mes)} por seção</h1>
    <p class="nao-imprimir"><button class="botao-pequeno destaque" type="button" id="imprimir">🖨 Imprimir (1 folha A4)</button>
      <button class="botao-pequeno" type="button" id="ods">⬇ Planilha .ods</button></p>
    <p class="nota" style="text-align:left">Saídas: ${periodoTxt(impSai) || cru("<b>não importadas</b>")} · Entradas: ${periodoTxt(impEnt) || cru("<b>não importadas</b>")}</p>
    ${avisos.length ? cru(html`<div class="fech-avisos">${avisos.map((a) => cru(html`<div>⚠ ${a}</div>`))}</div>`) : ""}
    <div class="rolagem"><table class="tabela fech-resumo"><thead><tr><th>Seção</th><th>Vendas</th><th>% das vendas</th><th>Custo</th><th>Lucro bruto</th><th>Margem</th>
      <th>Compras</th><th>Compras ÷ vendas</th><th>Produtos</th></tr></thead><tbody>
      ${res.linhas.map((l) => cru(html`<tr class="${l.fora_margem ? "fech-fora" : ""} ${l.secao === C.SEM_SECAO ? "problema" : ""}">
        <td><a href="#/fechamento/mes/${mes}/revisar?${qs({ secao: l.secao })}"><b>${l.secao}</b></a>${l.fora_margem ? cru("<br><small>fora da margem</small>") : ""}</td>
        <td class="num">${rs(l.vendas)}</td><td class="num">${pct(l.pct_vendas)}</td><td class="num">${rs(l.custo)}</td><td class="num">${rs(C.lucro(l))}</td>
        <td class="num"><b>${pct(C.margem(l))}</b></td>
        <td class="num">${l.compras ? cru(html`<a href="#/fechamento/mes/${mes}/fornecedores?${qs({ secao: l.secao })}" title="Fornecedores desta seção">${rs(l.compras)}</a>`) : rs(l.compras)}${l.bonificacao ? cru(html`<br><small>+ bonificação ${rs(l.bonificacao)}</small>`) : ""}</td>
        <td class="num">${pct(C.comprasSobreVendas(l))}</td><td class="num">${l.produtos}</td></tr>`))}</tbody>
      <tfoot><tr class="linha-total"><td><b>TOTAL</b> <small>(sem as seções fora da margem)</small></td><td class="num"><b>${rs(t.vendas)}</b></td><td class="num">100,0%</td>
        <td class="num">${rs(t.custo)}</td><td class="num">${rs(C.lucro(t))}</td><td class="num"><b>${pct(C.margem(t))}</b></td>
        <td class="num"><b>${rs(t.compras)}</b>${t.bonificacao ? cru(html`<br><small>+ bonificação ${rs(t.bonificacao)}</small>`) : ""}</td>
        <td class="num">${pct(C.comprasSobreVendas(t))}</td><td class="num">${t.produtos}</td></tr></tfoot></table></div>
    <p class="nota" style="text-align:left">Compras = total dos produtos das notas (sem bonificação). Notas de <b>uso e consumo</b> vão inteiras
      para a seção USO E CONSUMO. Clique numa seção para ver e corrigir os produtos dela.</p>`;
  $("#imprimir", tela).onclick = (e) => acao(e.currentTarget, () => imprimir(mes));
  $("#ods", tela).onclick = (e) => acao(e.currentTarget, () => planilha(mes));
});

// ------------------------------------------------------------- revisar / corrigir seção

rota("fechamento/mes/:mes/revisar", "Revisar seções", "fechamento", async (tela, p, q) => {
  const mes = p.mes;
  if (!mesValido(mes)) return semMes(tela);
  const res = await d.resumoDoMes(mes), secoes = await d.nomesSecoes(), ed = sessao.podeEditar();
  const filtro = q.secao || C.SEM_SECAO, busca = C.normalizar(q.q || "");
  const contagem = Object.fromEntries(res.linhas.map((l) => [l.secao, l.produtos]));
  const linhas = [];
  for (const [cod, k] of res.classificacao) {
    if (filtro !== "TODAS" && k.secao !== filtro) continue;
    if (busca && !C.normalizar(k.descricao).includes(busca) && busca !== cod) continue;
    const vp = res.vendas_por_produto.get(cod);
    linhas.push({ codigo: cod, descricao: k.descricao, secao: k.secao, origem: C.ORIGENS[k.origem] || "", detalhe: k.detalhe,
      vendas: vp ? vp.vendas : 0, compras: res.compras_por_produto.get(cod) || 0 });
  }
  linhas.sort((a, b) => b.vendas + b.compras - (a.vendas + a.compras) || (a.descricao < b.descricao ? -1 : a.descricao > b.descricao ? 1 : 0));
  const mostrar = linhas.slice(0, 1000);
  tela.innerHTML = html`${submenu("revisar", mes)}<h1>Revisar seções dos produtos — ${mesTxt(mes)}</h1>
    <p class="nota" style="text-align:left">Ordenado pelo valor (vendas + compras do mês). Marque os produtos, escolha a seção e clique
      <b>Mover</b>: a correção fica <b>gravada para sempre</b> (vale também nos próximos meses e nas próximas importações).</p>
    <form class="em-linha nao-imprimir" id="filtro"><label>Seção <select name="secao" class="campo-curto">
      ${[C.SEM_SECAO, ...secoes, "TODAS"].map((s) => cru(html`<option value="${s}" ${s === filtro ? "selected" : ""}>${s}${contagem[s] ? ` (${contagem[s]})` : ""}</option>`))}</select></label>
      <label>Procurar <input class="campo-curto" name="q" value="${q.q || ""}" placeholder="nome ou código"></label><button class="botao-pequeno">Filtrar</button></form>
    <form id="mover">
      ${ed && mostrar.length ? cru(html`<div class="em-linha fech-barra"><label>Mover os marcados para <select name="secao" class="campo-curto" required><option value="">— seção —</option>
        ${secoes.map((s) => cru(html`<option>${s}</option>`))}</select></label><button class="botao-pequeno destaque">Mover</button></div>`) : ""}
      <p class="nota" style="text-align:left">${linhas.length} produto(s)${linhas.length > 1000 ? " — mostrando os 1.000 de maior valor" : ""}.</p>
      <div class="rolagem"><table class="tabela"><thead><tr>${ed ? cru('<th><input type="checkbox" id="marcar-todos" title="Marcar todos"></th>') : ""}
        <th>Código</th><th>Produto</th><th>Seção</th><th>Por quê</th><th>Vendas</th><th>Compras</th></tr></thead><tbody>
        ${mostrar.length ? mostrar.map((l) => cru(html`<tr>${ed ? cru(html`<td><input type="checkbox" class="fech-marca" name="codigo" value="${l.codigo}"></td>`) : ""}
          <td class="num">${l.codigo}</td><td>${l.descricao}</td><td class="${l.secao === C.SEM_SECAO ? "problema" : ""}"><b>${l.secao}</b></td>
          <td><small>${l.origem}${l.detalhe ? `: ${l.detalhe}` : ""}</small></td><td class="num">${rs(l.vendas)}</td><td class="num">${rs(l.compras)}</td></tr>`))
          : cru(html`<tr><td colspan="7" class="nota">Nenhum produto ${filtro === C.SEM_SECAO ? "sem seção ✓" : "nesse filtro"}.</td></tr>`)}
      </tbody></table></div></form>`;
  const ff = $("#filtro", tela);
  ff.secao.onchange = () => ff.requestSubmit();
  ff.onsubmit = (ev) => { ev.preventDefault(); ir(`fechamento/mes/${mes}/revisar?${qs({ secao: ff.secao.value, q: ff.q.value.trim() })}`); };
  const mt = $("#marcar-todos", tela);
  if (mt) mt.onclick = () => $$(".fech-marca", tela).forEach((c) => { c.checked = mt.checked; });
  const fm = $("#mover", tela);
  fm.onsubmit = (ev) => { ev.preventDefault(); acao(fm.querySelector("button.destaque"), async () => {
    const secao = fm.secao.value;
    if (!(await d.nomesSecoes()).includes(secao)) { avisar("Escolha a seção para onde mover os produtos marcados.", "erro"); return; }
    const cods = $$(".fech-marca:checked", tela).map((c) => c.value).filter((c) => /^\d{1,20}$/.test(c));
    if (!cods.length) { avisar("Marque pelo menos um produto.", "erro"); return; }
    const n = await d.corrigir(cods.map((c) => [c, res.classificacao.has(c) ? res.classificacao.get(c).descricao : ""]), secao);
    avisarDepois(`${n} produto(s) passaram para ${secao}. Vale para este e para os próximos meses.`);
    ir(location.hash.replace(/^#\/?/, ""));
  }); };
});

// ------------------------------------------------------------- seções e regras de palavras-chave

rota("fechamento/regras", "Seções e palavras-chave", "fechamento", async (tela, p, q) => {
  const [todas, regras, cor] = await Promise.all([d.secoes(true), d.regras(), d.correcoesCompletas()]);
  const ed = sessao.podeEditar(), busca = C.normalizar(q.q || "");
  const ativas = todas.filter((s) => s.ativa);
  const lista = regras.filter((r) => !busca || r.termos.includes(busca) || busca === C.normalizar(r.secao));
  const correcoes = Object.entries(cor).map(([codigo, x]) => ({ codigo, ...x })).sort((a, b) => (a.em < b.em ? 1 : -1)).slice(0, 300);
  const opcoes = (atual) => todas.filter((s) => s.ativa || s.nome === atual).map((s) => cru(html`<option ${s.nome === atual ? "selected" : ""}>${s.nome}</option>`));
  tela.innerHTML = html`${submenu("regras")}<h1>Seções e palavras-chave</h1>
    <p class="nota" style="text-align:left">Ordem para decidir a seção de um produto: <b>1.</b> correção manual · <b>2.</b> inventário do grupo ·
      <b>3.</b> classificação inicial (planilha) · <b>4.</b> fornecedor que só vende uma seção · <b>5.</b> palavras no nome (abaixo) · <b>6.</b> SEM SEÇÃO (para revisar).</p>
    <h2>Seções</h2><p>${todas.map((s) => cru(html`<span class="selo ${s.ativa ? "ok" : ""}">${s.nome}${s.fora_margem ? " (fora da margem)" : ""}${s.ativa ? "" : " — desativada"}</span> `))}</p>
    ${ed ? cru(html`<form class="em-linha" id="nova-secao"><label>Nova seção <input class="campo-curto" name="nome" maxlength="40" required placeholder="ex.: ACESSÓRIOS"></label><button class="botao-pequeno">+ Criar</button></form>
      <form class="em-linha" id="desativar"><label>Desativar <select name="secao" class="campo-curto">${ativas.map((s) => cru(html`<option>${s.nome}</option>`))}</select></label><button class="botao-pequeno perigo">Desativar</button></form>`) : ""}
    <h2>Palavras-chave <span class="contador">${regras.length}</span></h2>
    <p class="nota" style="text-align:left">A <b>primeira</b> regra da lista que combinar com o nome do produto decide a seção. Use “+” para exigir
      várias palavras (ex.: <b>A VACUO + OPA</b>). Palavra de até 4 letras vale só inteira (MACA não pega MACARRAO); as maiores
      valem pelo começo (CONGELAD pega CONGELADO e CONGELADA). Regras novas entram <b>no começo</b> da lista.</p>
    ${ed ? cru(html`<form class="em-linha" id="nova-regra"><label>Palavra(s) <input class="campo-curto" name="termos" maxlength="120" required placeholder="ex.: BOLSA TERMICA"></label>
      <label>Seção <select name="secao" class="campo-curto" required>${ativas.map((s) => cru(html`<option>${s.nome}</option>`))}</select></label><button class="botao-pequeno destaque">+ Nova regra</button></form>`) : ""}
    <form class="em-linha" id="testar"><label>Testar um nome de produto <input class="campo-curto" name="nome" placeholder="ex.: PICANHA BOVINA KG"></label>
      <button class="botao-pequeno">Testar</button> <span id="resultado-teste" class="nota"></span></form>
    <form class="em-linha" id="procurar"><label>Procurar <input class="campo-curto" name="q" value="${q.q || ""}" placeholder="palavra ou seção"></label><button class="botao-pequeno">Filtrar</button></form>
    <div class="rolagem fech-regras"><table class="tabela"><thead><tr><th>#</th><th>Palavra(s)</th><th>Seção</th><th>Origem</th>${ed ? cru("<th></th>") : ""}</tr></thead><tbody>
      ${lista.map((r, i) => cru(ed ? html`<tr data-regra="${r.id}"><td class="num">${i + 1}</td><td colspan="3"><div class="em-linha">
          <input class="campo-curto" name="termos" value="${r.termos}" maxlength="120" required><select name="secao" class="campo-curto">${opcoes(r.secao)}</select>
          <small>${r.padrao ? "sistema" : r.criado_por}</small>
          <button class="botao-pequeno" type="button" data-salvar>Salvar</button><button class="botao-pequeno perigo" type="button" data-excluir>🗑</button></div></td><td></td></tr>`
        : html`<tr><td class="num">${i + 1}</td><td>${r.termos}</td><td>${r.secao}</td><td><small>${r.padrao ? "sistema" : r.criado_por}</small></td></tr>`))}
    </tbody></table></div>
    <h2>Correções manuais <span class="contador">${correcoes.length}</span></h2>
    ${correcoes.length ? cru(html`<div class="rolagem"><table class="tabela"><thead><tr><th>Código</th><th>Produto</th><th>Seção</th><th>Por</th><th>Quando</th>${ed ? cru("<th></th>") : ""}</tr></thead><tbody>
      ${correcoes.map((c) => cru(html`<tr><td class="num">${c.codigo}</td><td>${c.descricao}</td><td><b>${c.secao}</b></td><td>${c.por}</td><td>${fmtData((c.em || "").slice(0, 10))}</td>
        ${ed ? cru(html`<td><button class="botao-pequeno" type="button" data-desfazer="${c.codigo}" title="Volta a valer a regra automática">Desfazer</button></td>`) : ""}</tr>`))}</tbody></table></div>`)
      : cru('<p class="nota" style="text-align:left">Nenhuma ainda. Corrija na tela “Revisar seções” de um mês.</p>')}`;
  const recarregar = () => ir(`fechamento/regras${q.q ? "?" + qs({ q: q.q }) : ""}`);
  const nomesAtivos = async () => d.nomesSecoes();
  const ft = $("#testar", tela);
  ft.onsubmit = async (ev) => {
    ev.preventDefault();
    const [s, r] = C.secaoPorPalavra(ft.nome.value, await d.regrasObjetos());
    $("#resultado-teste", tela).textContent = ft.nome.value.trim() ? `→ ${s || C.SEM_SECAO}${r ? ` (regra “${r.termos}”)` : ""}` : "";
  };
  const fp = $("#procurar", tela);
  fp.onsubmit = (ev) => { ev.preventDefault(); ir(`fechamento/regras${fp.q.value.trim() ? "?" + qs({ q: fp.q.value.trim() }) : ""}`); };
  if (!ed) return;
  const fs = $("#nova-secao", tela);
  fs.onsubmit = (ev) => { ev.preventDefault(); acao(fs.querySelector("button"), async () => {
    const nome = fs.nome.value.trim().toUpperCase().slice(0, 40);
    if (!nome || nome === C.SEM_SECAO) { avisar("Informe o nome da seção.", "erro"); return; }
    if (await d.criarSecao(nome)) { avisarDepois(`Seção ${nome} criada.`); recarregar(); } else avisar(`A seção ${nome} já existe.`, "erro");
  }); };
  const fd = $("#desativar", tela);
  fd.onsubmit = (ev) => { ev.preventDefault(); acao(fd.querySelector("button"), async () => {
    const secao = fd.secao.value;
    if (!(await confirmar(`Desativar a seção ${secao}? Os produtos dela vão para a regra seguinte ou SEM SEÇÃO.`, "Desativar"))) return;
    if (await d.desativarSecao(secao)) { avisarDepois(`Seção ${secao} desativada: os produtos dela voltam para a regra seguinte ou SEM SEÇÃO.`); recarregar(); }
  }); };
  const fr = $("#nova-regra", tela);
  fr.onsubmit = (ev) => { ev.preventDefault(); acao(fr.querySelector("button"), async () => {
    const termos = d.termosValidos(fr.termos.value);
    if (!termos || !(await nomesAtivos()).includes(fr.secao.value)) { avisar("Informe a(s) palavra(s) e a seção.", "erro"); return; }
    await d.criarRegra(fr.secao.value, termos);
    avisarDepois(`Regra “${termos}” → ${fr.secao.value} criada (vale antes das regras que vieram com o sistema).`);
    recarregar();
  }); };
  $$("tr[data-regra]", tela).forEach((tr) => {
    const id = Number(tr.dataset.regra), campo = (n) => tr.querySelector(`[name=${n}]`);
    tr.querySelector("[data-salvar]").onclick = (e) => acao(e.currentTarget, async () => {
      const termos = d.termosValidos(campo("termos").value), secao = campo("secao").value;
      if (!termos || !(await d.secoes(true)).some((s) => s.nome === secao)) { avisar("Informe a(s) palavra(s) e a seção.", "erro"); return; }
      if (await d.alterarRegra(id, secao, termos)) { avisarDepois("Regra alterada."); recarregar(); } else avisar("Nada mudou nesta regra.", "aviso");
    });
    tr.querySelector("[data-excluir]").onclick = (e) => acao(e.currentTarget, async () => {
      if (!(await confirmar(`Apagar a regra “${campo("termos").value}”? (fica na auditoria)`, "Apagar"))) return;
      if (await d.excluirRegra(id)) { avisarDepois("Regra apagada (fica na auditoria)."); recarregar(); }
    });
  });
  $$("[data-desfazer]", tela).forEach((b) => { b.onclick = () => acao(b, async () => {
    if (await d.desfazerCorrecao(b.dataset.desfazer)) { avisarDepois(`Correção do produto ${b.dataset.desfazer} desfeita: volta a valer a regra automática.`); recarregar(); }
  }); });
});

// ------------------------------------------------------------- fornecedor × seção, fornecedor e nota

rota("fechamento/mes/:mes/fornecedores", "Fornecedor × seção", "fechamento", async (tela, p, q) => {
  const mes = p.mes;
  if (!mesValido(mes)) return semMes(tela);
  const res = await d.resumoDoMes(mes), [forn, colunas] = await d.matrizFornecedores(mes, res);
  if (!forn.length) { avisarDepois("As entradas deste mês ainda não foram importadas.", "erro"); ir(`fechamento/mes/${mes}`); return; }
  const filtro = q.secao || "";
  let linhas = [...forn].sort((a, b) => (filtro ? (b.secoes[filtro] || 0) - (a.secoes[filtro] || 0) : b.total - a.total));
  if (filtro) linhas = linhas.filter((f) => f.secoes[filtro]);
  const cols = colunas.filter((s) => !filtro || s === filtro);
  const totais = Object.fromEntries(colunas.map((s) => [s, forn.reduce((a, f) => a + (f.secoes[s] || 0), 0)]));
  const total = forn.reduce((a, f) => a + f.total, 0), bonif = forn.reduce((a, f) => a + f.bonificacao, 0);
  const link = (f, s) => `#/fechamento/mes/${mes}/fornecedor/${encodeURIComponent(f.codigo)}${s ? "?" + qs({ secao: s }) : ""}`;
  tela.innerHTML = html`${submenu("fornecedores", mes)}<h1>Fornecedor × seção — ${mesTxt(mes)}${filtro ? `: ${filtro}` : ""}</h1>
    <p class="nota" style="text-align:left">Compras do mês (total dos produtos das notas) de cada fornecedor, separadas pela seção de cada produto.
      Clique no fornecedor ou num valor para ver os produtos e as notas. Bonificação fica fora (coluna própria).</p>
    ${filtro ? cru(html`<p><a class="botao-pequeno" href="#/fechamento/mes/${mes}/fornecedores">← Todas as seções</a></p>`) : ""}
    <div class="rolagem"><table class="tabela fech-matriz"><thead><tr><th>Fornecedor</th><th>Notas</th>
      ${cols.map((s) => cru(html`<th><a href="#/fechamento/mes/${mes}/fornecedores?${qs({ secao: s })}">${s}</a></th>`))}${filtro ? "" : cru("<th>Total</th><th>Bonificação</th>")}</tr></thead><tbody>
      ${linhas.map((f) => cru(html`<tr><td><a href="${link(f, filtro)}"><b>${f.nome}</b></a>${f.intragrupo ? cru(' <span class="selo revisar">intragrupo</span>') : ""}</td>
        <td class="num">${f.notas.size}</td>${cols.map((s) => cru(html`<td class="num">${f.secoes[s] ? cru(html`<a href="${link(f, s)}">${rs(f.secoes[s])}</a>`) : ""}</td>`))}
        ${filtro ? "" : cru(html`<td class="num"><b>${rs(f.total)}</b></td><td class="num">${f.bonificacao ? rs(f.bonificacao) : ""}</td>`)}</tr>`))}</tbody>
      <tfoot><tr><td><b>TOTAL</b></td><td></td>${cols.map((s) => cru(html`<td class="num"><b>${rs(totais[s])}</b></td>`))}
        ${filtro ? "" : cru(html`<td class="num"><b>${rs(total)}</b></td><td class="num">${bonif ? rs(bonif) : ""}</td>`)}</tr></tfoot></table></div>`;
});

rota("fechamento/mes/:mes/fornecedor/:codigo", "Fornecedor — Fechamento do mês", "fechamento", async (tela, p, q) => {
  const mes = p.mes, codigo = p.codigo;
  if (!mesValido(mes)) return semMes(tela);
  const res = await d.resumoDoMes(mes), secao = q.secao || "";
  let itens = (await d.itensComSecao(mes, res)).filter((it) => it.fornecedor_codigo === codigo);
  if (!itens.length) { tela.innerHTML = html`${submenu("fornecedores", mes)}<h1>Fornecedor não encontrado</h1>`; return; }
  const nome = itens[0].fornecedor, intra = d.eIntragrupo(nome, await d.intragrupo());
  if (secao) itens = itens.filter((it) => it.secao === secao);
  const prods = new Map();
  for (const it of itens) {
    if (!prods.has(it.codigo)) prods.set(it.codigo, { codigo: it.codigo, descricao: it.descricao, secao: it.secao, total: 0, qtd: 0, itens: [] });
    const pr = prods.get(it.codigo);
    pr.total += it.total;
    const n = Number(it.qtd);
    if (Number.isFinite(n)) pr.qtd += n;
    pr.itens.push(it);
    if (it.secao !== pr.secao) pr.secao = "várias";
  }
  const lista = [...prods.values()].sort((a, b) => b.total - a.total);
  const notas = [...new Map(itens.map((it) => [it.nota, it])).values()].sort((a, b) => ((a.emissao || "") + a.numero < (b.emissao || "") + b.numero ? -1 : 1));
  const qtd3 = (v) => v.toFixed(3).replace(/0+$/, "").replace(/\.$/, "").replace(".", ",");
  tela.innerHTML = html`${submenu("fornecedores", mes)}<p><a class="botao-pequeno" href="#/fechamento/mes/${mes}/fornecedores${secao ? "?" + qs({ secao }) : ""}">← Fornecedor × seção</a></p>
    <h1>${nome}${intra ? cru(' <span class="selo revisar">intragrupo</span>') : ""}</h1>
    <p>${mesTxt(mes)}${secao ? cru(html` — seção <b>${secao}</b> (<a href="#/fechamento/mes/${mes}/fornecedor/${encodeURIComponent(codigo)}">ver todas</a>)`) : ""} ·
      ${lista.length} produto(s) · ${notas.length} nota(s) · total <b>R$ ${rs(itens.reduce((a, it) => a + it.total, 0))}</b></p>
    <h2>Produtos</h2><div class="rolagem"><table class="tabela"><thead><tr><th>Código</th><th>Produto</th><th>Seção</th><th>Qtd.</th><th>Total</th><th>Notas (nº — emissão — qtd × unitário = total)</th></tr></thead><tbody>
      ${lista.map((pr) => cru(html`<tr><td class="num">${pr.codigo}</td><td>${pr.descricao}</td>
        <td>${pr.secao}${res.classificacao.get(pr.codigo)?.origem === "correcao" ? cru(" <small>(corrigido)</small>") : ""}</td>
        <td class="num">${qtd3(pr.qtd)}</td><td class="num"><b>${rs(pr.total)}</b></td>
        <td><small>${pr.itens.map((it, i) => cru(html`<a href="#/fechamento/mes/${mes}/nota/${it.nota}">NF ${it.numero}</a> — ${dataBr(it.emissao)} — ${qtdTxt(it.qtd)} × ${rs(it.unitario)} = ${rs(it.total)}${it.bonificacao ? " (bonificação)" : ""}${i < pr.itens.length - 1 ? " · " : ""}`))}</small></td></tr>`))}
    </tbody></table></div>
    <h2>Notas</h2><table class="tabela fech-estreita"><thead><tr><th>NF</th><th>Emissão</th><th>Operação</th></tr></thead><tbody>
      ${notas.map((n) => cru(html`<tr><td><a href="#/fechamento/mes/${mes}/nota/${n.nota}">${n.numero}</a></td><td>${dataBr(n.emissao)}</td><td>${n.operacao}</td></tr>`))}</tbody></table>`;
});

rota("fechamento/mes/:mes/nota/:nid", "Nota — Fechamento do mês", "fechamento", async (tela, p) => {
  const mes = p.mes;
  if (!mesValido(mes)) return semMes(tela);
  const n = await d.nota(mes, p.nid);
  if (!n) { tela.innerHTML = html`${submenu("fornecedores", mes)}<h1>Nota não encontrada</h1>`; return; }
  const res = await d.resumoDoMes(mes), soma = n.itens.reduce((a, it) => a + it.total, 0);
  tela.innerHTML = html`${submenu("fornecedores", mes)}<p><a class="botao-pequeno" href="#/fechamento/mes/${mes}/fornecedor/${encodeURIComponent(n.fornecedor_codigo)}">← ${n.fornecedor}</a></p>
    <h1>Nota ${n.numero} — ${n.fornecedor}</h1>
    <div class="fech-numeros"><div><span>Emissão</span><b>${dataBr(n.emissao)}</b></div><div><span>Operação</span><b style="font-size:1rem">${n.operacao || "—"}</b></div>
      <div><span>Total produtos</span><b>R$ ${rs(n.total_produto)}</b></div><div class="destaque"><span>Total da nota</span><b>R$ ${rs(n.total_nota)}</b></div></div>
    ${C.operacaoUsoConsumo(n.operacao) ? cru('<div class="flash flash-aviso">Nota de USO E CONSUMO: todos os itens vão para a seção USO E CONSUMO (fora da margem).</div>') : ""}
    ${C.operacaoBonificacao(n.operacao) ? cru('<div class="flash flash-aviso">Nota de BONIFICAÇÃO: não entra nas compras (custo zero); aparece separada no resumo.</div>') : ""}
    ${soma !== n.total_produto ? cru(html`<p class="nota" style="text-align:left">Soma dos itens R$ ${rs(soma)} (diferença de centavos de arredondamento do Siscomsoft).</p>`) : ""}
    <div class="rolagem"><table class="tabela"><thead><tr><th>Código</th><th>Produto</th><th>Qtd.</th><th>Unitário</th><th>Total</th><th>Seção</th></tr></thead><tbody>
      ${n.itens.map((it) => { const s = res.secao_do_item.get(it.id) || C.SEM_SECAO; return cru(html`<tr><td class="num">${it.codigo}</td><td>${it.descricao}</td><td class="num">${qtdTxt(it.qtd)}</td>
        <td class="num">${rs(it.unitario)}</td><td class="num">${rs(it.total)}</td><td class="${s === C.SEM_SECAO ? "problema" : ""}">${s}</td></tr>`); })}</tbody></table></div>`;
});

// ------------------------------------------------------------- lançado × saídas × caixa

/** Lançado × saídas por seção e saídas × caixa por dia (porta de dados_conferencia). */
export async function dadosConferencia(mes, res, comCaixa = true) {
  const secoes = res.linhas.filter((l) => !l.fora_margem), lancados = await d.lancados(mes);
  const linhas = secoes.map((l) => { const lan = l.secao in lancados ? lancados[l.secao] : null;
    return { secao: l.secao, lancado: lan, saidas: l.vendas, dif: lan === null ? null : lan - l.vendas, pct: lan === null ? null : pctDe(lan - l.vendas, l.vendas) }; });
  const vals = Object.values(lancados).filter((v) => v !== null);
  const totLan = Object.keys(lancados).length ? vals.reduce((a, b) => a + b, 0) : null;
  const imp = await d.importacao(mes, "saidas");
  const dias = [], faltam = [];
  let totCaixa = null, saidasComCaixa = 0;
  if (comCaixa && imp && imp.ini && imp.fim) {
    const porDia = new Map();
    for (const v of await d.vendas(mes)) porDia.set(v.data, (porDia.get(v.data) || 0) + v.total);
    for (const [dia, c] of await caixaDoPeriodo(imp.ini, imp.fim)) {
      const s = porDia.get(dia) || 0;
      dias.push({ dia, saidas: s, caixa: c ? c.total : null, dif: c ? c.total - s : null, pct: c ? pctDe(c.total - s, s) : null, sem_fechamento: c ? c.sem_fechamento : 0 });
      if (!c) faltam.push(dia);
    }
    const com = dias.filter((x) => x.caixa !== null);
    totCaixa = com.length ? com.reduce((a, x) => a + x.caixa, 0) : null;
    saidasComCaixa = com.reduce((a, x) => a + x.saidas, 0);
  }
  const totalSaidas = secoes.reduce((a, l) => a + l.vendas, 0);
  const saidasLancadas = linhas.filter((x) => x.lancado !== null).reduce((a, x) => a + x.saidas, 0);
  const comp = { saidas: totalSaidas, lancado: totLan, saidas_lancadas: saidasLancadas, n_lancadas: linhas.filter((x) => x.lancado !== null).length, n_secoes: linhas.length,
    lan_dif: totLan === null ? null : totLan - saidasLancadas, lan_pct: totLan === null ? null : pctDe(totLan - saidasLancadas, saidasLancadas),
    caixa: totCaixa, saidas_com_caixa: saidasComCaixa, cx_dif: totCaixa === null ? null : totCaixa - saidasComCaixa,
    cx_pct: totCaixa === null ? null : pctDe(totCaixa - saidasComCaixa, saidasComCaixa) };
  return { linhas, comp, dias, faltam, imp };
}
const dif = (v, p) => (v === null ? "—" : cru(html`<span class="${difCls(v)}">${rs(v)}<br><small>${pct(p)}</small></span>`));

rota("fechamento/mes/:mes/conferir", "Lançado × saídas × caixa", "fechamento", async (tela, p) => {
  const mes = p.mes;
  if (!mesValido(mes)) return semMes(tela);
  const res = await d.resumoDoMes(mes), ed = sessao.podeEditar();
  const { linhas, comp, dias, faltam } = await dadosConferencia(mes, res);
  const hist = await d.historicoLancado(mes);
  tela.innerHTML = html`${submenu("conferir", mes)}<h1>Lançado × saídas × caixa — ${mesTxt(mes)}</h1>
    <p class="nota" style="text-align:left"><b>Lançado</b> = valor vendido por seção que você digita (ex.: o que cada setor informou).
      <b>Saídas</b> = relatório “Listagem dos produtos vendidos” separado por seção. <b>Caixa</b> = total dos fechamentos de caixa (Conferência do dia) nos mesmos dias. Diferença = comparado − saídas.</p>
    <div class="fech-numeros"><div class="destaque"><span>Saídas (relatório)</span><b>R$ ${rs(comp.saidas)}</b></div>
      <div><span>Lançado</span><b>${comp.lancado !== null ? `R$ ${rs(comp.lancado)}` : "—"}</b>
        ${comp.lan_dif !== null ? cru(html`<small>${comp.n_lancadas} de ${comp.n_secoes} seções · saídas delas ${rs(comp.saidas_lancadas)} · diferença ${rs(comp.lan_dif)} (${pct(comp.lan_pct)})</small>`) : ""}</div>
      <div><span>Caixa (fechamentos)${faltam.length ? " — dias com caixa" : ""}</span><b>${comp.caixa !== null ? `R$ ${rs(comp.caixa)}` : "—"}</b>
        ${comp.cx_dif !== null ? cru(html`<small>saídas nesses dias ${rs(comp.saidas_com_caixa)} · diferença ${rs(comp.cx_dif)} (${pct(comp.cx_pct)})</small>`) : ""}</div></div>
    ${faltam.length ? cru(html`<div class="flash flash-aviso">${faltam.length} dia(s) sem relatório de caixa no sistema (${faltam.map((x) => `${x.slice(8, 10)}/${x.slice(5, 7)}`).join(", ")}): ficam fora da comparação com o caixa.</div>`) : ""}
    <h2>Por seção</h2><form id="lancar"><div class="rolagem"><table class="tabela fech-conferir"><thead><tr><th>Seção</th><th>Lançado (R$)</th><th>Saídas</th><th>Diferença</th></tr></thead><tbody>
      ${linhas.map((l) => cru(html`<tr><td><b>${l.secao}</b></td><td>${ed ? cru(html`<input class="campo-curto num" data-secao="${l.secao}" inputmode="decimal" placeholder="0,00" value="${l.lancado !== null ? rs(l.lancado) : ""}">`) : (l.lancado !== null ? rs(l.lancado) : "—")}</td>
        <td class="num">${rs(l.saidas)}</td><td class="num">${dif(l.dif, l.pct)}</td></tr>`))}</tbody>
      <tfoot><tr><td><b>TOTAL</b>${comp.lancado !== null && comp.n_lancadas < comp.n_secoes ? cru(html`<br><small>diferença só das ${comp.n_lancadas} seções lançadas</small>`) : ""}</td>
        <td class="num"><b>${comp.lancado !== null ? rs(comp.lancado) : "—"}</b></td><td class="num"><b>${rs(comp.saidas)}</b></td><td class="num">${dif(comp.lan_dif, comp.lan_pct)}</td></tr></tfoot></table></div>
      ${ed ? cru('<p><button class="botao-pequeno destaque">Gravar valores lançados</button> <span class="nota">Deixe em branco a seção que não tem valor lançado.</span></p>') : ""}</form>
    ${dias.length ? cru(html`<h2>Por dia: saídas × caixa</h2><div class="rolagem"><table class="tabela fech-estreita"><thead><tr><th>Dia</th><th>Saídas</th><th>Caixa</th><th>Diferença</th></tr></thead><tbody>
      ${dias.map((x) => cru(html`<tr><td>${fmtData(x.dia)}</td><td class="num">${rs(x.saidas)}</td>
        <td class="num">${x.caixa === null ? cru('<span class="selo problema">sem caixa</span>') : rs(x.caixa)}${x.sem_fechamento ? cru(html`<br><small>${x.sem_fechamento} caixa(s) sem fechamento</small>`) : ""}</td>
        <td class="num">${dif(x.dif, x.pct)}</td></tr>`))}</tbody></table></div>`) : ""}
    ${hist.length ? cru(html`<h2>Histórico dos valores lançados</h2><ul class="nota" style="text-align:left">${hist.map((a) => cru(html`<li>${fmtData(a.em.slice(0, 10))} — ${a.por}: ${a.detalhe.secao}
      ${a.detalhe.antes !== null ? rs(a.detalhe.antes) : "(vazio)"} → ${a.detalhe.valor !== null ? rs(a.detalhe.valor) : "(vazio)"}</li>`))}</ul>`) : ""}`;
  const f = $("#lancar", tela);
  f.onsubmit = (ev) => { ev.preventDefault(); const b = f.querySelector("button"); if (!b) return; acao(b, async () => {
    const valores = {}, ruins = [];
    for (const inp of $$("input[data-secao]", f)) {
      const [v, ok] = d.lerValor(inp.value, L.centavos);
      if (ok) valores[inp.dataset.secao] = v; else ruins.push(inp.dataset.secao);
    }
    if (ruins.length) avisarDepois(`Valor inválido em: ${ruins.join(", ")}. Use o formato 12.345,67.`, "erro");
    const n = await d.lancar(mes, valores);
    avisarDepois(`Valores lançados gravados (${n} alteração(ões)).`);
    ir(`fechamento/mes/${mes}/conferir`);
  }); };
});

// ------------------------------------------------------------- impressão (1 folha A4 paisagem) e planilha .ods

const TOP_FORNECEDORES = 12;
async function dadosSaida(mes) {
  const m = await carregarMes(mes);
  if (!m) throw new Error(`Nada importado para ${mesTxt(mes)}.`);
  const { res, impEnt, impSai } = m;
  const [forn, colunas] = await d.matrizFornecedores(mes, res);
  const conf = await dadosConferencia(mes, res);
  return { mes, res, impEnt, impSai, avisos: await d.avisosDoMes(mes, res, impEnt, impSai), fornecedores: forn, colunas, ...conf, gerado: new Date() };
}
const gerTxt = (dt) => { const z = (n) => String(n).padStart(2, "0"); return `${z(dt.getDate())}/${z(dt.getMonth() + 1)}/${dt.getFullYear()} ${z(dt.getHours())}:${z(dt.getMinutes())}`; };

export function htmlImpressao(x, logo) {
  const { res, comp } = x, t = res.total;
  const top = x.fornecedores.slice(0, TOP_FORNECEDORES), outros = x.fornecedores.slice(TOP_FORNECEDORES);
  const nLinhas = res.linhas.length + x.avisos.length + top.length;
  const fonte = nLinhas <= 34 ? 8.4 : Math.max(6.8, Math.round((8.4 - 0.08 * (nLinhas - 34)) * 10) / 10);
  const confMap = Object.fromEntries(x.linhas.map((c) => [c.secao, c])), lancou = x.linhas.some((c) => c.lancado !== null);
  const per = (imp) => (imp ? `${fmtData(imp.ini)} a ${fmtData(imp.fim)}` : "não importadas");
  const cl = (v) => (v < 0 ? "neg" : v > 0 ? "pos" : "");
  return html`<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>Fechamento de ${mesTxt(x.mes)} por seção</title><style>
    @page { size: A4 landscape; margin: 8mm; } * { box-sizing: border-box; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
    body { margin: 0; font-family: Calibri, "Segoe UI", Arial, sans-serif; font-size: ${fonte}pt; color: #111; background: #fff; }
    .folha { width: 281mm; margin: 0 auto; } .cab { display: flex; align-items: center; gap: 4mm; border-bottom: 2px solid #f07c00; padding-bottom: 1mm; margin-bottom: 1.5mm; }
    .cab img { height: 10mm; } .cab h1 { margin: 0; font-size: 15pt; flex: 1; } .cab .meta { text-align: right; font-size: 7.6pt; color: #444; line-height: 1.35; }
    table { border-collapse: collapse; width: 100%; } th, td { border: 0.5pt solid #999; padding: .25mm 1.2mm; line-height: 1.15; }
    thead th { background: #fdebd3; font-size: .92em; text-align: center; } td.num { text-align: right; white-space: nowrap; font-variant-numeric: tabular-nums; }
    tr.total td { background: #f3f3f3; font-weight: 700; border-top: 1.2pt solid #333; } tr.fora td { color: #555; font-style: italic; } tr.sem td { background: #fff0f0; }
    h2 { font-size: 1.1em; margin: 1.6mm 0 .8mm; display: flex; align-items: center; gap: 1.5mm; } h2::before { content: ""; width: 1.2mm; height: 3.4mm; background: #f07c00; border-radius: .4mm; }
    .grade { display: grid; grid-template-columns: 1.55fr 1fr; gap: 3mm; } .quadro { break-inside: avoid; page-break-inside: avoid; }
    .numeros { display: grid; grid-template-columns: repeat(3, 1fr); gap: 2mm; margin: 1mm 0; } .numeros div { border: 0.5pt solid #bbb; border-radius: 1.5mm; padding: .8mm 2mm; }
    .numeros span { display: block; color: #555; font-size: .9em; } .numeros b { font-size: 1.25em; } .avisos { margin: 0; padding-left: 4mm; } .avisos li { margin-bottom: .4mm; }
    .neg { color: #c62828; font-weight: 700; } .pos { color: #145a24; font-weight: 700; } .nota { color: #555; font-size: .88em; margin: .6mm 0 0; }
    .assinatura-sistema { color: #a0a0a0; font-size: 7pt; text-align: center; margin-top: 1.5mm; }
    @media screen { body { font-size: 10pt; } .folha { width: auto; max-width: 300mm; padding: 0 4mm; } }
    .barra { background: #222; color: #fff; padding: 8px 12px; display: flex; gap: 10px; font-family: "Segoe UI", Arial, sans-serif; font-size: 14px; }
    .barra button { font-size: 14px; padding: 5px 12px; border-radius: 6px; border: 0; cursor: pointer; background: #f07c00; color: #fff; font-weight: 700; } @media print { .barra { display: none; } }
  </style></head><body><div class="barra"><button type="button" onclick="window.print()">🖨 Imprimir / Salvar PDF</button></div><div class="folha">
    <div class="cab"><img src="${logo}" alt="OPA"><h1>Fechamento de ${mesTxt(x.mes)} por seção</h1>
      <div class="meta">Saídas: ${per(x.impSai)} · Entradas: ${per(x.impEnt)}<br>Impresso em ${gerTxt(x.gerado)}</div></div>
    <table class="resumo"><thead><tr><th>Seção</th><th>Vendas</th><th>% vendas</th><th>Custo</th><th>Lucro bruto</th><th>Margem</th><th>Compras</th><th>Bonificação</th><th>Compras ÷ vendas</th>
      ${lancou ? cru("<th>Lançado</th><th>Lançado − saídas</th>") : ""}<th>Produtos</th></tr></thead><tbody>
      ${res.linhas.map((l) => { const c = confMap[l.secao]; return cru(html`<tr class="${l.fora_margem ? "fora" : ""} ${l.secao === C.SEM_SECAO ? "sem" : ""}">
        <td><b>${l.secao}</b>${l.fora_margem ? " (fora da margem)" : ""}</td><td class="num">${rs(l.vendas)}</td><td class="num">${pct(l.pct_vendas)}</td><td class="num">${rs(l.custo)}</td>
        <td class="num">${rs(C.lucro(l))}</td><td class="num"><b>${pct(C.margem(l))}</b></td><td class="num">${rs(l.compras)}</td><td class="num">${l.bonificacao ? rs(l.bonificacao) : ""}</td>
        <td class="num">${pct(C.comprasSobreVendas(l))}</td>
        ${lancou ? cru(html`<td class="num">${c && c.lancado !== null ? rs(c.lancado) : ""}</td><td class="num">${c && c.dif !== null ? cru(html`<span class="${cl(c.dif)}">${rs(c.dif)} (${pct(c.pct)})</span>`) : ""}</td>`) : ""}
        <td class="num">${l.produtos}</td></tr>`); })}
      <tr class="total"><td>TOTAL (sem as fora da margem)</td><td class="num">${rs(t.vendas)}</td><td class="num">100,0%</td><td class="num">${rs(t.custo)}</td><td class="num">${rs(C.lucro(t))}</td>
        <td class="num">${pct(C.margem(t))}</td><td class="num">${rs(t.compras)}</td><td class="num">${t.bonificacao ? rs(t.bonificacao) : ""}</td><td class="num">${pct(C.comprasSobreVendas(t))}</td>
        ${lancou ? cru(html`<td class="num">${rs(comp.lancado)}</td><td class="num">${rs(comp.lan_dif)} (${pct(comp.lan_pct)})</td>`) : ""}<td class="num">${t.produtos}</td></tr></tbody></table>
    <div class="grade"><div class="quadro"><h2>Maiores fornecedores (compras do mês)</h2><table><thead><tr><th>Fornecedor</th><th>Notas</th><th>Principais seções</th><th>Total</th></tr></thead><tbody>
      ${top.map((f) => cru(html`<tr><td>${f.nome.slice(0, 42)}${f.intragrupo ? " (intragrupo)" : ""}</td><td class="num">${f.notas.size}</td>
        <td>${Object.entries(f.secoes).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([s, v]) => `${s} ${rs(v)}`).join(" · ")}</td><td class="num"><b>${rs(f.total)}</b></td></tr>`))}
      ${outros.length ? cru(html`<tr><td colspan="3">Outros ${outros.length} fornecedor(es)</td><td class="num">${rs(outros.reduce((a, f) => a + f.total, 0))}</td></tr>`) : ""}</tbody></table></div>
      <div class="quadro"><h2>Saídas × caixa${lancou ? " × lançado" : ""}</h2><div class="numeros">
        <div><span>Saídas (relatório)</span><b>${rs(comp.saidas)}</b></div>
        <div><span>Caixa${x.faltam.length ? ` (${x.dias.length - x.faltam.length} de ${x.dias.length} dias)` : ""}</span><b>${comp.caixa !== null ? rs(comp.caixa) : "—"}</b>
          ${comp.cx_dif !== null ? cru(html`<span>dif. ${rs(comp.cx_dif)} (${pct(comp.cx_pct)}) nos mesmos dias</span>`) : ""}</div>
        <div><span>Lançado</span><b>${comp.lancado !== null ? rs(comp.lancado) : "—"}</b>${comp.lan_dif !== null ? cru(html`<span>${comp.n_lancadas} de ${comp.n_secoes} seções · dif. ${rs(comp.lan_dif)} (${pct(comp.lan_pct)})</span>`) : ""}</div></div>
        <h2>Avisos</h2><ul class="avisos">${x.avisos.length ? x.avisos.map((a) => cru(html`<li>${a}</li>`)) : cru("<li>Nenhum.</li>")}</ul>
        <p class="nota">Compras = total dos produtos das notas, sem bonificação. Notas de uso e consumo vão para USO E CONSUMO (fora da margem).</p></div></div>
    <div class="assinatura-sistema">Desenvolvido por Guilherme Silva</div></div></body></html>`;
}
async function imprimir(mes) {
  const w = window.open("", "_blank");
  if (!w) { avisar("O navegador bloqueou a janela de impressão. Permita janelas (pop-ups) para este site.", "erro"); return; }
  const x = await dadosSaida(mes);
  w.document.open(); w.document.write(htmlImpressao(x, new URL("img/logo-opa.png", location.href).href)); w.document.close();
}

const R = (c) => (c === null || c === undefined ? null : dinheiro(c));
const corDif = (v) => (v && v < 0 ? "#9c0006" : v && v > 0 ? "#1b5e20" : null);
export async function gerarOds(x) {
  const { res } = x, pl = new Planilha({ umaPagina: true });
  const per = [["Saídas", x.impSai], ["Entradas", x.impEnt]].map(([rot, imp]) => `${rot}: ` + (imp ? `${imp.ini.slice(8, 10)}/${imp.ini.slice(5, 7)} a ${imp.fim.slice(8, 10)}/${imp.fim.slice(5, 7)}/${imp.fim.slice(0, 4)} (${imp.arquivo})` : "não importadas"));
  let t = pl.novaAba("Resumo por seção", [5.2, 3.4, 2.4, 3.4, 3.4, 2.2, 3.4, 3.0, 2.6, 2.2]);
  pl.linha(t, [{ v: `Fechamento de ${mesTxt(x.mes)} por seção`, negrito: true, tamanho: "14pt", span: 10 }]);
  pl.linha(t, [{ v: per.join(" · ") + ` · gerado em ${gerTxt(x.gerado)}`, span: 10 }]);
  pl.linha(t, []);
  pl.linha(t, ["Seção", "Vendas (R$)", "% das vendas", "Custo (R$)", "Lucro bruto (R$)", "Margem", "Compras (R$)", "Bonificação (R$)", "Compras ÷ vendas", "Produtos"]
    .map((h) => ({ v: h, fundo: AZUL, negrito: true, centro: true, quebra: true })));
  for (const l of res.linhas) {
    const fundo = l.secao === C.SEM_SECAO ? AMARELO : null;
    pl.linha(t, [l.secao + (l.fora_margem ? " (fora da margem)" : ""), R(l.vendas), pctOds(l.pct_vendas), R(l.custo), R(C.lucro(l)), pctOds(C.margem(l)), R(l.compras),
      l.bonificacao ? R(l.bonificacao) : null, pctOds(C.comprasSobreVendas(l)), l.produtos].map((v) => ({ v, fundo })));
  }
  const tt = res.total;
  pl.linha(t, ["TOTAL (sem as fora da margem)", R(tt.vendas), pctOds(tt.vendas ? 100 : null), R(tt.custo), R(C.lucro(tt)), pctOds(C.margem(tt)), R(tt.compras),
    tt.bonificacao ? R(tt.bonificacao) : null, pctOds(C.comprasSobreVendas(tt)), tt.produtos].map((v) => ({ v, negrito: true, fundo: AZUL })));
  pl.linha(t, []);
  pl.linha(t, [{ v: "Avisos", negrito: true, span: 10 }]);
  for (const a of x.avisos.length ? x.avisos : ["Nenhum."]) pl.linha(t, [{ v: a, span: 10, quebra: true }]);
  pl.congelar(t, 4, 1);

  t = pl.novaAba("Lançado × saídas × caixa", [5.2, 3.4, 3.4, 3.4, 2.4]);
  pl.linha(t, [{ v: `Lançado × saídas — ${mesTxt(x.mes)}`, negrito: true, tamanho: "12pt", span: 5 }]);
  pl.tabelaDados(t, ["Seção", "Lançado (R$)", "Saídas (R$)", "Diferença (R$)", "Diferença %"],
    x.linhas.map((c) => [c.secao, R(c.lancado), R(c.saidas), { v: R(c.dif), corTexto: corDif(c.dif) }, pctOds(c.pct)]), { linhaInicial: 1 });
  const c = x.comp;
  pl.linha(t, [{ v: "TOTAL (diferença só das seções lançadas)", negrito: true }, { v: R(c.lancado), negrito: true }, { v: R(c.saidas), negrito: true }, { v: R(c.lan_dif), negrito: true }, pctOds(c.lan_pct)]);
  pl.linha(t, []);
  pl.linha(t, [{ v: "Saídas × caixa (Conferência do dia), por dia", negrito: true, span: 5 }]);
  pl.linha(t, ["Dia", "Saídas (R$)", "Caixa (R$)", "Diferença (R$)", "Diferença %"].map((h) => ({ v: h, fundo: AZUL, negrito: true, centro: true })));
  for (const y of x.dias) pl.linha(t, [dataOds(y.dia), R(y.saidas), y.caixa !== null ? R(y.caixa) : "sem caixa", { v: R(y.dif), corTexto: corDif(y.dif) }, pctOds(y.pct)]);
  if (c.caixa !== null) pl.linha(t, [{ v: "Dias com caixa", negrito: true }, { v: R(c.saidas_com_caixa), negrito: true }, { v: R(c.caixa), negrito: true }, { v: R(c.cx_dif), negrito: true }, pctOds(c.cx_pct)]);

  const cols = x.colunas, fs = x.fornecedores;
  t = pl.novaAba("Fornecedor × seção", [8.0, 1.6, ...cols.map(() => 3.0), 3.2, 3.0]);
  pl.tabelaDados(t, ["Fornecedor", "Notas", ...cols, "Total (R$)", "Bonificação (R$)"],
    fs.map((f) => [f.nome + (f.intragrupo ? " (intragrupo)" : ""), f.notas.size, ...cols.map((s) => (f.secoes[s] ? R(f.secoes[s]) : null)), R(f.total), f.bonificacao ? R(f.bonificacao) : null]));
  const bon = fs.reduce((a, f) => a + f.bonificacao, 0);
  pl.linha(t, [{ v: "TOTAL", negrito: true }, null, ...cols.map((s) => ({ v: R(fs.reduce((a, f) => a + (f.secoes[s] || 0), 0)), negrito: true })),
    { v: R(fs.reduce((a, f) => a + f.total, 0)), negrito: true }, { v: bon ? R(bon) : null, negrito: true }]);
  pl.congelar(t, 1, 1);

  t = pl.novaAba("Produtos", [1.8, 9.0, 4.4, 4.8, 3.2, 3.2, 3.2, 2.2, 3.2]);
  const prods = [...res.classificacao].sort((a, b) => (a[1].secao !== b[1].secao ? (a[1].secao < b[1].secao ? -1 : 1) : a[1].descricao < b[1].descricao ? -1 : a[1].descricao > b[1].descricao ? 1 : 0));
  pl.tabelaDados(t, ["Código", "Produto", "Seção", "Por quê", "Vendas (R$)", "Custo (R$)", "Lucro (R$)", "Margem", "Compras (R$)"], prods.map(([cod, k]) => {
    const vp = res.vendas_por_produto.get(cod), v = vp ? vp.vendas : 0, cu = vp ? vp.custo : 0;
    return [cod, k.descricao, k.secao, (C.ORIGENS[k.origem] || "") + (k.detalhe ? `: ${k.detalhe}` : ""), R(v), R(cu), R(v - cu), pctOds(v ? ((v - cu) / v) * 100 : null), R(res.compras_por_produto.get(cod) || 0)];
  }));
  pl.congelar(t, 1, 2);

  t = pl.novaAba("Itens das notas", [2.6, 7.0, 1.8, 6.0, 1.8, 8.0, 2.0, 2.6, 3.0, 4.4]);
  pl.tabelaDados(t, ["Emissão", "Fornecedor", "NF", "Operação", "Código", "Produto", "Qtd", "Unitário (R$)", "Total (R$)", "Seção"],
    (await d.itensEntrada(x.mes)).map((it) => [it.emissao ? dataOds(it.emissao) : null, it.fornecedor, it.numero, it.operacao, it.codigo, it.descricao, Number(it.qtd),
      R(it.unitario), R(it.total), res.secao_do_item.get(it.id) || C.SEM_SECAO]));
  pl.congelar(t, 1, 0);
  return pl.gerar();
}
async function planilha(mes) {
  baixar(await gerarOds(await dadosSaida(mes)), `fechamento_secoes_${mes}.ods`);
}
