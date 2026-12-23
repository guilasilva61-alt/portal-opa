// Início: saudação, “Sua rotina de hoje”, “Resumo de hoje” (blocos, cada um só para quem tem o módulo) e os módulos.
// Porta de web/painel_dia.py + templates/portal.html + templates/painel/* + a busca rápida (Ctrl+K) do static/portal.js.
// Cada bloco carrega sozinho: um bloco demorado não segura os outros e um erro fica só no bloco dele.
import { rota } from "../main.js";
import { html, cru, icone, $, $$ } from "../ui.js";
import * as sessao from "../sessao.js";
import { banco } from "../banco.js";
import { hojeIso, somaDias } from "../util.js";

const DIAS_CAIXA = 5, PENDENTES = ["EM ABERTO", "PROCESSANDO", "REVER"];
const DIAS_SEMANA = ["domingo", "segunda-feira", "terça-feira", "quarta-feira", "quinta-feira", "sexta-feira", "sábado"];
const MESES = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
const ddmm = (iso) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;
const reais = (c) => { const n = Math.abs(c), r = Math.floor(n / 100); return (c < 0 ? "-" : "") + String(r).replace(/\B(?=(\d{3})+(?!\d))/g, ".") + "," + String(n % 100).padStart(2, "0"); };
const nomeCurto = (f) => (f.apelido || "").trim() || (f.nome || "").split(/\s+/).slice(0, 2).join(" ");

export function saudacao() {
  const h = new Date().getHours();
  return h < 12 ? "Bom dia" : h < 18 ? "Boa tarde" : "Boa noite";
}
export function hojeExtenso(d = new Date()) {
  const s = DIAS_SEMANA[d.getDay()];
  return `${s.charAt(0).toUpperCase() + s.slice(1)}, ${d.getDate()} de ${MESES[d.getMonth()]}`;
}

// ------------------------------------------------------------- dados dos blocos (memória curta: rotina e blocos usam os mesmos)

const memo = new Map();
function uma(chave, fn) {
  const c = memo.get(chave);
  if (c && Date.now() - c.em < 20000) return c.p;
  const p = fn();
  memo.set(chave, { p, em: Date.now() });
  p.catch(() => memo.delete(chave));
  return p;
}

