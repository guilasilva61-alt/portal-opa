// Fechamento de Caixa › “Mover para outro caixa” (o conferente escolheu a operadora errada) e a folha de impressão
// “Conferência do dia” — porta de web/caixa_mover.py, caixa_dia.py (caixa errado?) e caixa_conferencia.py (tela).
// Mover: só ADMIN ou Supervisor de caixa. Destino = outra operadora da MESMA data:
//   • sem fechamento → TRANSFERIR o fechamento inteiro (mesmo nº, comprovantes, F6, conferente, observação);
//   • com fechamento → JUNTAR (comprovantes vão para o destino com a origem marcada; a origem sai das telas com
//     exclusão lógica “juntado ao nº …”; se os dois têm dinheiro F6, escolher qual manter) — destino FECHADO só
//     reabrindo junto. Antes de confirmar: prévia de quantos comprovantes batem com as vendas da origem e do destino.
import { rota, ir } from "../../main.js";
import { html, cru, avisar, avisarDepois, acao, confirmar, $ } from "../../ui.js";
import * as sessao from "../../sessao.js";
import * as cx from "../../caixa/motor.js";
import { CREDITO, DEBITO, PIX } from "../../util.js";
import { banco, agora } from "../../banco.js";
import * as d from "./dados.js";
import * as conf from "./conferencia.js";
import { camposCompartilhado } from "./telas.js";

export const MIN_BATEM_ALERTA = 3;          // evita alarme falso com 1 ou 2 coincidências de valor
const ROT = { [CREDITO]: "Crédito", [DEBITO]: "Débito", [PIX]: "PIX", [cx.VALE]: "Vale Func.", TOTAL: "Total" };
const comps = (lista) => (lista || []).map((c) => ({ id: c.id, carteira: c.carteira, valor: c.valor, ordem: c.ordem }));
const itens = (pags, operadora, data, recorte = null) => cx.itensSistema(cx.pagamentosDoUsuario(pags, operadora, data, recorte), operadora, data, cx.tiposValeDoConfig(d.cfg));
const taxa = (x) => (x.comprovantes ? x.batem / x.comprovantes : 0);
const fmtIso = (iso) => `${String(iso).slice(8, 10)}/${String(iso).slice(5, 7)}/${String(iso).slice(0, 4)}`;
const pctTxt = (v) => String(v).replace(".", ",");

/** {batem, comprovantes, pct}: comprovantes (crédito/débito/PIX/vale) que batem em carteira + valor com as vendas da operadora. */
export function compatibilidade(lista, pags, data, operadora, recorte = null) {
  const t = cx.batemPorCarteira(comps(lista), itens(pags, operadora, data, recorte)).TOTAL;
  return { ...t, pct: Math.round(1000 * taxa(t)) / 10 };
}

/** Relatório atual da data e as opções de destino (maior compatibilidade primeiro). */
export async function contexto(f) {
  const atual = await d.versaoAtual(f.data);
  if (!atual) throw new Error("A data deste fechamento não tem relatório.");
  const vs = await d.vendasDe(f.data, atual.hash), pags = vs.pagamentos;
  const fechs = (await d.fechamentosDaData(f.data)).filter((x) => x.id !== f.id);
  const opcoes = [];
  for (const o of cx.operadoras(pags, f.data)) {
    const u = o.usuario, fs = fechs.filter((x) => x.operadora === u);
    const base = { usuario: u, vendas: o.vendas, compartilhado: d.eCompartilhado(u), total: pags.filter((p) => p.usuario === u && p.data_venda === f.data).reduce((s, p) => s + p.valor, 0) };
    if (base.compartilhado) {
      for (const x of fs) opcoes.push({ ...base, chave: `f:${x.id}`, rotulo: d.nomeOperadora(x), detalhe: d.recorteDe(x).descricao(), status: d.statusDe(x), fid: x.id, comprovantes: x.comprovantes.length, conferente: x.conferente });
      opcoes.push({ ...base, chave: `op:${u}`, rotulo: `${u} — nova pessoa/faixa`, detalhe: "", status: "EM ABERTO", fid: null, comprovantes: 0, conferente: "" });
    } else if (u !== f.operadora) {
      const x = d.escolherFechamento(fs);
      opcoes.push({ ...base, chave: x ? `f:${x.id}` : `op:${u}`, rotulo: u, detalhe: "", status: x ? d.statusDe(x) : "EM ABERTO", fid: x ? x.id : null,
        comprovantes: x ? x.comprovantes.length : 0, conferente: x ? x.conferente : "" });
    }
  }
  for (const o of opcoes) {
    const fx = o.fid ? fechs.find((x) => x.id === o.fid) : null;
    o.compat = compatibilidade(f.comprovantes, pags, f.data, o.usuario, fx ? d.recorteDe(fx) : null);
  }
  opcoes.sort((a, b) => b.compat.pct - a.compat.pct);
  return { atual, pags, fechs, opcoes };
}

