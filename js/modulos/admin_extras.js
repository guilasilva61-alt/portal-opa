// Administração (só ADMIN) — porta de web/admin.py e web/admin_lixeira.py, do jeito da nuvem:
//  • Dados de teste: marcar/desmarcar TESTE (fica fora de todos os números) e EXCLUIR (sempre lógico: vai para a lixeira);
//  • Itens excluídos (lixeira): quem excluiu e quando, prévia e RESTAURAR (com auditoria);
//  • Auditoria: tudo o que foi feito, por quem e quando;
//  • Configurações: taxas, prazos, feriados, usuários compartilhados do caixa, empresas, setores…;
//  • Fechamentos duplicados: o ADMIN escolhe qual manter; os outros vão para a exclusão lógica.
// Nada é apagado de verdade: no Firestore o registro fica com excluido = true (é o backup) e tudo vai para a auditoria.
import { rota, ir } from "../main.js";
import { banco, agora } from "../banco.js";
import { html, cru, avisar, avisarDepois, acao, confirmar, pedirTexto, $, $$ } from "../ui.js";
import * as sessao from "../sessao.js";
import { montarConfig, CONFIG_PADRAO } from "../config.js";
import { normaliza, hojeIso, somaDias } from "../util.js";
import { reais } from "../fechamento/leitores.js";

const rs = (c) => (c === null || c === undefined ? "—" : "R$ " + reais(c));
const br = (iso) => { const s = String(iso || ""); return s.length >= 10 ? `${s.slice(8, 10)}/${s.slice(5, 7)}/${s.slice(0, 4)}` : s; };
const quando = (em) => (em ? `${br(em)} ${String(em).slice(11, 16)}` : "");
const qs = (o) => new URLSearchParams(Object.entries(o).filter(([, v]) => v !== "" && v !== null && v !== undefined && v !== false)).toString();
const idDe = (r) => (r.id !== undefined && r.id !== null ? r.id : /^\d+$/.test(r._id) ? Number(r._id) : r._id);
export const CONFIRMACAO = "APAGAR";

export function submenuAdmin(ativo) {
  const it = (cam, rot, k) => cru(html`<a href="#/${cam}" class="${ativo === k ? "ativo" : ""}">${rot}</a>`);
  return cru(html`<nav class="submenu nao-imprimir">${it("admin/usuarios", "👤 Usuários e permissões", "usuarios")}${it("admin/config", "⚙ Configurações", "config")}
    ${it("admin/dados-teste", "🧪 Dados de teste", "teste")}${it("admin/excluidos", "🗑 Itens excluídos", "excluidos")}${it("admin/duplicados", "⧉ Fechamentos duplicados", "duplicados")}
    ${it("admin/auditoria", "📜 Auditoria", "auditoria")}${it("admin/migracao", "⇪ Trazer do portal antigo", "migracao")}${it("folha/empresas", "🏢 Empresas pagadoras", "empresas")}</nav>`);
}

// ------------------------------------------------------------- dados de teste

export const MODULOS_TESTE = { relatorios: "Relatórios enviados (caixa)", fechamentos: "Fechamentos de caixa", conciliacoes: "Conciliações (histórico)",
  ocorrencias: "Ocorrências de funcionários", movimentacoes: "Movimentações dos sócios", escalas: "Escalas" };
const EXCLUIVEIS = new Set(["fechamentos", "ocorrencias", "movimentacoes"]);

/** Itens de todos os módulos: {chave, modulo, descricao, data, criado_por, criado_em, teste, dependentes, link}. */
export async function itensTeste({ modulo = "", ini = "", fim = "", soTeste = false } = {}) {
  const out = [], quer = (m) => !modulo || modulo === m;
  if (quer("relatorios") || quer("fechamentos")) {
    const fechs = (await banco.listar("caixa_fechamentos")).filter((f) => !f.excluido);
    if (quer("relatorios")) for (const r of await banco.listar("caixa_relatorios")) {
      const n = fechs.filter((f) => f.relatorio === r._id || f.hash === r._id).length, datas = r.datas || [];
      out.push({ chave: `relatorios:${r._id}`, modulo: "relatorios", descricao: `${r.nome} — vendas de ${datas.map(br).join(", ")}`, data: datas[0] || String(r.enviado_em || "").slice(0, 10),
        criado_por: r.enviado_por || "—", criado_em: r.enviado_em || "", teste: !!r.teste, dependentes: "arquivo do relatório guardado" + (n ? ` · ${n} fechamento(s) feitos com ele` : ""),
        link: datas[0] ? `#/caixa?data=${datas[0]}` : "" });
    }
    if (quer("fechamentos")) for (const f of fechs)
      out.push({ chave: `fechamentos:${f._id}`, modulo: "fechamentos", descricao: `nº ${f._id} — ${f.operadora}${f.quem_operou ? ` (${f.quem_operou})` : ""} — ${f.status === "Fechado" ? "FECHADO" : "PROCESSANDO"}`,
        data: f.data, criado_por: f.conferente || "—", criado_em: f.criado_em || "", teste: !!f.teste, dependentes: `${(f.comprovantes || []).length} comprovante(s) digitado(s), contagem do dinheiro e eventos`,
        link: `#/caixa/f/${f._id}/resultado` });
  }
  if (quer("conciliacoes")) for (const r of await banco.listar("conciliacoes"))
    out.push({ chave: `conciliacoes:${r._id}`, modulo: "conciliacoes", descricao: `Conciliação de ${r.gerado_em_txt || r._id}`, data: String(r.gerado_em || "").slice(0, 10),
      criado_por: "—", criado_em: r.gerado_em || "", teste: !!r.teste, dependentes: "arquivos enviados + planilha", link: `#/conciliacao/r/${r._id}` });
  if (quer("ocorrencias")) {
    const nomes = new Map((await banco.listar("funcionarios")).map((f) => [Number(f._id), f.nome]));
    for (const o of (await banco.listar("ocorrencias")).filter((o) => !o.excluido))
      out.push({ chave: `ocorrencias:${o._id}`, modulo: "ocorrencias", descricao: `${o.tipo} — ${nomes.get(o.funcionario_id) || "?"} — ${String(o.motivo || "").slice(0, 60)}`, data: o.inicio,
        criado_por: o.registrado_por || "—", criado_em: o.criado_em || "", teste: !!o.teste, dependentes: o.anexo ? "anexo" : "", link: `#/funcionarios/ocorrencia/${o._id}` });
  }
  if (quer("movimentacoes")) {
    const nomes = new Map((await banco.listar("socios")).map((s) => [Number(s._id), s.nome]));
    for (const m of (await banco.listar("socios_movs")).filter((m) => !m.excluido))
      out.push({ chave: `movimentacoes:${m._id}`, modulo: "movimentacoes", descricao: `${m.direcao} ${m.tipo} ${rs(m.valor)} — ${nomes.get(m.socio_id) || "?"} — ${String(m.motivo || "").slice(0, 50)}`,
        data: m.data, criado_por: m.registrado_por || "—", criado_em: m.criado_em || "", teste: !!m.teste, dependentes: m.comprovante ? "comprovante" : "", link: `#/socios/mov/${m._id}` });
  }
  if (quer("escalas")) {
    const cfgs = new Map((await banco.listar("escala_config")).filter((c) => c._id.startsWith("teste_")).map((c) => [c._id.slice(6), c]));
    for (const e of await banco.listar("escala")) {
      const mes = e._id, n = Object.keys(e.dias || e.celulas || {}).length;
      out.push({ chave: `escalas:${mes}`, modulo: "escalas", descricao: `Escala de ${mes.slice(5, 7)}/${mes.slice(0, 4)}${n ? ` — ${n} lançamento(s)` : ""}`, data: `${mes}-01`,
        criado_por: e.atualizado_por || "—", criado_em: e.atualizado_em || "", teste: !!(cfgs.get(mes) || {}).teste, dependentes: "",
        link: `#/escala?ano=${+mes.slice(0, 4)}&mes=${+mes.slice(5, 7)}` });
    }
  }
  return out.filter((x) => (!ini || x.data >= ini) && (!fim || String(x.data).slice(0, 10) <= fim) && (!soTeste || x.teste))
    .sort((a, b) => (a.data !== b.data ? (a.data < b.data ? 1 : -1) : String(a.criado_em) < String(b.criado_em) ? 1 : -1));
}
const separar = (chave) => {
  const i = String(chave).indexOf(":");
  const mod = chave.slice(0, i), id = chave.slice(i + 1);
  if (!MODULOS_TESTE[mod] || !id) throw new Error(`Item inválido: ${chave}`);
  return [mod, id];
};