async function datasReais() {
  const dc = await import("./caixa/dados.js");
  const datas = await dc.datasAtuais();
  const saida = [];
  for (const v of datas) {                       // relatório marcado como TESTE não conta
    const rel = await banco.obter("caixa_relatorios", v.hash);
    if (!(rel && rel.teste)) saida.push(v);
    if (saida.length >= DIAS_CAIXA) break;
  }
  return saida;
}
export const dadosCaixa = () => uma("caixa", async () => {
  const { montarDia } = await import("./caixa/telas.js");
  const dc = await import("./caixa/dados.js");
  await dc.carregarConfig();
  const reaisD = await datasReais();
  const dias = [];
  for (const v of reaisD) {
    const cont = { "EM ABERTO": 0, PROCESSANDO: 0, REVER: 0, FECHADO: 0 };
    for (const c of (await montarDia(v.data)).cartoes) cont[c.status] = (cont[c.status] || 0) + 1;
    dias.push({ data: v.data, cont, pendentes: PENDENTES.reduce((a, s) => a + cont[s], 0), versao: v });
  }
  return { dias, pendentes: dias.reduce((a, x) => a + x.pendentes, 0), ultimo: reaisD[0] || null };
});
export const dadosVales = () => uma("vales", async () => {
  const vs = await (await import("./socios/dados.js")).valesPendentes();
  return { qtd: vs.length, valor: vs.reduce((a, v) => a + v.valor, 0), a_conferir: vs.filter((v) => v.a_conferir).length,
    itens: vs.slice(0, 4).map((v) => ({ data: v.data, nome: v.cliente_nome, valor: v.valor, conferir: !!v.a_conferir })) };
});
export const dadosEscala = () => uma("escala", async () => {
  const fd = await import("./funcionarios/dados.js"), es = await import("./escala.js"), rhe = await import("../rh/escala.js");
  const hoje = hojeIso(), ce = rhe.configEscala(await fd.cfgRH());
  const funcs = await fd.funcionarios({ ativosEm: [hoje, hoje], semEncostados: true });
  const turnos = await es.lerEscala(hoje, hoje);
  const grupos = new Map(), folga = [];
  let sem = 0;
  for (const f of funcs) {
    const cod = turnos.get(rhe.k(f.id, hoje)) || "";
    if (!cod) sem++;
    else if (ce.folga.has(cod)) folga.push(nomeCurto(f));
    else {
      const t = ce.turnos[cod], nome = t ? t.nome.charAt(0) + t.nome.slice(1).toLowerCase() : cod;
      if (!grupos.has(nome)) grupos.set(nome, []);
      grupos.get(nome).push(nomeCurto(f));
    }
  }
  return { hoje, trabalhando: [...grupos.values()].reduce((a, l) => a + l.length, 0), grupos: [...grupos].sort((a, b) => (a[0] < b[0] ? -1 : 1)),
    folga: folga.sort(), sem, total: funcs.length };
});
export const dadosOcorrencias = () => uma("ocorrencias", async () => {
  const fd = await import("./funcionarios/dados.js"), hoje = hojeIso(), cr = await fd.cfgRH();
  const funcs = new Map((await fd.todos()).map((f) => [f.id, f]));
  return { hoje, itens: (await fd.ocorrencias(hoje, hoje)).map((o) => {
    const t = cr.tipos[o.tipo], f = funcs.get(o.funcionario_id);
    return { nome: f ? nomeCurto(f) : "?", tipo: t ? t.nome : o.tipo, cor: t ? t.cor : "#9e9e9e", cor_texto: t ? t.cor_texto : "#000" };
  }) };
});
export const dadosConciliacao = () => uma("conciliacao", async () => {
  const itens = (await banco.listar("conciliacoes")).filter((i) => !i.teste).sort((a, b) => (a._id < b._id ? 1 : -1));
  return { ultimo: itens[0] || null };
});
export const dadosEncartes = () => uma("encartes", async () => ({ listas: await (await import("./encartes/dados.js")).ultimasListas(4) }));

// ------------------------------------------------------------- blocos (HTML)