export function previa(f, dest, pags) {
  const cs = comps(f.comprovantes);
  const naOrigem = cx.batemPorCarteira(cs, itens(pags, f.operadora, f.data, d.recorteDe(f)));
  const noDestino = cx.batemPorCarteira(cs, itens(pags, dest.opcao.usuario, f.data, dest.recorte));
  const p = { linhas: [...cx.CARTEIRAS_1A1_VENDAS, "TOTAL"].map((c) => ({ rotulo: ROT[c], comprovantes: naOrigem[c].comprovantes, origem: naOrigem[c].batem, destino: noDestino[c].batem })),
    taxa_origem: taxa(naOrigem.TOTAL), taxa_destino: taxa(noDestino.TOTAL), fora: cs.filter((c) => !cx.CARTEIRAS_1A1_VENDAS.includes(c.carteira)).length, n: cs.length };
  p.alerta = p.taxa_destino < p.taxa_origem;
  if (dest.fdest) {
    const dc = comps(dest.fdest.comprovantes);
    p.repetidos = cx.repetidos(cs, dc);
    p.dinheiro_origem = cs.filter((c) => c.carteira === cx.DINHEIRO).reduce((s, c) => s + c.valor, 0);
    p.dinheiro_destino = dc.filter((c) => c.carteira === cx.DINHEIRO).reduce((s, c) => s + c.valor, 0);
    p.dois_f6 = cs.some((c) => c.carteira === cx.DINHEIRO) && dc.some((c) => c.carteira === cx.DINHEIRO);
  }
  return p;
}

/** O fechamento inteiro passa para outra operadora; volta a PROCESSANDO (decisões e sangrias marcadas eram da antiga). */
export async function transferir(fid, operadora, cp, hash, texto) {
  const t = agora(), por = d.quem();
  await banco.transacao(async (tx) => {
    const f = await tx.obter("caixa_fechamentos", String(fid));
    if (!f || f.excluido) throw new Error("Fechamento não encontrado.");
    tx.atualizar("caixa_fechamentos", String(fid), { operadora, quem_operou: cp.quem_operou || "", funcionario_id: cp.funcionario_id ?? null, nf_ini: cp.nf_ini ?? null,
      nf_fim: cp.nf_fim ?? null, hora_ini: cp.hora_ini || "", hora_fim: cp.hora_fim || "", hash, status: "Aberto", resultado: null, fechado_em: null, rever: false,
      rever_motivo: null, decisoes: [], sangrias_marcadas: [], atualizado_em: t, eventos: [...(f.eventos || []), { em: t, tipo: "movido", texto: `${texto} (por ${por})` }] });
  });
}