/** Marca/desmarca como TESTE. O relatório do caixa leva junto as versões dele (o que os outros módulos leem). */
export async function marcarTeste(chaves, teste) {
  let n = 0;
  const t = agora(), por = sessao.usuario ? sessao.usuario.email : "";
  for (const chave of chaves) {
    const [mod, id] = separar(chave);
    if (mod === "relatorios") await banco.atualizar("caixa_relatorios", id, { teste, teste_em: t, teste_por: por });   // os módulos leem o .teste do relatório
    else if (mod === "escalas") await banco.gravar("escala_config", `teste_${id}`, { teste, em: t, por });
    else await banco.atualizar({ fechamentos: "caixa_fechamentos", conciliacoes: "conciliacoes", ocorrencias: "ocorrencias", movimentacoes: "socios_movs" }[mod], id, { teste });
    await sessao.auditar("dados_teste", chave, teste ? "marcar_teste" : "desmarcar_teste", { item: chave });
    n++;
  }
  return n;
}
/** Exclusão lógica (vai para a lixeira e dá para restaurar). Só o que tem exclusão no módulo; o resto fica como TESTE. */
export async function excluirItens(chaves, motivo) {
  let n = 0;
  for (const chave of chaves) {
    const [mod, id] = separar(chave);
    if (!EXCLUIVEIS.has(mod)) continue;
    if (mod === "fechamentos") await (await import("./caixa/dados.js")).apagar(Number(id), motivo);
    else if (mod === "ocorrencias") await (await import("./funcionarios/dados.js")).excluirOcorrencia(Number(id));
    else await (await import("./socios/dados.js")).excluirMov(Number(id));
    await sessao.auditar("dados_teste", chave, "excluir", { item: chave, motivo });
    n++;
  }
  return n;
}