const numero = (n, alerta) => cru(html`<div class="pd-numero ${alerta === undefined ? "" : alerta ? "pd-alerta" : "pd-ok"}" data-conta="${n}">${n}</div>`);
const BLOCOS = [   // nome, módulo, título, ícone, destino, dados, desenho
  ["caixa", "caixa", "Caixas a fechar", "caixa", "#/caixa", dadosCaixa, (d) => !d.dias.length ? '<p class="pd-vazio">Nenhum relatório de vendas enviado ainda.</p>' : html`
    ${numero(d.pendentes, d.pendentes > 0)}<p class="pd-legenda">${d.pendentes ? "caixa(s) ainda sem fechar" : "tudo fechado nos últimos dias"}</p>
    <ul class="pd-lista">${d.dias.map((x) => cru(html`<li><a href="#/caixa?data=${x.data}"><span class="pd-data">${ddmm(x.data)}</span><span class="pd-chips">
      ${PENDENTES.filter((s) => x.cont[s]).map((s) => cru(html`<span class="selo-status st-${s.replace(" ", "-")}">${x.cont[s]} ${s}</span> `))}
      ${x.pendentes ? "" : cru(html`<span class="selo-status st-FECHADO">${x.cont.FECHADO} FECHADO</span>`)}</span></a></li>`))}</ul>`],
  ["vales", "socios", "Vales de sócio a lançar", "socios", "#/socios/extrato", dadosVales, (d) => html`${numero(d.qtd, d.qtd > 0)}
    <p class="pd-legenda">${d.qtd ? cru(html`vale(s) a lançar · R$ ${reais(d.valor)}${d.a_conferir ? cru(html` · <b>${d.a_conferir} A CONFERIR</b>`) : ""}`) : "nenhum vale pendente"}</p>
    ${d.itens.length ? cru(html`<ul class="pd-lista">${d.itens.map((v) => cru(html`<li><a href="#/socios/extrato"><span class="pd-data">${ddmm(v.data)}</span>
      <span class="pd-texto">${v.nome}</span><span class="pd-valor">R$ ${reais(v.valor)}</span>${v.conferir ? cru('<span class="selo-status st-PROCESSANDO">A CONFERIR</span>') : ""}</a></li>`))}</ul>`) : ""}`],
  ["escala", "escala", "Escala de hoje", "escala", "#/escala", dadosEscala, (d) => !d.total ? '<p class="pd-vazio">Nenhum funcionário ativo cadastrado.</p>' : html`
    ${numero(d.trabalhando)}<p class="pd-legenda">trabalhando hoje (${ddmm(d.hoje)})${d.folga.length ? ` · ${d.folga.length} de folga` : ""}${d.sem ? ` · ${d.sem} sem escala` : ""}</p>
    <ul class="pd-lista pd-grupos">${d.grupos.map(([t, nomes]) => cru(html`<li><span class="pd-linha"><span class="pd-data">${t}</span><span class="pd-texto" title="${nomes.join(", ")}">${nomes.join(", ")}</span></span></li>`))}
      ${d.folga.length ? cru(html`<li><span class="pd-linha"><span class="pd-data">Folga</span><span class="pd-texto" title="${d.folga.join(", ")}">${d.folga.join(", ")}</span></span></li>`) : ""}</ul>
    ${d.sem === d.total ? cru('<p class="pd-vazio"><a href="#/escala">A escala de hoje ainda não foi preenchida.</a></p>') : ""}`],
  ["ocorrencias", "funcionarios", "Ocorrências de hoje", "funcionarios", "#/funcionarios/dia", dadosOcorrencias, (d) => html`${numero(d.itens.length, d.itens.length > 0)}
    <p class="pd-legenda">${d.itens.length ? `ocorrência(s) hoje (${ddmm(d.hoje)})` : "nenhuma ocorrência hoje"}</p>
    ${d.itens.length ? cru(html`<ul class="pd-lista">${d.itens.slice(0, 6).map((o) => cru(html`<li><a href="#/funcionarios/dia"><span class="pd-texto">${o.nome}</span>
      <span class="tipo-chip" style="background: ${o.cor}; color: ${o.cor_texto}">${o.tipo}</span></a></li>`))}</ul>`) : ""}`],
  ["conciliacao", "conciliacao", "Última conciliação", "conciliacao", "#/conciliacao", dadosConciliacao, (d) => {
    if (!d.ultimo) return '<p class="pd-vazio">Nenhuma conciliação feita ainda. <a href="#/conciliacao">Fazer agora</a></p>';
    const u = d.ultimo, c = u.contagem || {};
    return html`<a class="pd-conc" href="#/conciliacao/r/${u._id}"><span class="pd-legenda">vendas de <b>${(u.periodo || {}).vendas || ""}</b> · feita em ${u.gerado_em_txt || ""}</span>
      <span class="pd-chips"><span class="selo ok">${c.ok || 0} OK</span>${c.problema ? cru(html` <span class="selo problema">${c.problema} divergente(s)</span>`) : ""}${c.falta ? cru(html` <span class="selo falta">${c.falta} sem dado</span>`) : ""}</span></a>`;
  }],
  ["encartes", "encartes", "Encartes recentes", "encartes", "#/encartes", dadosEncartes, (d) => !d.listas.length
    ? '<p class="pd-vazio">Nenhuma lista ainda. <a href="#/encartes">Criar encartes</a></p>'
    : html`<ul class="pd-lista">${d.listas.map((l) => cru(html`<li><a href="#/encartes/lista/${l.id}"><span class="pd-texto">${l.nome}</span><span class="pd-valor">${l.qtd} produto(s)</span></a></li>`))}</ul>`],
];