/** Comprovantes da ORIGEM vão para o DESTINO (com a origem marcada); a origem sai das telas (exclusão lógica). → nº movidos. */
export async function juntar(origem, destino, manter, texto, nomeOrigem) {
  const t = agora(), por = d.quem();
  return banco.transacao(async (tx) => {
    const o = await tx.obter("caixa_fechamentos", String(origem)), de = await tx.obter("caixa_fechamentos", String(destino));
    if (!o || o.excluido || !de || de.excluido) throw new Error("Um dos fechamentos não existe mais.");
    const oDin = o.comprovantes.some((c) => c.carteira === cx.DINHEIRO), dDin = de.comprovantes.some((c) => c.carteira === cx.DINHEIRO);
    if (oDin && dDin && !["origem", "destino"].includes(manter)) throw new Error("Os dois fechamentos têm dinheiro (F6): escolha qual manter.");
    const marca = `nº ${origem} (${nomeOrigem})`;
    let ordem = de.comprovantes.reduce((m, c) => Math.max(m, c.ordem), 0), prox = de.prox_comp || de.comprovantes.reduce((m, c) => Math.max(m, c.id), 0) + 1;
    let proxO = o.prox_comp || o.comprovantes.reduce((m, c) => Math.max(m, c.id), 0) + 1;
    const ficam = [], vao = [];
    for (const c of [...o.comprovantes].sort((a, b) => a.ordem - b.ordem)) {
      if (c.carteira === cx.DINHEIRO && dDin && manter === "destino") { ficam.push(c); continue; }   // fica guardado na origem (não soma)
      vao.push({ ...c, id: prox++, ordem: ++ordem, origem: marca });
    }
    let compsDestino = [...de.comprovantes, ...vao];
    if (oDin && dDin && manter === "origem") {          // o F6 do destino vai para a origem (guardado)
      for (const c of de.comprovantes.filter((x) => x.carteira === cx.DINHEIRO)) ficam.push({ ...c, id: proxO++, origem: `nº ${destino} (F6 substituído)` });
      compsDestino = [...de.comprovantes.filter((c) => c.carteira !== cx.DINHEIRO), ...vao];
    }
    const estavaFechado = de.status === "Fechado";
    tx.atualizar("caixa_fechamentos", String(destino), { comprovantes: compsDestino, prox_comp: prox, dinheiro: de.dinheiro || o.dinheiro || null,
      observacao: o.observacao ? `${de.observacao ? de.observacao + " | " : ""}[do nº ${origem}] ${o.observacao}`.trim() : de.observacao || "",
      status: "Aberto", resultado: null, fechado_em: null, rever: false, rever_motivo: null, decisoes: [], atualizado_em: t,
      eventos: [...(de.eventos || []), { em: t, tipo: "juntado", texto: `${vao.length} comprovante(s) vindos do ${marca}${estavaFechado ? " — estava FECHADO, voltou a PROCESSANDO" : ""}: ${texto} (por ${por})` }] });
    tx.atualizar("caixa_fechamentos", String(origem), { comprovantes: ficam, prox_comp: proxO, dinheiro: de.dinheiro ? o.dinheiro || null : null, excluido: true, excluido_em: t, excluido_por: por,
      motivo_exclusao: `juntado ao nº ${destino}: ${texto}`, atualizado_em: t, eventos: [...(o.eventos || []), { em: t, tipo: "juntado", texto: `comprovantes juntados ao nº ${destino}: ${texto} (por ${por})` }] });
    return vao.length;
  });
}