rota("admin/dados-teste", "Dados de teste", "admin", async (tela, _p, q) => {
  const modulo = MODULOS_TESTE[q.modulo] ? q.modulo : "", ini = q.de || "", fim = q.ate || "", soTeste = q.so_teste === "1";
  const [lista, todos] = await Promise.all([itensTeste({ modulo, ini, fim, soTeste }), itensTeste()]);
  const nTestes = todos.filter((x) => x.teste).length;
  const aud = (await banco.listar("auditoria", [["entidade", "==", "dados_teste"]])).sort((a, b) => (a.em < b.em ? 1 : -1)).slice(0, 30);
  tela.innerHTML = html`${submenuAdmin("teste")}<h1>🧪 Dados de teste</h1>
    <p class="nota" style="text-align:left">Marque como <b>TESTE</b> o que foi lançado só para treinar: fica fora de todos os números (painéis, relatórios, saldos).
      <b>Excluir</b> é sempre lógico: o item vai para <a href="#/admin/excluidos">Itens excluídos</a> e dá para restaurar. Nada é marcado sozinho
      (vendas do usuário “treinamento01” são vendas reais).</p>
    <form id="filtro" class="em-linha"><label>Módulo <select name="modulo"><option value="">todos</option>${Object.entries(MODULOS_TESTE).map(([k, v]) => cru(html`<option value="${k}" ${k === modulo ? "selected" : ""}>${v}</option>`))}</select></label>
      <label>De <input type="date" name="de" value="${ini}"></label> <label>Até <input type="date" name="ate" value="${fim}"></label>
      <label><input type="checkbox" name="so_teste" value="1" ${soTeste ? "checked" : ""}> só os de TESTE</label> <button class="botao-pequeno" type="submit">Filtrar</button></form>
    <p><b>${lista.length}</b> item(ns) · <b>${nTestes}</b> marcado(s) como TESTE no total.</p>
    <p class="botoes-linha"><button type="button" class="botao-pequeno" id="marcar">Marcar como TESTE</button> <button type="button" class="botao-pequeno" id="desmarcar">Desmarcar</button>
      <button type="button" class="botao-pequeno perigo" id="excluir">Excluir selecionados</button> ${nTestes ? cru(html`<button type="button" class="botao-pequeno perigo" id="excluir-testes">Excluir todos os de TESTE (${nTestes})</button>`) : ""}</p>
    <div class="rolagem"><table class="tabela"><thead><tr><th><input type="checkbox" id="todos" title="marcar todos"></th><th>Data</th><th>Módulo</th><th>Item</th><th>Lançado por</th><th>Junto vai</th><th></th></tr></thead><tbody>
      ${lista.length ? lista.map((x) => cru(html`<tr class="${x.teste ? "inativo" : ""}"><td><input type="checkbox" class="item" value="${x.chave}"></td><td>${br(x.data)}</td><td>${MODULOS_TESTE[x.modulo]}</td>
        <td>${x.teste ? cru('<span class="selo-teste">TESTE</span> ') : ""}${x.descricao}${EXCLUIVEIS.has(x.modulo) ? "" : cru('<br><small class="nota">só marcar TESTE (não tem exclusão)</small>')}</td>
        <td>${x.criado_por}<br><small>${quando(x.criado_em)}</small></td><td><small>${x.dependentes}</small></td><td>${x.link ? cru(html`<a class="botao-pequeno" href="${x.link}">abrir</a>`) : ""}</td></tr>`))
        : cru('<tr><td colspan="7" class="nota">Nada encontrado.</td></tr>')}</tbody></table></div>
    <h2>Últimas ações</h2>${aud.length ? cru(html`<table class="tabela"><thead><tr><th>Quando</th><th>Quem</th><th>Ação</th><th>Item</th></tr></thead><tbody>
      ${aud.map((a) => cru(html`<tr><td>${quando(a.em)}</td><td>${a.por}</td><td>${a.acao.replace("_", " ")}</td><td><small>${a.id}</small></td></tr>`))}</tbody></table>`) : cru('<p class="nota" style="text-align:left">Nenhuma ação ainda.</p>')}`;
  const fm = $("#filtro", tela);
  fm.onsubmit = (ev) => { ev.preventDefault(); ir(`admin/dados-teste?${qs(Object.fromEntries(new FormData(fm)))}`); };
  $("#todos", tela).onchange = (ev) => $$(".item", tela).forEach((c) => { c.checked = ev.currentTarget.checked; });
  const escolhidos = () => $$(".item:checked", tela).map((c) => c.value);
  const voltar = () => ir(`admin/dados-teste?${qs({ modulo, de: ini, ate: fim, so_teste: soTeste ? "1" : "" })}`);
  for (const [id, teste] of [["#marcar", true], ["#desmarcar", false]]) $(id, tela).onclick = (ev) => acao(ev.currentTarget, async () => {
    const ch = escolhidos();
    if (!ch.length) { avisar("Selecione pelo menos um item.", "erro"); return; }
    const n = await marcarTeste(ch, teste);
    avisarDepois(`${n} item(ns) ${teste ? "marcado(s) como TESTE" : "desmarcado(s)"}.`, "ok");
    voltar();
  });
  const excluir = async (ch, motivo) => {
    const ok = ch.filter((c) => EXCLUIVEIS.has(c.split(":")[0]));
    if (!ok.length) { avisar("Nenhum dos itens tem exclusão: relatórios, conciliações e escalas só podem ser marcados como TESTE.", "erro"); return; }
    const txt = await pedirTexto(`Excluir ${ok.length} item(ns)? Eles vão para Itens excluídos (dá para restaurar). Para confirmar, digite ${CONFIRMACAO}.`, { rotulo: "Excluir", exemplo: CONFIRMACAO, max: 20 });
    if (txt === null) return;
    if (String(txt).trim() !== CONFIRMACAO) { avisar(`Nada foi excluído: para confirmar, digite ${CONFIRMACAO} (em maiúsculas).`, "erro"); return; }
    const n = await excluirItens(ok, motivo);
    avisarDepois(`${n} item(ns) excluído(s) — estão em Itens excluídos.`, "ok");
    voltar();
  };
  $("#excluir", tela).onclick = (ev) => acao(ev.currentTarget, async () => {
    const ch = escolhidos();
    if (!ch.length) { avisar("Selecione pelo menos um item.", "erro"); return; }
    await excluir(ch, "Excluir itens selecionados (Dados de teste)");
  });
  const et = $("#excluir-testes", tela);
  if (et) et.onclick = () => acao(et, async () => excluir(todos.filter((x) => x.teste).map((x) => x.chave), "Excluir todos os dados de TESTE"));
});

// ------------------------------------------------------------- itens excluídos (lixeira)