// ------------------------------------------------------------- rotina do dia

const passo = (titulo, explica, estado, detalhe, acaoTxt, url) => ({ titulo, explica, estado, detalhe, acao: acaoTxt, url });
async function passoRelatorio() {
  const { ultimo } = await dadosCaixa();
  const explica = "Exporte as vendas do Siscomsoft e envie no Fechamento de Caixa. É a base para fechar os caixas.";
  if (!ultimo) return passo("Enviar o relatório de vendas", explica, "pendente", "Nenhum relatório enviado ainda.", "Enviar relatório", "#/caixa");
  const em = ultimo.enviado_em || "";
  const detalhe = `Vendas de ${ddmm(ultimo.data)} · enviado em ${ddmm(em.slice(0, 10))} às ${em.slice(11, 16)}${ultimo.enviado_por ? ` por ${ultimo.enviado_por}` : ""}`;
  return passo("Enviar o relatório de vendas", explica, ultimo.data >= somaDias(hojeIso(), -1) ? "feito" : "pendente", detalhe, "Enviar relatório", "#/caixa");
}
async function passoCaixas() {
  const b = await dadosCaixa();
  const explica = "Confira os comprovantes de cada operadora (crédito, débito, PIX) com as vendas do sistema.";
  if (!b.dias.length) return passo("Fechar os caixas", explica, "pendente", "Aguardando o relatório de vendas.", "Abrir caixas", "#/caixa");
  const ult = b.dias[0], total = Object.values(ult.cont).reduce((a, n) => a + n, 0);
  let detalhe = `${ult.cont.FECHADO} de ${total} fechados em ${ddmm(ult.data)}`;
  if (ult.cont.PROCESSANDO) detalhe += ` · ${ult.cont.PROCESSANDO} em andamento`;
  const antigos = b.pendentes - ult.pendentes;
  if (antigos) detalhe += ` · ${antigos} pendente(s) de dias anteriores`;
  const pend = b.dias.find((x) => x.pendentes);
  const estado = !b.pendentes ? "feito" : ult.cont.FECHADO || ult.cont.PROCESSANDO ? "andamento" : "pendente";
  return passo("Fechar os caixas", explica, estado, detalhe, "Fechar agora", `#/caixa?data=${(pend || ult).data}`);
}
async function passoVales() {
  const v = await dadosVales();
  const explica = "Vales que os sócios pegaram na loja e que ainda precisam ser lançados na conta de cada um.";
  if (!v.qtd) return passo("Conferir os vales de sócio", explica, "feito", "Nenhum vale pendente.", "Ver vales", "#/socios/extrato");
  return passo("Conferir os vales de sócio", explica, "pendente", `${v.qtd} vale(s) · R$ ${reais(v.valor)}${v.a_conferir ? ` · ${v.a_conferir} a conferir` : ""}`, "Conferir vales", "#/socios/extrato");
}
async function passoConciliacao() {
  const { ultimo: r } = await dadosConciliacao();
  const explica = "Compare as vendas do Siscomsoft com o extrato do Sicoob (maquininha SIPAG e PIX).";
  if (!r) return passo("Fazer a conciliação bancária", explica, "pendente", "Nenhuma conciliação feita ainda.", "Conciliar", "#/conciliacao");
  const g = r.gerado_em || "";
  let detalhe = `Última em ${ddmm(g.slice(0, 10))} às ${g.slice(11, 16)}`;
  if ((r.periodo || {}).vendas) detalhe += ` (vendas de ${r.periodo.vendas})`;
  return passo("Fazer a conciliação bancária", explica, g.slice(0, 10) === hojeIso() ? "feito" : "pendente", detalhe, "Conciliar", "#/conciliacao");
}
const PASSOS = [["caixa", passoRelatorio], ["caixa", passoCaixas], ["socios", passoVales], ["conciliacao", passoConciliacao]];