rota("caixa/f/:id/mover", "Mover para outro caixa", "caixa", async (tela, p, q) => {
  if (!sessao.eSupervisorCaixa()) { tela.innerHTML = html`<h1>Sem acesso</h1><p>Mover um fechamento é só para o ADMIN ou o <b>Supervisor de caixa</b>.</p>`; return; }
  await d.carregarConfig();
  const fid = +p.id;
  const f = await d.fechamento(fid);
  if (!f || f.excluido) { avisarDepois("Fechamento não encontrado.", "erro"); ir("caixa"); return; }
  const { atual, pags, opcoes } = await contexto(f);
  const chave = q.destino || "";
  const op = opcoes.find((o) => o.chave === chave) || null;
  let dest = null, erros = [];
  if (op) {
    const fdest = op.fid ? await d.fechamento(op.fid) : null;
    let cp = {}, recorte = fdest ? d.recorteDe(fdest) : null;
    if (!fdest && op.compartilhado && (q.quem_operou || q.funcionario_id || q.serie || q.hora_ini || q.hora_fim)) {
      [cp, erros] = await d.lerCompartilhado(q, op.usuario, f.data, pags, fid);
      recorte = new cx.Recorte(cp);
    }
    dest = { opcao: op, fdest, recorte, cp, pronto: !!fdest || !op.compartilhado || (q.quem_operou || q.funcionario_id ? !erros.length : false) };
  }
  const pv = dest && dest.pronto ? previa(f, dest, pags) : null;
  const nome = d.nomeOperadora(f);
  const funcs = op && op.compartilhado && !op.fid ? await d.funcionariosParaEscolha(op.usuario) : [];
  tela.innerHTML = html`<h1>Mover para outro caixa</h1>
    <p><a class="botao-pequeno" href="#/caixa/f/${fid}/resultado">← voltar ao fechamento</a></p>
    <p>Fechamento <b>nº ${fid}</b> — <b>${nome}</b> — vendas de ${fmtIso(f.data)} — ${f.comprovantes.length} comprovante(s) — ${d.statusDe(f)}</p>
    <p class="nota" style="text-align:left">Use quando o conferente escolheu a operadora errada. Escolha o caixa certo: a % mostra quantos comprovantes deste fechamento batem (carteira + valor) com as vendas de cada um.</p>
    <div class="rolagem"><table class="tabela"><thead><tr><th>Destino</th><th>Vendas</th><th>Situação</th><th>Batem</th><th></th></tr></thead><tbody>
      ${opcoes.map((o) => cru(html`<tr class="${o.chave === chave ? "destaque" : ""}"><td><b>${o.rotulo}</b>${o.detalhe ? cru(html`<br><small>${o.detalhe}</small>`) : ""}${o.fid ? cru(html`<br><small>nº ${o.fid} · ${o.comprovantes} comprovante(s) · ${o.conferente}</small>`) : ""}</td>
        <td class="num">${o.vendas} · R$ ${cx.reais(o.total)}</td><td>${o.status}</td><td class="num"><b>${pctTxt(o.compat.pct)}%</b><br><small>${o.compat.batem} de ${o.compat.comprovantes}</small></td>
        <td><a class="botao-pequeno ${o.chave === chave ? "destaque" : ""}" href="#/caixa/f/${fid}/mover?destino=${encodeURIComponent(o.chave)}" data-destino="${o.chave}">Escolher</a></td></tr>`))}
      ${opcoes.length ? "" : cru('<tr><td colspan="5" class="nota">Não há outra operadora com vendas nesta data.</td></tr>')}</tbody></table></div>
    ${op && op.compartilhado && !op.fid ? cru(html`<form id="f-cp" class="cartao" style="max-width:880px"><h2>${op.usuario}: quem operou?</h2>
      ${camposCompartilhado(op.usuario, cx.seriesDoDia(pags, op.usuario, f.data), Object.keys(dest.cp).length ? dest.cp : null, funcs)}
      ${erros.map((e) => cru(html`<div class="flash flash-erro">${e}</div>`))}
      <button class="botao-pequeno" type="submit">Ver a prévia</button></form>`) : ""}
    ${pv ? cru(html`<div class="cartao" style="max-width:880px"><h2>Prévia: ${dest.fdest ? `JUNTAR ao nº ${dest.fdest.id} (${d.nomeOperadora(dest.fdest)})` : `MOVER para ${op.usuario}`}</h2>
      <table class="tabela fech-estreita"><thead><tr><th>Carteira</th><th>Comprovantes</th><th>Batem em ${f.operadora}</th><th>Batem em ${op.usuario}</th></tr></thead><tbody>
        ${pv.linhas.map((l) => cru(html`<tr class="${l.rotulo === "Total" ? "total" : ""}"><td>${l.rotulo}</td><td class="num">${l.comprovantes}</td><td class="num">${l.origem}</td><td class="num">${l.destino}</td></tr>`))}</tbody></table>
      ${pv.fora ? cru(html`<p class="nota" style="text-align:left">+ ${pv.fora} lançamento(s) de dinheiro/sangria (não entram na comparação).</p>`) : ""}
      ${pv.alerta ? cru(html`<div class="flash flash-erro">⚠ No destino batem MENOS comprovantes do que aqui (${Math.round(pv.taxa_destino * 100)}% × ${Math.round(pv.taxa_origem * 100)}%). Confira se o destino está certo.</div>`) : ""}
      ${dest.fdest && pv.repetidos.length ? cru(html`<p class="faixa amarela">${pv.repetidos.length} possível(is) comprovante(s) repetido(s) (mesma carteira e valor nos dois) — revise depois de juntar.</p>`) : ""}
      <form id="f-mover">
        ${dest.fdest && dest.fdest.status === "Fechado" ? cru(html`<label class="em-linha"><input type="checkbox" name="reabrir" value="1"> O destino nº ${dest.fdest.id} está FECHADO: reabrir o destino para juntar</label>`) : ""}
        ${pv.dois_f6 ? cru(html`<fieldset><legend>Os dois têm dinheiro (F6): qual manter?</legend>
          <label class="em-linha"><input type="radio" name="manter" value="origem"> o deste fechamento (R$ ${cx.reais(pv.dinheiro_origem)})</label>
          <label class="em-linha"><input type="radio" name="manter" value="destino"> o do destino (R$ ${cx.reais(pv.dinheiro_destino)})</label></fieldset>`) : ""}
        <label>Motivo * <input class="campo-texto" name="motivo" maxlength="300" placeholder="Ex.: conferente escolheu a operadora errada"></label>
        <button class="botao-grande ${pv.alerta ? "perigo" : ""}" type="submit">${dest.fdest ? "Juntar" : "Mover"} — confirmar</button></form></div>`) : ""}`;

  const fcp = $("#f-cp", tela);
  if (fcp) fcp.onsubmit = (ev) => { ev.preventDefault();
    const pr = new URLSearchParams({ destino: chave, ...Object.fromEntries([...new FormData(fcp)].filter(([, v]) => v !== "")) });
    ir(`caixa/f/${fid}/mover?${pr}`);
  };
  const fm = $("#f-mover", tela);
  if (fm) fm.onsubmit = (ev) => { ev.preventDefault(); acao(fm.querySelector("button"), async () => {
    const motivo = String(fm.motivo.value || "").split(/\s+/).filter(Boolean).join(" ").slice(0, 300);
    if (!motivo) { avisar("Informe o motivo.", "erro"); return; }
    const fd = dest.fdest;
    if (fd && fd.status === "Fechado" && !(fm.reabrir && fm.reabrir.checked)) { avisar(`O fechamento de destino nº ${fd.id} está FECHADO: marque “reabrir o destino” para juntar.`, "erro"); return; }
    const manter = fm.manter ? fm.manter.value : "";
    if (pv.dois_f6 && !["origem", "destino"].includes(manter)) { avisar("Os dois fechamentos têm dinheiro (F6): escolha qual manter.", "erro"); return; }
    const n = f.comprovantes.length;
    if (!fd) {
      const destinoTxt = op.usuario + (dest.cp.quem_operou ? ` (${dest.cp.quem_operou})` : "");
      if (!(await confirmar(`Mover o fechamento nº ${fid} (${nome}, ${n} comprovante(s)) para ${destinoTxt}?`, "Mover"))) return;
      await transferir(fid, op.usuario, dest.cp, atual.hash, `movido de ${nome} para ${destinoTxt}: ${motivo}`);
      await sessao.auditar("fechamento_caixa", fid, "mover", { origem: `nº ${fid} — ${nome}`, destino: destinoTxt, data: f.data, comprovantes: n, motivo });
      avisarDepois(`Fechamento nº ${fid} movido de ${nome} para ${destinoTxt} com ${n} comprovante(s). ${nome} volta a EM ABERTO. Conferência refeita.`, "ok");
      ir(`caixa/f/${fid}/resultado`);
    } else {
      const destinoTxt = d.nomeOperadora(fd);
      if (!(await confirmar(`Juntar os ${n} comprovante(s) do nº ${fid} (${nome}) ao nº ${fd.id} (${destinoTxt})? O nº ${fid} sai das telas (exclusão lógica).`, "Juntar"))) return;
      if (fd.hash !== atual.hash) await d.mudar(fd.id, (x) => { x.hash = atual.hash; (x.eventos ||= []).push({ em: agora(), tipo: "relatorio", texto: `juntado: passa a usar a v${atual.versao}` }); });
      const movidos = await juntar(fid, fd.id, manter, motivo, nome);
      await sessao.auditar("fechamento_caixa", fid, "juntar", { origem: `nº ${fid} — ${nome}`, destino: `nº ${fd.id} — ${destinoTxt}`, data: f.data, comprovantes: n,
        repetidos: pv.repetidos.length, dinheiro_mantido: manter || null, motivo, destino_id: fd.id });
      avisarDepois(`${movidos} comprovante(s) do nº ${fid} (${nome}) juntados ao nº ${fd.id} (${destinoTxt}). ${pv.repetidos.length} possível(is) repetido(s) para revisar. O destino está PROCESSANDO.`, "ok");
      ir(`caixa/f/${fd.id}/resultado`);
    }
  }); };
});