const nomeF = (ctx, id) => ctx.funcs.get(Number(id)) || "?";
export const FONTES = [
  { chave: "movimentacao", modulo: "Sócios", rotulo: "Movimentação dos sócios", col: "socios_movs", entidade: "movimentacao",
    desc: (r, c) => `${c.socios.get(Number(r.socio_id)) || "?"} · ${br(r.data)} · ${r.direcao === "ENTRADA" ? "entrada" : "saída"} · ${r.tipo} · ${rs(r.valor)}${r.forma ? ` · ${r.forma}` : ""}${r.motivo ? ` · “${r.motivo}”` : ""}${r.comprovante ? " · com comprovante" : ""}`,
    link: (r) => `#/socios/mov/${idDe(r)}`, valor: (r) => r.valor },
  { chave: "descarte_extrato", modulo: "Sócios", rotulo: "Descarte do extrato", col: "socios_descartes", entidade: "descarte_extrato",
    desc: (r) => `Lançamento do extrato descartado: ${r.extrato_desc} · justificativa: “${r.justificativa}”`, link: () => "#/socios/extrato" },
  { chave: "ocorrencia", modulo: "Funcionários", rotulo: "Ocorrência", col: "ocorrencias", entidade: "ocorrencia",
    desc: (r, c) => `${nomeF(c, r.funcionario_id)} · ${String(r.tipo).replaceAll("_", " ")} · ${br(r.inicio)}${r.fim !== r.inicio ? ` a ${br(r.fim)}` : ""}${r.minutos ? ` · ${r.minutos} min` : ""}${r.motivo ? ` · “${r.motivo}”` : ""}`,
    link: (r) => `#/funcionarios/ficha/${r.funcionario_id}` },
  { chave: "funcionario", modulo: "Funcionários", rotulo: "Funcionário", col: "funcionarios", entidade: "funcionario",
    desc: (r) => `${r.nome}${r.apelido ? ` (${r.apelido})` : ""}${r.funcao ? ` · ${r.funcao}` : ""}${r.setor ? ` · ${r.setor}` : ""}`, link: (r) => `#/funcionarios/ficha/${idDe(r)}` },
  { chave: "lancamento_folha", modulo: "Folha", rotulo: "Lançamento da folha", col: "folha_lancamentos", entidade: "lancamento_folha",
    desc: (r, c) => `${nomeF(c, r.funcionario_id)} · competência ${String(r.competencia).slice(5)}/${String(r.competencia).slice(0, 4)} · total ${rs(r.total)} · folha ${rs(r.folha)}${r.status ? ` · ${r.status}` : ""}${r.motivo_exclusao ? ` · motivo da exclusão: “${r.motivo_exclusao}”` : ""}`,
    link: (r) => `#/folha/f/${r.funcionario_id}?comp=${r.competencia}`, valor: (r) => (r.total !== null && r.total !== undefined ? r.total : r.folha) },
  { chave: "fechamento_caixa", modulo: "Caixa", rotulo: "Fechamento de caixa", col: "caixa_fechamentos", entidade: "fechamento_caixa",
    desc: (r) => `Fechamento nº ${idDe(r)} · ${br(r.data)} · ${r.operadora}${r.quem_operou ? ` (${r.quem_operou})` : ""} · ${r.status}${r.motivo_exclusao ? ` · motivo: “${r.motivo_exclusao}”` : ""}`,
    link: (r) => `#/caixa/f/${idDe(r)}/resultado` },
  { chave: "perda", modulo: "Painel gerencial", rotulo: "Perda / quebra", col: "ger_perdas", entidade: "perda",
    desc: (r) => `${br(r.data)} · ${r.codigo} — ${r.descricao} · ${r.secao} · ${rs(r.valor)} · ${r.motivo}`, link: (r) => `#/gerencial/perdas?mes=${String(r.data).slice(0, 7)}`, valor: (r) => r.valor },
  { chave: "despesa", modulo: "Painel gerencial", rotulo: "Despesa", col: "ger_despesas", entidade: "despesa",
    desc: (r) => `${String(r.competencia).slice(5)}/${String(r.competencia).slice(0, 4)} · ${r.descricao} · ${r.tipo} · ${rs(r.valor)}`, link: (r) => `#/gerencial/despesas?mes=${r.competencia}`, valor: (r) => r.valor },
  { chave: "lista_encartes", modulo: "Encartes", rotulo: "Lista de encartes", col: "encartes_listas", entidade: "lista_encartes",
    desc: (r) => `Lista de encartes “${r.nome}” (${(r.itens || []).length} produto(s))`, link: (r) => `#/encartes/lista/${idDe(r)}` },
];
const POR_CHAVE = Object.fromEntries(FONTES.map((f) => [f.chave, f]));
async function contexto() {
  const [fs, ss] = await Promise.all([banco.listar("funcionarios"), banco.listar("socios")]);
  return { funcs: new Map(fs.map((f) => [Number(f._id), f.apelido || f.nome])), socios: new Map(ss.map((s) => [Number(s._id), s.nome])) };
}
async function auditoriasDe(f) {
  const m = new Map();
  for (const a of (await banco.listar("auditoria", [["entidade", "==", f.entidade]])).filter((a) => a.acao === "excluir" || a.acao === "juntar").sort((a, b) => (a.em < b.em ? -1 : 1)))
    m.set(String(a.id), a);
  return m;
}
function quemQuando(f, r, aud) {
  if (f.chave === "fechamento_caixa") {
    const juntado = String(r.motivo_exclusao || "").startsWith("juntado ao nº");
    return [r.excluido_por || "?", r.excluido_em || r.atualizado_em || "", juntado ? "juntar" : "excluir"];
  }
  const a = aud.get(String(idDe(r)));
  return a ? [a.por, a.em, a.acao] : ["?", r.atualizado_em || "", "excluir"];
}
/** Por que este item NÃO pode simplesmente voltar (ou null). */
export async function impedimento(f, r, acaoExc) {
  if (acaoExc === "juntar") return f.chave === "fechamento_caixa" ? "foi juntado a outro fechamento (os comprovantes já estão lá)" : "foi juntado a outro cadastro (duplicado)";
  if ((f.chave === "movimentacao" || f.chave === "descarte_extrato") && r.extrato_chave) {
    const trava = await banco.obter("socios_vinculos", r.extrato_chave);
    if (trava && trava.ativo) return "o lançamento do extrato dela já foi vinculado ou descartado de novo";
  }
  if (f.chave === "lancamento_folha") {
    const outros = await banco.listar("folha_lancamentos", [["funcionario_id", "==", r.funcionario_id], ["competencia", "==", r.competencia], ["excluido", "==", false]]);
    if (outros.length) return "já existe outro lançamento ativo deste funcionário neste mês";
  }
  if (f.chave === "ocorrencia") {
    const fu = await banco.obter("funcionarios", String(r.funcionario_id));
    if (!fu || fu.excluido) return "o funcionário desta ocorrência está excluído (restaure o funcionário primeiro)";
  }
  return null;
}
export async function excluidos({ modulo = "", desde = "", q = "" } = {}) {
  const ctx = await contexto(), qn = normaliza(q), out = [];
  for (const f of FONTES) {
    if (modulo && f.modulo !== modulo) continue;
    const [linhas, aud] = await Promise.all([banco.listar(f.col, [["excluido", "==", true]]), auditoriasDe(f)]);
    for (const r of linhas) {
      const [por, em, acaoExc] = quemQuando(f, r, aud);
      if (desde && String(em || "").slice(0, 10) < desde) continue;
      const descricao = f.desc(r, ctx);
      if (qn && !normaliza(descricao + " " + por).includes(qn)) continue;
      out.push({ fonte: f, id: r._id, por, em, acao: acaoExc, descricao, valor: f.valor ? f.valor(r) : null });
    }
  }
  return out.sort((a, b) => (String(a.em) < String(b.em) ? 1 : -1));
}
/** Volta o registro (excluido = false) e registra na auditoria. Sócios: reativa a trava do extrato. */
export async function restaurar(chave, id) {
  const f = POR_CHAVE[chave];
  if (!f) throw new Error("Tipo de item desconhecido.");
  const r = await banco.obter(f.col, String(id));
  if (!r) throw new Error("Item não encontrado.");
  if (!r.excluido) return false;
  const [porExc, emExc, acaoExc] = quemQuando(f, { ...r, _id: String(id) }, await auditoriasDe(f));
  const imp = await impedimento(f, r, acaoExc);
  if (imp) throw new Error(`Não dá para restaurar: ${imp}.`);
  const t = agora(), por = sessao.usuario ? sessao.usuario.email : "";
  const extra = f.chave === "fechamento_caixa" ? { restaurado_em: t, restaurado_por: por } : {};
  if ((f.chave === "movimentacao" || f.chave === "descarte_extrato") && r.extrato_chave) {
    await banco.transacao(async (tx) => {
      const trava = await tx.obter("socios_vinculos", r.extrato_chave);
      if (trava && trava.ativo) throw new Error("Não dá para restaurar: o lançamento do extrato já foi vinculado ou descartado de novo.");
      tx.atualizar(f.col, String(id), { excluido: false, atualizado_em: t });
      tx.gravar("socios_vinculos", r.extrato_chave, { ...(trava || {}), ativo: true, tipo: f.chave === "movimentacao" ? "mov" : "descarte", ref_id: Number(id),
        teve_mov: !!(trava && trava.teve_mov) || f.chave === "movimentacao", em: t });
    });
  } else await banco.atualizar(f.col, String(id), { excluido: false, atualizado_em: t, ...extra });
  const desc = f.desc(r, await contexto());
  await sessao.auditar(f.entidade, Number.isNaN(Number(id)) ? id : Number(id), "restaurar", { descricao: desc, excluido_por: porExc, excluido_em: emExc });
  await sessao.auditar("admin_restaurar", `${chave}:${id}`, "restaurar", { item: `${chave}:${id}`, descricao: desc, excluido_por: porExc, excluido_em: emExc });
  return true;
}