export async function rotina() {
  const passos = [];
  for (const [mod, fn] of PASSOS) {
    if (!sessao.temModulo(mod)) continue;
    try { passos.push(await fn()); } catch (e) { console.error("rotina do dia", e); }   // um passo com erro não esconde os outros
  }
  passos.forEach((p, i) => { p.numero = i + 1; });
  const prox = passos.find((p) => p.estado !== "feito");
  if (prox) prox.proximo = true;
  return { passos, feitos: passos.filter((p) => p.estado === "feito").length, total: passos.length };
}
const CHECK = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="m5 12.5 4.5 4.5L19 7.5"/></svg>';
const SETA = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12h14M13 6l6 6-6 6"/></svg>';
function htmlRotina({ passos, feitos, total }) {
  const pct = total ? Math.round((100 * feitos) / total) : 0;
  const ESTADO = { feito: "feito", andamento: "em andamento", pendente: "a fazer" };
  return html`<div class="rt-progresso" role="progressbar" aria-valuemin="0" aria-valuemax="${total}" aria-valuenow="${feitos}">
    <span class="rt-progresso-txt">${feitos === total ? "Tudo em dia por hoje" : cru(html`<b>${feitos}</b> de ${total} passos feitos`)}</span>
    <span class="rt-barra"><i style="width: 0" data-largura="${pct}%"></i></span></div>
    <ol class="rt-passos">${passos.map((p) => cru(html`<li class="rt-passo rt-${p.estado}${p.proximo ? " rt-proximo" : ""}">
      <span class="rt-marca" aria-hidden="true">${p.estado === "feito" ? cru(CHECK) : p.numero}</span>
      <div class="rt-texto"><span class="rt-titulo">${p.titulo} <span class="rt-estado">${ESTADO[p.estado]}</span></span>
        <span class="rt-detalhe">${p.detalhe}</span>${p.estado !== "feito" ? cru(html`<span class="rt-explica">${p.explica}</span>`) : ""}</div>
      ${p.proximo ? cru(html`<a class="botao-grande rt-acao" href="${p.url}">${p.acao} ${cru(SETA)}</a>`) : cru(html`<a class="rt-link" href="${p.url}">${p.estado === "feito" ? "Abrir" : p.acao}</a>`)}</li>`))}</ol>`;
}

// ------------------------------------------------------------- cartões dos módulos

const MODULOS_INICIO = [
  ["conciliacao", "Conciliação Bancária", "conciliacao", "conciliacao", "Vendas do Siscomsoft × extrato do Sicoob (maquininha SIPAG e PIX)"],
  ["caixa", "Fechamento de Caixa", "caixa", "caixa", "Comprovantes físicos (crédito, débito, PIX) × vendas do sistema, por operadora"],
  ["funcionarios", "Gestão de Funcionários", "funcionarios", "funcionarios", "Faltas, atrasos, atestados e outras ocorrências do mês, com o motivo"],
  ["escala", "Escala", "escala", "escala", "Escala mensal dos funcionários: turnos, folgas, impressão e .ods"],
  ["socios", "Gestão Financeira dos Sócios", "socios", "socios", "Dinheiro que cada sócio coloca ou tira da empresa, com o motivo, e o saldo de cada um"],
  ["folha", "Gestão de Folha", "folha", "folha", "Recibos de gratificação: total a receber − valor pago na folha, por motivo"],
  ["encartes", "Encartes Rápidos", "encartes", "encartes", "Cartazes de OFERTA prontos para imprimir: digite ou cole a lista do WhatsApp"],
  ["fechamento", "Fechamento do mês", "fechamento", "fechamento", "Vendas, custo, margem e compras por seção (açougue, hortifruti, padaria…) e por fornecedor"],
  ["admin/usuarios", "Administração", "admin", "admin", "Usuários e permissões, dados de teste e auditoria"],
];

// ------------------------------------------------------------- tela

