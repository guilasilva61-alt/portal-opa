// Painel gerencial — alertas automáticos do período (porta de web/gerencial_alertas.py), com os mesmos números das abas.
// Cada alerta: nível (alta | media | info), grupo, título, detalhe, sugestão e o link para a origem.
import { reais } from "../../fechamento/leitores.js";
import { SEM_SECAO } from "../../fechamento/classificacao.js";
import * as fd from "../fechamento/dados.js";
import * as gd from "./dados.js";

export const NIVEIS = { alta: "🔴 Atenção", media: "🟠 Verificar", info: "🔵 Informação" };
const ORDEM = { alta: 0, media: 1, info: 2 };
export const LIMITES = { compras_vendas: 100.0, faltas_operadora: 3, falta_total: -5000 };

const p1 = (v) => v.toFixed(1).replace(".", ",") + "%";
const br = (iso) => { const s = String(iso).slice(0, 10); return `${s.slice(8, 10)}/${s.slice(5, 7)}/${s.slice(0, 4)}`; };
const ddmm = (iso) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;
const qs = (o) => new URLSearchParams(Object.entries(o).filter(([, v]) => v !== "" && v !== null && v !== undefined)).toString();
const cmp = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

/** Operadoras com 3+ faltas no período (alta) ou com faltas somando mais de R$ 50 (média). */
export function operadorasRecorrentes(operadoras) {
  const out = [];
  for (const o of operadoras) {
    const faltas = o.dias.filter((x) => x.diferenca < 0), soma = faltas.reduce((a, x) => a + x.diferenca, 0);
    if (faltas.length >= LIMITES.faltas_operadora) out.push([o, faltas, soma, "alta"]);
    else if (faltas.length && soma <= LIMITES.falta_total) out.push([o, faltas, soma, "media"]);
  }
  return out;
}