rota("admin/excluidos", "Itens excluídos", "admin", async (tela, _p, q) => {
  const modulo = q.modulo || "", desde = /^\d{4}-\d{2}-\d{2}$/.test(q.desde || "") ? q.desde : somaDias(hojeIso(), -90), busca = q.q || "";
  const lista = await excluidos({ modulo, desde, q: busca }), modulos = [...new Set(FONTES.map((f) => f.modulo))].sort();
  tela.innerHTML = html`${submenuAdmin("excluidos")}<h1>🗑 Itens excluídos</h1>
    <p class="nota" style="text-align:left">Tudo o que foi excluído nos módulos continua guardado. Aqui aparece quem excluiu e quando; abra o item para ver os dados e <b>restaurar</b>.</p>
    <form id="filtro" class="em-linha"><label>Módulo <select name="modulo"><option value="">todos</option>${modulos.map((m) => cru(html`<option ${m === modulo ? "selected" : ""}>${m}</option>`))}</select></label>
      <label>Excluídos desde <input type="date" name="desde" value="${desde}"></label> <label>Procurar <input name="q" value="${busca}" class="campo-curto"></label>
      <button class="botao-pequeno" type="submit">Filtrar</button></form>
    <p><b>${lista.length}</b> item(ns).</p>
    <div class="rolagem"><table class="tabela"><thead><tr><th>Excluído em</th><th>Por</th><th>Módulo</th><th>Item</th><th>Valor</th><th></th></tr></thead><tbody>
      ${lista.length ? lista.map((x) => cru(html`<tr><td>${quando(x.em)}</td><td>${x.por}</td><td>${x.fonte.modulo}<br><small>${x.fonte.rotulo}</small></td>
        <td>${x.descricao}${x.acao === "juntar" ? cru('<br><span class="selo revisar">juntado</span>') : ""}</td><td class="num">${x.valor !== null && x.valor !== undefined ? rs(x.valor) : ""}</td>
        <td><a class="botao-pequeno" href="#/admin/excluidos/${x.fonte.chave}/${encodeURIComponent(x.id)}">Ver / restaurar</a></td></tr>`))
        : cru('<tr><td colspan="6" class="nota">Nenhum item excluído no período.</td></tr>')}</tbody></table></div>`;
  const fm = $("#filtro", tela);
  fm.onsubmit = (ev) => { ev.preventDefault(); ir(`admin/excluidos?${qs(Object.fromEntries(new FormData(fm)))}`); };
});