function contar(el) {
  const alvo = Number(el.dataset.conta);
  const calma = window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (calma || !alvo) { el.textContent = String(alvo || 0); return; }
  let t0 = null;
  const passoAnim = (t) => {
    if (!t0) t0 = t;
    const p = Math.min(1, (t - t0) / 600);
    el.textContent = String(Math.round(alvo * (1 - Math.pow(1 - p, 3))));
    if (p < 1) requestAnimationFrame(passoAnim);
  };
  el.textContent = "0"; requestAnimationFrame(passoAnim);
}
function encher(corpo) {
  $$("[data-conta]", corpo).forEach(contar);
  $$("[data-largura]", corpo).forEach((i) => requestAnimationFrame(() => requestAnimationFrame(() => { i.style.width = i.dataset.largura; })));
}

rota("", "Início", null, async (tela) => {
  memo.clear();
  const u = sessao.usuario, nome = (u.nome || "").split(/\s+/)[0] || "bem-vindo";
  const blocos = BLOCOS.filter(([, mod]) => sessao.temModulo(mod));
  const temRotina = PASSOS.some(([m]) => sessao.temModulo(m));
  const mods = MODULOS_INICIO.filter(([, , , m]) => sessao.temModulo(m));
  tela.innerHTML = html`<div class="portal-ola"><div><h1>${saudacao()}, ${nome}</h1><p>${hojeExtenso()}</p></div></div>
    ${temRotina ? cru(html`<section class="rotina carregando" id="rotina" aria-label="Rotina do dia"><div class="rotina-cabeca"><h2>Sua rotina de hoje</h2>
      <p>Os passos de todo dia, na ordem. O próximo fica em destaque — é só clicar para fazer.</p></div><div class="pd-corpo" aria-live="polite"></div></section>`) : ""}
    ${blocos.length ? cru(html`<h2 class="secao-titulo">Resumo de hoje</h2><section class="painel-dia" aria-label="Painel do dia">
      ${blocos.map(([n, , titulo, ic, url]) => cru(html`<article class="pd-bloco carregando" data-bloco="${n}"><a class="pd-cabeca" href="${url}">${icone(ic)}<h2>${titulo}</h2><span class="ir">${icone("seta")}</span></a>
        <div class="pd-corpo" aria-live="polite"></div></article>`))}</section>
      <h2 class="secao-titulo">Módulos <small>o que cada um faz</small></h2>`) : ""}
    <div class="cartoes">${mods.map(([cam, rot, ic, , desc]) => cru(html`<a class="cartao" href="#/${cam}"><span class="cartao-icone">${icone(ic)}</span>
      <span class="cartao-texto"><span class="cartao-titulo">${rot}</span><span class="cartao-desc">${desc}</span></span><span class="ir">${icone("seta")}</span></a>`))}</div>
    ${u.perfil !== "ADMIN" && !(u.modulos || []).length ? cru('<p class="faixa amarela">Seu usuário ainda não tem nenhum módulo liberado. Peça ao administrador.</p>') : ""}`;
  let vivo = true;
  for (const [n, , titulo, , , dados, desenho] of blocos) {
    const art = $(`[data-bloco="${n}"]`, tela), corpo = $(".pd-corpo", art);
    dados().then((d) => { if (!vivo) return; corpo.innerHTML = desenho(d); art.classList.remove("carregando"); encher(corpo); })
      .catch((e) => { console.error("painel do dia", n, e); if (!vivo) return; corpo.innerHTML = html`<p class="pd-vazio">Não foi possível carregar “${titulo}” agora. Abra o módulo pelo menu.</p>`; art.classList.remove("carregando"); });
  }
  const rt = $("#rotina", tela);
  if (rt) rotina().then((r) => { if (!vivo) return; const c = $(".pd-corpo", rt); c.innerHTML = htmlRotina(r); rt.classList.remove("carregando"); encher(c); })
    .catch((e) => { console.error("rotina do dia", e); if (vivo) { $(".pd-corpo", rt).innerHTML = '<p class="pd-vazio">Não foi possível carregar agora.</p>'; rt.classList.remove("carregando"); } });
  return () => { vivo = false; };
});