/** d = dados(...); link(destino, trocar) = endereço com os mesmos filtros. */
export async function alertas(d, link) {
  const f = d.filtros, p = d.periodo, out = [];
  const add = (nivel, grupo, titulo, detalhe = "", sugestao = "", url = "") => out.push({ nivel, rotulo: NIVEIS[nivel], grupo, titulo, detalhe, sugestao, link: url });
  const membros = gd.membrosDaSelecao(d);
  const secs = d.secoes_todas.filter((s) => !membros || membros.has(s.secao));

  // ---- seções: compras acima das vendas, margem negativa
  for (const s of secs) {
    if (s.vendas > 0 && s.compras && (s.compras / s.vendas) * 100 > LIMITES.compras_vendas)
      add(s.compras > 2 * s.vendas ? "alta" : "media", "Seções", `${s.secao}: compras ${p1((s.compras / s.vendas) * 100)} das vendas`,
        `Compras R$ ${reais(s.compras)} × vendas R$ ${reais(s.vendas)} em ${p.rotulo()}.`,
        "Revise se são compras de uso e consumo (material da própria loja) ou estoque que ainda vai ser vendido. Nota de uso e consumo com a operação errada, ou produto na seção errada, distorce a seção.",
        link("detalhe/compras", { secao: s.secao }));
    if (s.vendas > 0 && s.lucro_bruto < 0)
      add("alta", "Seções", `${s.secao}: margem bruta negativa (${p1(s.margem_bruta)})`, `Vendas R$ ${reais(s.vendas)}, custo R$ ${reais(s.custo)}.`,
        "Confira o custo dos produtos (cadastro no Siscomsoft) e os preços de venda.", link("detalhe/vendas", { secao: s.secao }));
  }

  // ---- metas
  for (const m of d.metas_status) {
    if (m.ok) continue;
    if (m.tipo === "R$") add("media", "Metas", `Vendas abaixo da meta: ${p1(m.atingido)} atingido`, `${m.obs ? "Projeção" : "Vendas"} R$ ${reais(m.valor)} × meta R$ ${reais(m.alvo)}.`,
      "Veja os dias da semana e as seções que mais caíram.", link(""));
    else if (m.meta === "Perda") add("alta", "Perdas", `${m.secao}: perda ${p1(m.valor)} da venda, acima da meta (${p1(m.alvo)})`, "",
      "Veja os produtos e os motivos que mais perderam.", link("painel/perdas", { secao: m.secao }));
    else add("media", "Metas", `${m.secao}: ${m.meta.toLowerCase()} ${p1(m.valor)}, abaixo da meta (${p1(m.alvo)})`, "",
      "Confira preços, custos e perdas da seção.", link("painel/secoes", { secao: m.secao }));
  }
  // perda sem meta da seção: só avisa se passar de 3% da venda
  const comMeta = new Set(d.metas_status.filter((m) => m.meta === "Perda").map((m) => m.secao));
  for (const x of gd.analisePerdas(d).secoes)
    if (!comMeta.has(x.secao) && x.pct !== null && x.pct > 3)
      add("media", "Perdas", `${x.secao}: perda ${p1(x.pct)} da venda`, `R$ ${reais(x.valor)} lançados. Cadastre uma meta de perda para acompanhar.`, "",
        link("painel/perdas", { secao: x.secao }));
  const neg = d.abc_lucro.negativos;
  if (neg.length)
    add("info", "Seções", `${neg.length} produto(s) vendido(s) abaixo do custo`,
      `Prejuízo somado: R$ ${reais(-neg.reduce((a, x) => a + x.valor, 0))}. Maior: ${neg[0].descricao}.`,
      "Confira custo e preço desses produtos (promoção, troca de fornecedor ou cadastro errado).", link("abc", { por: "lucro", ancora: "negativos" }));

  // ---- caixa
  const k = d.controle.caixa;
  if (k.lista_abertos.length) {
    const dias = [...new Set(k.lista_abertos.map((x) => x.data))].sort();
    add(k.lista_abertos.length >= 3 ? "alta" : "media", "Caixa", `${k.lista_abertos.length} fechamento(s) de caixa ainda não fechado(s)`,
      "Dias: " + dias.slice(0, 12).map(ddmm).join(", ") + (dias.length > 12 ? " …" : ""),
      "Termine os fechamentos: a diferença de caixa só conta depois de fechado.", "#/caixa/historico");
  }
  const comFech = new Set([...(d.controle.fpd || new Map())].filter(([, fs]) => fs.length).map(([dia]) => dia));
  const semFech = d.vendas.dias_caixa.filter((x) => !comFech.has(x)).sort();
  if (semFech.length)
    add("media", "Caixa", `${semFech.length} dia(s) com relatório de vendas e nenhum fechamento de caixa`,
      "Dias: " + semFech.slice(0, 12).map(ddmm).join(", ") + (semFech.length > 12 ? " …" : ""),
      "Abra o fechamento de cada operadora no Fechamento de Caixa.", `#/caixa?${qs({ data: semFech[0] })}`);
  for (const [o, faltas, soma, nivel] of operadorasRecorrentes(k.operadoras))
    add(nivel, "Caixa", `Diferença recorrente: ${o.nomes.join(", ")} — ${faltas.length} falta(s), R$ ${reais(soma)}`,
      "Dias: " + faltas.slice(0, 8).map((x) => `${ddmm(x.data)} (${reais(x.diferenca)})`).join(", "),
      "Converse com a operadora e confira troco, sangrias e comprovantes.", `#/caixa/historico?${qs({ operadora: o.operadora })}`);

  // ---- estoque, intragrupo, sem seção
  for (const inv of await fd.inventarios())
    if (inv.n_negativos && (!membros || membros.has(inv.secao)))
      add("media", "Estoque", `Estoque negativo em ${inv.secao}: ${inv.n_negativos} produto(s)`,
        `Inventário de ${inv.data ? br(inv.data) : "?"}: R$ ${reais(inv.total_negativos)} negativos (total do grupo R$ ${reais(inv.total)}).`,
        "Estoque negativo = venda sem entrada (nota não lançada) ou produto vendido com o código de outro.", "#/fechamento");
  const nomesGrupo = await fd.intragrupo(), intra = new Map();
  for (const it of d.base.itens)
    if (fd.eIntragrupo(it.fornecedor, nomesGrupo) && (!membros || membros.has(it.secao))) intra.set(it.fornecedor, (intra.get(it.fornecedor) || 0) + it.total);
  for (const [forn, v] of intra)
    add("info", "Compras", `Compras intragrupo: ${forn} R$ ${reais(v)}`, "Compras entre lojas do grupo entram nas compras da seção.",
      "Confira se o preço de transferência está certo, para não distorcer a margem.", link("detalhe/compras", { q: forn }));
  const sem = [...d.base.vpp.values()].filter((x) => x.secao === SEM_SECAO);
  const itSem = d.base.itens.filter((it) => it.secao === SEM_SECAO);
  const nSem = new Set([...sem.map((x) => x.codigo), ...itSem.map((it) => it.codigo)]).size;
  if (nSem && (!membros || membros.has(SEM_SECAO)))
    add("media", "Seções", `${nSem} produto(s) sem seção`,
      `Vendas R$ ${reais(sem.reduce((a, x) => a + x.vendas, 0))}, compras R$ ${reais(itSem.reduce((a, it) => a + it.total, 0))}.`,
      "Corrija em “Revisar seções” do Fechamento do mês (a correção vale para sempre).", `#/fechamento/mes/${p.mes}/revisar?${qs({ secao: SEM_SECAO })}`);

  // ---- dados faltando
  for (const m of p.meses()) {
    const imp = await fd.importacao(m, "saidas"), mt = `${m.slice(5)}/${m.slice(0, 4)}`;
    if (!imp) add("alta", "Dados", `Saídas de ${mt} não importadas`, "Sem elas o período fica incompleto.", "Importe o relatório de saídas no Fechamento do mês.", "#/fechamento");
    else {
      const ini = p.ini > `${m}-01` ? p.ini : `${m}-01`, fim = p.fim < `${m}-31` ? p.fim : `${m}-31`;
      if (imp.fim && imp.fim < fim) add("info", "Dados", `Saídas de ${mt} importadas só até ${br(imp.fim)}`, "Os dias seguintes do período ainda não têm vendas.",
        "Importe o relatório de saídas atualizado quando o mês fechar.", "#/fechamento");
      else if (imp.ini && imp.ini > ini) add("info", "Dados", `Saídas de ${mt} só a partir de ${br(imp.ini)}`, "", "", "#/fechamento");
    }
    if (!(await fd.importacao(m, "entradas")))
      add("media", "Dados", `Entradas (notas) de ${mt} não importadas`, "Sem elas não há compras por seção nem compras ÷ vendas.",
        "Importe o relatório de entradas no Fechamento do mês.", "#/fechamento");
  }
  const cart = d.custos.cartao, diasVenda = Object.keys(d.base.vendas_dia).length;
  if (cart.fonte !== "conciliação")
    add("media", "Dados", "Extrato não conciliado no período: taxa de cartão estimada",
      `Usando a taxa da configuração (${cart.taxa !== null ? p1(cart.taxa) : "—"}).`,
      "Faça a Conciliação Bancária com o extrato Sicoob/SIPAG para ter a taxa real.", "#/conciliacao");
  else if (cart.dias < diasVenda)
    add("info", "Dados", `Conciliação feita em ${cart.dias} de ${diasVenda} dia(s) com venda`, "A taxa de cartão vale só para os dias conciliados.", "", "#/conciliacao");
  if (!d.parcial) {
    if (!d.custos.folha_det.total)
      add("media", "Dados", "Folha do período não lançada", "Sem folha, a margem de contribuição e o resultado ficam maiores.", "Lance a folha na Gestão de Folha.", "#/folha");
    for (const m of p.meses())
      if (!(await gd.despesas(m)).some((x) => x.tipo === "FIXA"))
        add("media", "Dados", `Nenhuma despesa fixa lançada em ${m.slice(5)}/${m.slice(0, 4)}`, "Aluguel, energia, contador, sistema… sem elas o resultado fica maior que o real.",
          "Lance em Despesas (ou use “copiar fixas do mês anterior”).", `#/gerencial/despesas?mes=${m}`);
  }
  const diasCx = new Set(d.vendas.dias_caixa);
  const faltaRel = Object.keys(d.base.vendas_dia).filter((dia) => !diasCx.has(dia)).sort();
  if (faltaRel.length && !f.soFechados)
    add("info", "Dados", `${faltaRel.length} dia(s) com venda sem relatório de vendas no Fechamento de Caixa`,
      "Dias: " + faltaRel.slice(0, 15).map(ddmm).join(", ") + (faltaRel.length > 15 ? " …" : ""),
      "Sem o relatório não há cupons, ticket, formas de recebimento nem conferência do caixa nesses dias.", "#/caixa");
  const fdr = await import("../funcionarios/dados.js"), rg = await import("../../rh/regras.js");
  const semSetor = (await fdr.todos()).filter((x) => ativoNoPeriodo(rg, x, p) && !String(x.setor || "").trim());
  if (semSetor.length)
    add("info", "Pessoas", `${semSetor.length} funcionário(s) sem setor no cadastro`,
      "A folha deles vai para a folha GERAL (rateada pelas vendas), não para a seção onde trabalham.", "Preencha o setor no cadastro de Funcionários.", "#/funcionarios/cadastro");

  out.sort((a, b) => ORDEM[a.nivel] - ORDEM[b.nivel] || cmp(a.grupo, b.grupo) || cmp(a.titulo, b.titulo));
  return out;
}
/** Ativo em algum dia do período (admitido antes do fim e não desligado antes do início). */
export const ativoNoPeriodo = (rg, func, p) => rg.ativoNoDia(func, func.admissao && func.admissao.slice(0, 10) > p.ini ? func.admissao.slice(0, 10) : p.ini) && !(func.admissao && func.admissao.slice(0, 10) > p.fim);
export const resumo = (lista) => Object.fromEntries(Object.keys(NIVEIS).map((n) => [n, lista.filter((a) => a.nivel === n).length]));