const CAMPOS_FUNC_PREVIA = ["nome", "apelido", "funcao", "setor", "empresa", "admissao", "desligamento", "criado_em", "atualizado_em"];
rota("admin/excluidos/:chave/:id", "Item excluído", "admin", async (tela, prm) => {
  const f = POR_CHAVE[prm.chave], id = decodeURIComponent(prm.id);
  if (!f) { ir("admin/excluidos"); return; }
  const r = await banco.obter(f.col, id);
  if (!r) { avisarDepois("Item não encontrado.", "erro"); ir("admin/excluidos"); return; }
  if (!r.excluido) { avisarDepois("Este item não está excluído (já foi restaurado?).", "aviso"); ir(f.link({ ...r, _id: id }).slice(2)); return; }
  const r2 = { ...r, _id: id }, ctx = await contexto();
  const [por, em, acaoExc] = quemQuando(f, r2, await auditoriasDe(f));
  const imp = await impedimento(f, r, acaoExc);
  const hist = (await banco.listar("auditoria", [["entidade", "==", f.entidade]])).filter((a) => String(a.id) === String(idDe(r2))).sort((a, b) => (a.em < b.em ? 1 : -1));
  let campos = Object.entries(r).filter(([k, v]) => k !== "excluido" && v !== null && v !== "" && typeof v !== "object");
  if (f.chave === "funcionario") campos = campos.filter(([k]) => CAMPOS_FUNC_PREVIA.includes(k));       // LGPD: só o essencial
  tela.innerHTML = html`${submenuAdmin("excluidos")}<h1>${f.rotulo} excluído(a)</h1>
    <p><b>${f.desc(r2, ctx)}</b></p><p>Excluído por <b>${por}</b> em <b>${quando(em)}</b>${acaoExc === "juntar" ? " (juntado)" : ""}.</p>
    <h2>Dados guardados</h2><table class="tabela fech-estreita"><tbody>${campos.map(([k, v]) => cru(html`<tr><th style="text-align:left">${k.replaceAll("_", " ")}</th><td>${String(v)}</td></tr>`))}</tbody></table>
    ${hist.length ? cru(html`<h2>Histórico</h2><table class="tabela"><thead><tr><th>Quando</th><th>Quem</th><th>Ação</th></tr></thead><tbody>
      ${hist.map((a) => cru(html`<tr><td>${quando(a.em)}</td><td>${a.por}</td><td>${a.acao}</td></tr>`))}</tbody></table>`) : ""}
    ${imp ? cru(html`<div class="flash flash-erro">Não dá para restaurar: ${imp}.</div>`) : cru(html`<form id="restaurar" class="cartao" style="max-width:560px">
      <label class="em-linha"><input type="checkbox" name="confirmo" value="1"> Confirmo: este item volta a valer no módulo (fica registrado na auditoria).</label>
      <button class="botao-pequeno destaque" type="submit">Restaurar</button></form>`)}
    <p><a class="botao-pequeno" href="#/admin/excluidos">← voltar</a></p>`;
  const fm = $("#restaurar", tela);
  if (fm) fm.onsubmit = (ev) => { ev.preventDefault(); acao(fm.querySelector("button"), async () => {
    if (!fm.confirmo.checked) { avisar("Marque a caixa de confirmação para restaurar.", "erro"); return; }
    await restaurar(f.chave, id);
    avisarDepois(`Restaurado: ${f.desc(r2, ctx)}.`, "ok");
    ir(f.link(r2).slice(2));
  }); };
});

// ------------------------------------------------------------- auditoria

rota("admin/auditoria", "Auditoria", "admin", async (tela, _p, q) => {
  const desde = /^\d{4}-\d{2}-\d{2}$/.test(q.desde || "") ? q.desde : somaDias(hojeIso(), -30), ent = q.entidade || "", busca = normaliza(q.q || "");
  const todos = (await banco.listar("auditoria", [["em", ">=", desde]])).sort((a, b) => (a.em < b.em ? 1 : -1));
  const entidades = [...new Set(todos.map((a) => a.entidade))].sort();
  const lista = todos.filter((a) => (!ent || a.entidade === ent) && (!busca || normaliza(`${a.por} ${a.acao} ${a.id} ${JSON.stringify(a.detalhe || {})}`).includes(busca)));
  const mostra = lista.slice(0, 500);
  tela.innerHTML = html`${submenuAdmin("auditoria")}<h1>📜 Auditoria</h1>
    <p class="nota" style="text-align:left">Tudo o que foi lançado, alterado, excluído ou restaurado — quem fez e quando. Ninguém consegue apagar a auditoria.</p>
    <form id="filtro" class="em-linha"><label>Desde <input type="date" name="desde" value="${desde}"></label>
      <label>Assunto <select name="entidade"><option value="">todos</option>${entidades.map((e) => cru(html`<option ${e === ent ? "selected" : ""}>${e}</option>`))}</select></label>
      <label>Procurar <input name="q" value="${q.q || ""}" class="campo-curto"></label> <button class="botao-pequeno" type="submit">Filtrar</button></form>
    <p><b>${lista.length}</b> registro(s)${lista.length > mostra.length ? ` — mostrando os ${mostra.length} mais recentes` : ""}.</p>
    <div class="rolagem"><table class="tabela"><thead><tr><th>Quando</th><th>Quem</th><th>Assunto</th><th>Item</th><th>Ação</th><th>Detalhe</th></tr></thead><tbody>
      ${mostra.map((a) => cru(html`<tr><td class="nowrap">${quando(a.em)}</td><td>${a.por}</td><td>${a.entidade}</td><td><small>${a.id ?? ""}</small></td><td>${a.acao}</td>
        <td><small>${JSON.stringify(a.detalhe || {}).slice(0, 300)}</small></td></tr>`))}</tbody></table></div>`;
  const fm = $("#filtro", tela);
  fm.onsubmit = (ev) => { ev.preventDefault(); ir(`admin/auditoria?${qs(Object.fromEntries(new FormData(fm)))}`); };
});

// ------------------------------------------------------------- configurações (documento config/geral)