// ------------------------------------------------------------- folha de impressão: Conferência do dia (A4 paisagem)

const MAX_PONTOS = 5;
export async function pontosDeAtencao(c, data) {
  const itensP = [];
  let suspeitas = {};
  try {
    const { montarDia } = await import("./telas.js");
    suspeitas = Object.fromEntries((await montarDia(data)).cartoes.filter((x) => x.fid && x.suspeita).map((x) => [x.fid, x.suspeita]));
  } catch { suspeitas = {}; }
  for (const x of c.linhas) {
    const s = suspeitas[x.fid];
    if (s) itensP.push([0, "vermelho", `${x.nome} (nº ${x.fid}): caixa possivelmente errado — ${pctTxt(s.pct)}% dos comprovantes batem com ${s.usuario}`]);
  }
  const sem = c.linhas.filter((x) => x.status === "SEM FECHAMENTO");
  if (sem.length) itensP.push([1, "vermelho", "SEM FECHAMENTO: " + sem.map((x) => `${x.nome} (R$ ${cx.reais(x.total)})`).join("; ")]);
  for (const x of c.linhas) {
    const r = x.resultado;
    if (!r) continue;
    const partes = [];
    if (r.pendentes) partes.push(`${r.pendentes} pendência(s)`);
    if (r.diferenca_centavos) partes.push(`diferença R$ ${r.diferenca}`);
    const grave = partes.length > 0;
    if (["FALTA", "SOBRA"].includes(r.dinheiro_situacao)) partes.push(`dinheiro ${r.dinheiro}`);
    if (partes.length) itensP.push([grave ? 2 : 3, grave ? "vermelho" : "amarelo", `${x.nome} (nº ${x.fid}): ${partes.join(", ")}`]);
  }
  if (c.sangrias_sem_dono) itensP.push([4, "amarelo", `Sangrias sem caixa definido: R$ ${cx.reais(c.sangrias_sem_dono)}`]);
  itensP.sort((a, b) => a[0] - b[0]);
  return { itens: itensP.slice(0, MAX_PONTOS).map(([, nivel, texto]) => ({ nivel, texto })), mais: Math.max(0, itensP.length - MAX_PONTOS) };
}