// ------------------------------------------------------------- busca rápida (Ctrl+K)

const semAcento = (s) => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
export function destinos() {
  const t = sessao.temModulo, s = [];
  const d = (rotulo, cam, grupo, palavras = "") => s.push({ rotulo, url: "#/" + cam, grupo, palavras });
  d("Início", "", "Geral", "painel do dia home");
  if (t("conciliacao")) d("Conciliação Bancária", "conciliacao", "Conciliação", "banco extrato sicoob sipag pix processar");
  if (t("caixa")) {
    d("Caixas do dia", "caixa", "Fechamento de Caixa", "caixa operadora fechar");
    d("Novo fechamento de caixa", "caixa/novo", "Fechamento de Caixa", "iniciar digitar comprovantes");
    d("Histórico de fechamentos", "caixa/historico", "Fechamento de Caixa", "fechados antigos");
    d("Códigos do Siscomsoft", "caixa/codigos", "Fechamento de Caixa", "sangria usuário código");
  }
  if (t("funcionarios")) {
    d("Mapa do mês (ocorrências)", "funcionarios", "Funcionários", "faltas atrasos atestados");
    d("Lançar ocorrência", "funcionarios/ocorrencia/nova", "Funcionários", "falta atraso atestado nova");
    d("Hoje / dia", "funcionarios/dia", "Funcionários", "ocorrências do dia");
    d("Relatório do mês", "funcionarios/relatorio", "Funcionários", "relatório ocorrências");
    d("Cadastro de funcionários", "funcionarios/cadastro", "Funcionários", "pessoas ficha");
    d("Auditoria (funcionários)", "funcionarios/auditoria", "Funcionários", "histórico alterações");
  }
  if (t("escala")) d("Escala do mês", "escala", "Escala", "turnos folgas imprimir");
  if (t("socios")) {
    d("Mapa do mês (sócios)", "socios", "Sócios", "entradas saídas");
    d("Nova movimentação de sócio", "socios/mov/nova", "Sócios", "lançar entrada saída");
    d("Saldos e acerto", "socios/saldos", "Sócios", "saldo acerto");
    d("Vales na loja", "socios/vales", "Sócios", "vale consumo");
    d("Pendentes do extrato", "socios/extrato", "Sócios", "extrato vales a conferir vincular");
    d("Relatório dos sócios", "socios/relatorio", "Sócios", "relatório");
  }
  if (t("folha")) { d("Lançamento da folha", "folha", "Folha", "gratificação recibo"); d("Cadastro da folha", "folha/cadastro", "Folha", "salário"); }
  if (t("encartes")) d("Encartes Rápidos", "encartes", "Encartes", "cartaz oferta whatsapp imprimir");
  if (t("fechamento")) { d("Fechamento do mês", "fechamento", "Fechamento do mês", "seção margem compras fornecedor"); d("Seções e palavras-chave", "fechamento/regras", "Fechamento do mês", "regras classificação"); }
  if (t("admin")) d("Usuários e permissões", "admin/usuarios", "Administração", "login senha acesso");
  d("Minha senha", "minha-senha", "Conta", "trocar senha");
  return s;
}
function dataDigitada(q) {           // "caixa 18/10", "caixa 18/10/2026", "caixa hoje", "caixa ontem"
  const m = semAcento(q).match(/caixa\s+(hoje|ontem|(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?)/);
  if (!m || !sessao.temModulo("caixa")) return null;
  let d = new Date();
  if (m[1] === "ontem") d.setDate(d.getDate() - 1);
  else if (m[1] !== "hoje") {
    const ano = m[4] ? (m[4].length === 2 ? 2000 + Number(m[4]) : Number(m[4])) : d.getFullYear();
    d = new Date(ano, Number(m[3]) - 1, Number(m[2]));
    if (isNaN(d) || d.getDate() !== Number(m[2])) return null;
  }
  const z = (n) => String(n).padStart(2, "0"), iso = `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}`;
  return { rotulo: `Caixas do dia ${z(d.getDate())}/${z(d.getMonth() + 1)}/${d.getFullYear()}`, grupo: "Fechamento de Caixa", url: `#/caixa?data=${iso}` };
}
export function buscar(q) {
  const lista = destinos(), t = semAcento(q).trim(), porData = dataDigitada(q);
  if (!t) return lista.slice(0, 12);
  const termos = t.split(/\s+/), r = [];
  for (const d of lista) {
    const alvo = semAcento(`${d.rotulo} ${d.grupo} ${d.palavras}`), rot = semAcento(d.rotulo);
    if (termos.every((x) => alvo.includes(x))) r.push({ d, n: rot.startsWith(t) ? 2 : rot.includes(t) ? 1 : 0 });
  }
  r.sort((a, b) => b.n - a.n);
  return [...(porData ? [porData] : []), ...r.map((x) => x.d)].slice(0, 12);
}
let paleta = null;
export function abrirBusca() {
  if (!sessao.usuario) return;
  let sel = 0, achados = [];
  if (!paleta) {
    paleta = document.createElement("dialog");
    paleta.className = "busca-paleta";
    paleta.innerHTML = '<div class="bp-campo"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>' +
      '<input type="search" placeholder="Ir para… (ex.: escala, vales, caixa 18/10)" autocomplete="off" spellcheck="false"><kbd>Esc</kbd></div>' +
      '<ul class="bp-lista" role="listbox"></ul><div class="bp-rodape"><span><kbd>↑</kbd><kbd>↓</kbd> escolher</span><span><kbd>Enter</kbd> abrir</span><span><kbd>Ctrl</kbd>+<kbd>K</kbd> busca</span></div>';
    document.body.appendChild(paleta);
    paleta.addEventListener("click", (e) => { if (e.target === paleta) paleta.close(); });
  }
  const campo = paleta.querySelector("input"), lista = paleta.querySelector(".bp-lista");
  const marcar = () => $$(".bp-item", lista).forEach((li, i) => { li.classList.toggle("sel", i === sel); if (i === sel) li.scrollIntoView({ block: "nearest" }); });
  const abrir = (url) => { paleta.close(); location.hash = url.slice(1); };
  const desenhar = () => {
    lista.innerHTML = "";
    achados = buscar(campo.value);
    if (!achados.length) { lista.innerHTML = '<li class="bp-vazio">Nada encontrado. Tente outra palavra.</li>'; return; }
    let grupo = null;
    achados.forEach((d, i) => {
      if (d.grupo !== grupo) { grupo = d.grupo; lista.insertAdjacentHTML("beforeend", html`<li class="bp-grupo">${grupo}</li>`); }
      const li = document.createElement("li");
      li.className = "bp-item" + (i === sel ? " sel" : "");
      li.innerHTML = html`<a href="${d.url}">${d.rotulo}</a>`;
      li.querySelector("a").onclick = (e) => { e.preventDefault(); abrir(d.url); };
      li.addEventListener("mousemove", () => { if (sel !== i) { sel = i; marcar(); } });
      lista.appendChild(li);
    });
  };
  campo.oninput = () => { sel = 0; desenhar(); };
  campo.onkeydown = (e) => {
    if (e.key === "ArrowDown") { e.preventDefault(); sel = Math.min(sel + 1, achados.length - 1); marcar(); }
    else if (e.key === "ArrowUp") { e.preventDefault(); sel = Math.max(sel - 1, 0); marcar(); }
    else if (e.key === "Enter" && achados[sel]) { e.preventDefault(); abrir(achados[sel].url); }
  };
  campo.value = ""; desenhar();
  paleta.showModal(); campo.focus();
}
document.addEventListener("keydown", (e) => {
  if ((e.ctrlKey || e.metaKey) && !e.altKey && (e.key === "k" || e.key === "K")) { e.preventDefault(); abrirBusca(); }
});