const linhasTxt = (l) => (l || []).join("\n");
const deLinhas = (t) => String(t || "").split(/\r?\n/).map((x) => x.trim()).filter(Boolean);
const numOk = (t) => { const v = Number(String(t).trim().replace(",", ".")); return String(t).trim() !== "" && Number.isFinite(v) && v >= 0 ? v : null; };
/** Lê o formulário de configurações → [alterações (como ficam no config/geral), erros]. */
export function lerConfigForm(o, atual) {
  const erros = [], novo = {};
  const taxas = {}, prazos = {};
  for (const g of Object.keys(CONFIG_PADRAO.taxas)) {
    const t = numOk(o[`taxa_${g}`]), p = numOk(o[`prazo_${g}`]);
    if (t === null || t > 20) erros.push(`Taxa de ${g} inválida (use um número de 0 a 20).`); else taxas[g] = t;
    if (p === null || !Number.isInteger(p) || p > 60) erros.push(`Prazo de ${g} inválido (dias inteiros de 0 a 60).`); else prazos[g] = p;
  }
  novo.taxas = taxas; novo.prazos = prazos;
  novo.taxas_a_confirmar = Object.keys(CONFIG_PADRAO.taxas).filter((g) => o[`confirmar_${g}`]);
  const feriados = {};
  for (const l of deLinhas(o.feriados)) {
    const m = /^(\d{2}\/\d{2}\/\d{4})\s+(.+)$/.exec(l);
    if (!m) { erros.push(`Feriado inválido: “${l}” (use dd/mm/aaaa Nome).`); continue; }
    feriados[m[1]] = m[2].trim();
  }
  novo.feriados = feriados;
  const usuarios = deLinhas(o.compartilhados).map((u) => u.toLowerCase());
  const ruins = usuarios.filter((u) => !/^[a-z0-9._-]{2,40}$/.test(u));
  if (ruins.length) erros.push(`Usuário do Siscomsoft inválido: ${ruins.join(", ")} (letras minúsculas, números, ponto, traço).`);
  novo.caixa = { ...(atual.caixa || {}), usuarios_compartilhados: [...new Set(usuarios)], tipos_vale: deLinhas(o.tipos_vale) };
  novo.fechamento = { ...(atual.fechamento || {}), intragrupo: deLinhas(o.intragrupo) };
  novo.funcionarios = { ...(atual.funcionarios || {}), empresas: deLinhas(o.empresas), setores: deLinhas(o.setores) };
  novo.socios = { ...(atual.socios || {}), empresas: deLinhas(o.empresas) };
  const vias = Number(o.recibo_vias);
  if (![1, 2].includes(vias)) erros.push("Vias do recibo: 1 ou 2.");
  novo.folha = { ...(atual.folha || {}), motivos: deLinhas(o.motivos), recibo_vias: vias };
  if (!novo.funcionarios.empresas.length) erros.push("Informe pelo menos uma empresa.");
  return [novo, erros];
}

rota("admin/config", "Configurações", "admin", async (tela) => {
  const salva = (await banco.obter("config", "geral")) || {}, c = montarConfig(salva), grupos = Object.keys(CONFIG_PADRAO.taxas);
  tela.innerHTML = html`${submenuAdmin("config")}<h1>⚙ Configurações</h1>
    <p class="nota" style="text-align:left">Valem para todos os usuários. O que não for mudado aqui usa o padrão do portal. Toda alteração fica na auditoria.</p>
    <form id="cfg" class="cartao" style="max-width:880px">
      <h2>Cartões e PIX (Conciliação e Painel gerencial)</h2><table class="tabela fech-estreita"><thead><tr><th></th><th>Taxa (%)</th><th>Prazo (dias)</th><th>Taxa a confirmar</th></tr></thead><tbody>
        ${grupos.map((g) => cru(html`<tr><th>${g}</th><td><input name="taxa_${g}" class="campo-curto num" value="${String(c.taxas[g]).replace(".", ",")}" inputmode="decimal"></td>
          <td><input name="prazo_${g}" class="campo-curto num" value="${c.prazos[g]}" inputmode="numeric"></td><td><input type="checkbox" name="confirmar_${g}" value="1" ${c.taxasAConfirmar.has(g) ? "checked" : ""}></td></tr>`))}</tbody></table>
      <label>Feriados (um por linha: dd/mm/aaaa Nome) <textarea name="feriados" rows="8" class="campo-texto">${Object.entries(c.feriados).map(([d, n]) => `${d} ${n}`).join("\n")}</textarea></label>
      <h2>Fechamento de Caixa</h2>
      <label>Usuários do Siscomsoft COMPARTILHADOS (um por linha — pedem “quem operou”; os que começam com “treinamento” já são automáticos)
        <textarea name="compartilhados" rows="3" class="campo-texto">${linhasTxt(c.caixa.usuarios_compartilhados)}</textarea></label>
      <label>Formas de pagamento que são VALE de funcionário/sócio (uma por linha, como no relatório) <textarea name="tipos_vale" rows="2" class="campo-texto">${linhasTxt(c.caixa.tipos_vale)}</textarea></label>
      <h2>Fechamento do mês</h2>
      <label>Fornecedores do próprio grupo (compras intragrupo; um por linha) <textarea name="intragrupo" rows="2" class="campo-texto">${linhasTxt(c.fechamento.intragrupo)}</textarea></label>
      <h2>Funcionários, Sócios e Folha</h2>
      <label>Empresas (uma por linha) <textarea name="empresas" rows="3" class="campo-texto">${linhasTxt(c.funcionarios.empresas)}</textarea></label>
      <label>Setores (um por linha) <textarea name="setores" rows="5" class="campo-texto">${linhasTxt(c.funcionarios.setores)}</textarea></label>
      <label>Motivos de gratificação (um por linha) <textarea name="motivos" rows="4" class="campo-texto">${linhasTxt(c.folha.motivos)}</textarea></label>
      <label>Vias do recibo de gratificação <select name="recibo_vias">${[1, 2].map((v) => cru(html`<option ${c.folha.recibo_vias === v ? "selected" : ""}>${v}</option>`))}</select></label>
      <p><button class="botao-pequeno destaque" type="submit">Gravar configurações</button></p></form>
    <p class="nota" style="text-align:left">Empresas pagadoras (razão social e CNPJ dos recibos): <a href="#/folha/empresas">Folha › Empresas</a>.</p>`;
  const fm = $("#cfg", tela);
  fm.onsubmit = (ev) => { ev.preventDefault(); acao(fm.querySelector("button"), async () => {
    const atual = (await banco.obter("config", "geral")) || {};
    const [mud, erros] = lerConfigForm(Object.fromEntries(new FormData(fm)), atual);
    if (erros.length) { avisar(erros.join(" "), "erro"); return; }
    const novo = { ...atual, ...mud }, mudou = Object.keys(mud).filter((k) => JSON.stringify(atual[k]) !== JSON.stringify(mud[k]));
    if (!mudou.length) { avisar("Nada mudou.", "aviso"); return; }
    await banco.gravar("config", "geral", novo);
    await sessao.auditar("config", "geral", "alterar", { antes: Object.fromEntries(mudou.map((k) => [k, atual[k] ?? null])), depois: Object.fromEntries(mudou.map((k) => [k, mud[k]])) });
    avisarDepois(`Configurações gravadas (${mudou.join(", ")}). Elas valem a partir da próxima tela aberta.`, "ok");
    ir("admin/config");
  }); };
});