const ESTILO_CONF = `@page { size: A4 landscape; margin: 8mm; }
  .conf-dia { font-family: Calibri, "Segoe UI", Arial, sans-serif; color: #111; }
  .conf-dia .cab { display: flex; align-items: center; gap: 4mm; border-bottom: 2px solid #f07c00; padding-bottom: 1mm; margin-bottom: 1.5mm; }
  .conf-dia .cab img { height: 10mm; } .conf-dia .cab h1 { margin: 0; font-size: 16pt; flex: 1; }
  .conf-dia .cab .meta { text-align: right; font-size: 8pt; color: #444; line-height: 1.35; }
  .conf-dia table { border-collapse: collapse; width: 100%; }
  .conf-dia th, .conf-dia td { border: 0.5pt solid #999; padding: .3mm 1.2mm; vertical-align: top; line-height: 1.15; }
  .conf-dia thead th { background: #fdebd3; font-size: 7.8pt; text-align: center; }
  .conf-dia td.num { text-align: right; white-space: nowrap; } .conf-dia td.num small { display: block; color: #666; font-size: 6.8pt; }
  .conf-dia .st { display: inline-block; padding: 0 1.5mm; border-radius: 2mm; font-weight: 700; font-size: 7.4pt; white-space: nowrap; }
  .conf-dia .st-FECHADO { background: #d7f2dd; color: #145a24; } .conf-dia .st-PROCESSANDO { background: #fff1c2; color: #7a5600; }
  .conf-dia .st-REVER, .conf-dia .st-SEM { background: #c62828; color: #fff; } .conf-dia .st-IGN { background: #eee; color: #555; }
  .conf-dia tr.sem td { background: #fff0f0; } .conf-dia tr.total td { background: #f3f3f3; font-weight: 700; border-top: 1.2pt solid #333; }
  .conf-dia .vermelho { color: #c62828; font-weight: 700; } .conf-dia .verde { color: #145a24; font-weight: 700; }
  .conf-dia .resumo-titulo { font-size: 10.5pt; font-weight: 800; margin: 1.5mm 0 1mm; border-left: 1.6mm solid #f07c00; padding-left: 2mm; break-after: avoid; }
  .conf-dia .faixa3, .conf-dia .faixa-inf { display: grid; gap: 3mm; break-inside: avoid; }
  .conf-dia .faixa3 { grid-template-columns: 1fr 1.15fr 1.15fr; } .conf-dia .faixa-inf { grid-template-columns: 1.25fr 1fr .8fr; margin-top: 2mm; }
  .conf-dia .quadro { break-inside: avoid; border: 0.5pt solid #bbb; border-radius: 1.5mm; padding: 1mm 2mm; }
  .conf-dia h2 { font-size: 9.2pt; margin: 0 0 1mm; border-left: 1.2mm solid #f07c00; padding-left: 1.5mm; }
  .conf-dia .pontos { margin: 0; padding-left: 4mm; } .conf-dia .pontos .amarelo { color: #8a5a00; }
  .conf-dia .ok-verde { color: #145a24; font-weight: 700; }
  .conf-dia .aviso-soma { background: #ffe0e0; border: 1pt solid #c62828; color: #7f0000; padding: 1mm 2mm; border-radius: 1mm; margin: 1mm 0; }
  .conf-dia tr.fora td { color: #555; font-style: italic; } .conf-dia td.traco { text-align: center; color: #777; }
  .conf-dia .assinaturas { display: flex; flex-direction: column; gap: 6mm; margin-top: 4mm; }
  .conf-dia .assinaturas div { border-top: 0.6pt solid #000; padding-top: 1mm; text-align: center; }
  .conf-dia .nota { color: #555; font-size: 7.4pt; margin: .6mm 0 0; text-align: left; }
  .conf-dia .assinatura-sistema { color: #a0a0a0; font-size: 7pt; text-align: center; margin-top: 1mm; }
  @media print { .lateral, .topo { display: none !important; } main { margin: 0 !important; padding: 0 !important; } .conf-dia { font-size: var(--fonte-conf); } }`;