// ------------------------------------------------------------- fechamentos duplicados

/** Fechamentos ativos repetidos (mesma data + operadora); usuário compartilhado: só os que têm vendas em comum. */
export async function gruposDuplicados() {
  const cx = await import("./caixa/dados.js");
  await cx.carregarConfig();
  const por = new Map();
  for (const f of (await banco.listar("caixa_fechamentos")).filter((f) => !f.excluido).map((f) => ({ ...f, id: Number(f._id) })).sort((a, b) => (a.data < b.data ? -1 : a.data > b.data ? 1 : a.id - b.id))) {
    const k = `${f.data}|${f.operadora}`;
    if (!por.has(k)) por.set(k, []);
    por.get(k).push(f);
  }
  const grupos = [];
  for (const [k, lista] of por) {
    let fs = lista;
    if (fs.length < 2) continue;
    const comp = cx.eCompartilhado(fs[0].operadora);
    if (comp) {
      const v = await cx.versaoAtual(fs[0].data);
      const pags = v ? (await cx.vendasDe(fs[0].data, v.hash)).pagamentos : [];
      const vendas = new Map(fs.map((f) => [f.id, new Set(cx.pagsDoFechamento(f, pags).map((p) => `${p.data_venda}|${p.nf}`))]));
      fs = fs.filter((f) => fs.some((o) => o.id !== f.id && [...vendas.get(f.id)].some((x) => vendas.get(o.id).has(x))));
      if (fs.length < 2) continue;
    }
    for (const f of fs) { f.nome = cx.nomeOperadora(f); f.recorte = comp ? cx.recorteDe(f).descricao() : ""; f.status_txt = f.status === "Fechado" ? "FECHADO" : "PROCESSANDO"; f.n_comp = (f.comprovantes || []).length; }
    const sugerido = [...fs].sort((a, b) => b.n_comp - a.n_comp || (b.status === "Fechado") - (a.status === "Fechado") || b.id - a.id)[0];
    grupos.push({ chave: k, data: fs[0].data, operadora: fs[0].operadora, fechamentos: fs, sugerido: sugerido.id });
  }
  return grupos;
}

rota("admin/duplicados", "Fechamentos duplicados", "admin", async (tela) => {
  const grupos = await gruposDuplicados();
  tela.innerHTML = html`${submenuAdmin("duplicados")}<h1>⧉ Fechamentos de caixa duplicados</h1>
    <p class="nota" style="text-align:left">Mesma data e mesma operadora com mais de um fechamento. Escolha qual <b>manter</b>; os outros vão para a exclusão lógica (com motivo, na auditoria e em Itens excluídos). Nada é excluído sozinho.</p>
    ${grupos.length ? grupos.map((g, i) => cru(html`<form class="cartao" data-grupo="${g.chave}" style="max-width:880px"><h2>${br(g.data)} · ${g.operadora}</h2>
      <table class="tabela"><thead><tr><th>Manter</th><th>Nº</th><th>Operadora</th><th>Situação</th><th>Comprovantes</th><th></th></tr></thead><tbody>
        ${g.fechamentos.map((f) => cru(html`<tr><td><input type="radio" name="manter" value="${f.id}" ${f.id === g.sugerido ? "checked" : ""}></td><td>${f.id}</td><td>${f.nome}${f.recorte ? cru(html`<br><small>${f.recorte}</small>`) : ""}</td>
          <td>${f.status_txt}</td><td class="num">${f.n_comp}</td><td><a class="botao-pequeno" href="#/caixa/f/${f.id}/resultado">abrir</a></td></tr>`))}</tbody></table>
      <label>Motivo <input name="motivo" class="campo-texto" maxlength="300" placeholder="ex.: abriu duas vezes por engano" id="motivo-${i}"></label>
      <button class="botao-pequeno perigo" type="submit">Manter o escolhido e excluir os outros</button></form>`))
      : cru('<p>✓ Nenhum fechamento duplicado.</p>')}`;
  $$("form[data-grupo]", tela).forEach((fm) => { fm.onsubmit = (ev) => { ev.preventDefault(); acao(fm.querySelector("button"), async () => {
    const g = (await gruposDuplicados()).find((x) => x.chave === fm.dataset.grupo);
    if (!g) { avisarDepois("Esse grupo de duplicados não existe mais.", "erro"); ir("admin/duplicados"); return; }
    const manter = Number(fm.manter.value), motivo = String(fm.motivo.value || "").split(/\s+/).filter(Boolean).join(" ").slice(0, 300);
    if (!g.fechamentos.some((f) => f.id === manter)) { avisar("Escolha qual fechamento MANTER.", "erro"); return; }
    if (!motivo) { avisar("Informe o motivo da exclusão.", "erro"); return; }
    const outros = g.fechamentos.filter((f) => f.id !== manter);
    if (!(await confirmar(`Manter o nº ${manter} e excluir ${outros.map((f) => `nº ${f.id}`).join(", ")}? (exclusão lógica: dá para restaurar)`, "Excluir"))) return;
    const cx = await import("./caixa/dados.js");
    for (const f of outros) await cx.apagar(f.id, `duplicado (mantido o nº ${manter}): ${motivo}`);
    avisarDepois(`Mantido o fechamento nº ${manter}; ${outros.length} duplicado(s) excluído(s) (exclusão lógica).`, "ok");
    ir("admin/duplicados");
  }); }; });
});