export function htmlConferencia(c, pontos, { impresso_em, por }) {
  const R = cx.reais, cols = conf.COLUNAS;
  if (!c.linhas.length) return html`<div class="conf-dia"><div class="cab"><img src="img/logo-opa.png" alt="OPA"><h1>Conferência do dia ${fmtIso(c.dia)}</h1></div>
    <p><b>Nenhum relatório do Siscomsoft enviado com vendas de ${fmtIso(c.dia)}.</b> Envie o relatório em Caixas do dia e gere a folha de novo.</p>
    <div class="assinatura-sistema">Desenvolvido por Guilherme Silva</div></div>`;
  const v = c.verificacao;
  return html`<div class="conf-dia" style="--fonte-conf:${c.fonte}pt">
    <div class="cab"><img src="img/logo-opa.png" alt="OPA"><h1>Conferência do dia ${fmtIso(c.dia)}</h1>
      <div class="meta">Impresso em ${impresso_em}<br>por ${por}${c.relatorios.length ? cru(html`<br>Relatório: ${c.relatorios.join(", ")}`) : ""}</div></div>
    <table><thead><tr><th>Caixa (operadora)</th><th>Conferente</th><th>Status</th>${cols.map(([, rot]) => cru(html`<th>${rot}</th>`))}
      <th>Sangrias</th><th>Total vendido</th><th>% do dia</th><th>Diferença comprovantes</th><th>Dinheiro</th><th>Pend.</th></tr></thead><tbody>
      ${c.linhas.map((x) => { const sem = x.status === "SEM FECHAMENTO", r = x.resultado; return cru(html`<tr class="${sem ? "sem" : ""}">
        <td><b>${x.nome}</b><br><small>${x.vendas} venda(s)${x.fid ? ` · nº ${x.fid}` : ""}</small></td><td>${x.conferente || "—"}</td>
        <td><span class="st st-${sem ? "SEM" : x.status.includes("não incluído") ? "IGN" : x.status}">${x.status}</span>${x.rever ? cru(' <span class="st st-REVER">REVER</span>') : ""}</td>
        ${cols.map(([k]) => cru(html`<td class="num">${R(x.valores[k])}<small>${x.pcts[k]}</small></td>`))}
        <td class="num">${R(x.sangrias)}</td><td class="num"><b>${R(x.total)}</b></td><td class="num">${x.pct_dia}</td>
        ${r ? cru(html`<td class="num ${r.diferenca_centavos ? "vermelho" : "verde"}">${r.diferenca}</td><td class="${r.dinheiro_situacao === "CONFERE" ? "verde" : r.dinheiro_situacao ? "vermelho" : ""}">${r.dinheiro}</td>
          <td class="num ${r.pendentes ? "vermelho" : ""}">${r.pendentes}</td>`) : cru('<td class="num">—</td><td>—</td><td class="num">—</td>')}</tr>`); })}
      <tr class="total"><td colspan="3">TOTAL DO DIA</td>${cols.map(([k]) => cru(html`<td class="num">${R(c.totais[k])}<small>${c.pcts_total[k]}</small></td>`))}
        <td class="num">${R(c.total_sangrias)}</td><td class="num">${R(c.total_dia)}</td><td class="num">100,0%</td><td colspan="3"></td></tr></tbody></table>
    <p class="nota">Valores do SISTEMA (relatório do Siscomsoft); embaixo, o % de cada carteira no total do caixa. “Outros” = boleto e demais formas que não são de caixa.
      Dados marcados como TESTE não entram.${c.incluir_abertos ? "" : " Fechamentos em PROCESSAMENTO não incluídos."}</p>
    ${v.ok ? "" : cru(html`<p class="aviso-soma">⚠ A soma das carteiras (R$ ${R(c.total_dia)}) não confere com
      ${v.total_relatorio !== null && v.total_relatorio !== c.total_dia ? `o “Totais Vendas” do relatório (R$ ${R(v.total_relatorio)})` : `a soma dos caixas (R$ ${R(v.soma_linhas)})`} — confira o relatório.</p>`)}
    <div class="resumo-titulo">Resumo gerencial do dia</div>
    <div class="faixa3">
      <div class="quadro"><h2>Vendas por caixa / operador</h2><table><thead><tr><th>Caixa / operador</th><th>Total vendido</th><th>% do total</th></tr></thead><tbody>
        ${c.linhas.map((x) => cru(html`<tr><td>${x.nome}</td><td class="num">${R(x.total)}</td><td class="num">${x.pct_dia}</td></tr>`))}
        <tr class="total"><td>TOTAL DO DIA</td><td class="num">${R(c.total_dia)}</td><td class="num">100,0%</td></tr></tbody></table></div>
      <div class="quadro"><h2>Total por carteira / forma de pagamento</h2><table><thead><tr><th>Carteira</th><th>Total do dia</th><th>% das vendas</th></tr></thead><tbody>
        ${cols.map(([k, rot]) => cru(html`<tr><td>${rot}</td><td class="num">${R(c.totais[k])}</td><td class="num">${c.pcts_total[k]}</td></tr>`))}
        <tr class="total"><td>TOTAL VENDIDO DO DIA</td><td class="num">${R(c.total_dia)}</td><td class="num">100,0%</td></tr>
        <tr class="fora"><td>Sangrias (fora do total de vendas)</td><td class="num">${R(c.total_sangrias)}</td><td class="traco">—</td></tr></tbody></table>
        <p class="nota">Sangrias são exibidas separadamente e não compõem o total de vendas.${v.ok && v.total_relatorio !== null ? cru(' <span class="ok-verde">✓ confere com o “Totais Vendas” do relatório.</span>') : ""}</p></div>
      <div class="quadro"><h2>Sistema × Conferido (fechamentos existentes)</h2><table><thead><tr><th>Carteira</th><th>Sistema</th><th>Conferido</th><th>Diferença</th></tr></thead><tbody>
        ${c.quadro.map((x) => cru(html`<tr><td>${x.rotulo}</td><td class="num">${R(x.sistema)}</td><td class="num">${x.conferido !== null ? R(x.conferido) : "—"}</td>
          <td class="num ${x.diferenca ? "vermelho" : ""}">${x.diferenca !== null ? R(x.diferenca) : "—"}</td></tr>`))}</tbody></table></div>
    </div>
    <div class="faixa-inf">
      <div class="quadro"><h2>Pontos de atenção</h2>${pontos.itens.length ? cru(html`<ul class="pontos">${pontos.itens.map((x) => cru(html`<li class="${x.nivel}">${x.texto}</li>`))}</ul>
        ${pontos.mais ? cru(html`<p class="nota">… e mais ${pontos.mais} ponto(s) — veja a tabela acima.</p>`) : ""}`) : cru('<p class="ok-verde">✓ Nenhum ponto de atenção</p>')}</div>
      <div class="quadro"><h2>Observações dos fechamentos</h2>${c.observacoes.length ? c.observacoes.map((o) => cru(html`<p><b>${o.nome}:</b> ${o.texto}</p>`)) : cru('<p class="nota">Nenhuma observação.</p>')}</div>
      <div class="quadro"><h2>Assinaturas</h2><div class="assinaturas"><div>Conferente: ____________________</div><div>Gerente: ____________________</div></div>
        <div class="assinatura-sistema">Desenvolvido por Guilherme Silva</div></div>
    </div></div>`;
}

rota("caixa/conferencia", "Conferência do dia", "caixa", async (tela, _p, q) => {
  await d.carregarConfig();
  const data = /^\d{4}-\d{2}-\d{2}$/.test(q.data || "") ? q.data : new Date().toISOString().slice(0, 10);
  const incluir = q.abertos === "1" || q.enviado !== "1";
  const c = await conf.montar(data, incluir);
  const pontos = await pontosDeAtencao(c, data);
  const agoraTxt = new Date().toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" }).replace(",", "");
  tela.innerHTML = html`<style>${cru(ESTILO_CONF)}</style>
    <form class="em-linha nao-imprimir" id="f-conf"><input type="hidden" name="enviado" value="1">
      <label>Data das vendas <input type="date" name="data" value="${data}" required></label>
      <label><input type="checkbox" name="abertos" value="1" ${incluir ? "checked" : ""}> incluir fechamentos em PROCESSAMENTO</label>
      <button class="botao-pequeno" type="submit">Atualizar</button>
      <button class="botao-pequeno destaque" type="button" id="imprimir-conf">🖨 Imprimir / Salvar PDF</button>
      <a class="botao-pequeno" href="#/caixa?data=${data}">← Caixas do dia</a></form>
    ${cru(htmlConferencia(c, pontos, { impresso_em: agoraTxt, por: (sessao.usuario && sessao.usuario.nome) || "—" }))}`;
  const fc = $("#f-conf", tela);
  fc.onsubmit = (ev) => { ev.preventDefault(); const o = Object.fromEntries(new FormData(fc)); ir(`caixa/conferencia?${new URLSearchParams(o)}`); };
  $("#imprimir-conf", tela).onclick = () => window.print();
});

