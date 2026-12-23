// Funcionários › Importar planilha — prévia antes de gravar (porta de web/funcionarios.py importar* e funcionarios_importar.py).
import { rota, ir } from "../../main.js";
import { banco } from "../../banco.js";
import { html, cru, avisar, avisarDepois, acao, $, $$ } from "../../ui.js";
import * as sessao from "../../sessao.js";
import { fmtData } from "../../util.js";
import { lerPlanilha } from "../../planilha.js";
import * as imp from "../../rh/importacao.js";
import * as d from "./dados.js";

async function existentesComCpf() {
  const funcs = await d.funcionarios();
  let pess = {};
  try { pess = Object.fromEntries((await banco.listar("funcionarios_pessoal")).map((p) => [Number(p._id), p])); } catch { /* sem permissão */ }
  return funcs.map((f) => ({ ...f, ...(pess[f.id] || {}) }));
}
async function socios() {
  try { return (await banco.listar("socios")).filter((s) => !s.excluido).map((s) => ({ ...s, id: s.id ?? Number(s._id) })); } catch { return []; }
}
function baixarModelo(empresas) {
  const X = window.XLSX;
  const ws = X.utils.aoa_to_sheet([imp.TITULOS_MODELO, ["(EXEMPLO — apague esta linha) Maria da Silva", "Mari", "Operadora de caixa", "Caixa",
    empresas[0] || "OPA", "07:00-15:20", "02/05/2024", "marias"]]);
  ws["!cols"] = [38, 14, 22, 16, 16, 16, 12, 20].map((wch) => ({ wch }));
  const wb = X.utils.book_new();
  X.utils.book_append_sheet(wb, ws, "Funcionários");
  X.writeFile(wb, "modelo_funcionarios.xlsx");
}

rota("funcionarios/importar", "Importar funcionários", "funcionarios", async (tela) => {
  if (!sessao.podeEditar()) { tela.innerHTML = "<h1>Sem acesso</h1><p>Seu perfil (CONSULTA) só permite consultar.</p>"; return; }
  const cfg = await d.cfgRH();
  tela.innerHTML = html`<h1>Importar funcionários de uma planilha</h1>
    <div id="passo1"><div class="passo"><h2>Como preparar a planilha</h2>
      <p>Uma linha por funcionário, com os <b>títulos na primeira linha</b> (a ordem das colunas não importa):</p>
      <p class="colunas-modelo"><b>Nome</b> (obrigatório) · Apelido · Função · Setor · Empresa · Turno · Admissão (dd/mm/aaaa) · Usuário Siscomsoft</p>
      <p>Pode ser <b>.xlsx</b> (Excel) ou <b>.ods</b> (LibreOffice). Nome repetido na mesma empresa é ignorado (não duplica).
        O cadastro <b>“Funcionários ativos” do Siscomsoft</b> (.xlsx) também é aceito: ele é reconhecido sozinho.</p>
      <p><button class="botao-pequeno" type="button" id="modelo">⬇ Baixar planilha-modelo</button></p></div>
    <form class="form-grade" id="f-imp">
      <label>Planilha (.xlsx ou .ods) <input type="file" name="planilha" accept=".xlsx,.ods" required class="campo-texto"></label>
      <label>Empresa para quem estiver sem empresa <select name="empresa_padrao" class="campo-texto">${cfg.empresas.map((e) => cru(html`<option>${e}</option>`))}</select></label>
      <div class="largo"><button class="botao-pequeno destaque" type="submit">Ver prévia</button> <span class="nota">Nada é gravado antes de você confirmar.</span></div>
    </form></div><div id="previa"></div>`;
  $("#modelo", tela).onclick = () => baixarModelo(cfg.empresas);
  const f = $("#f-imp", tela);
  f.onsubmit = (ev) => { ev.preventDefault(); acao($('button[type="submit"]', f), async () => {
    const arq = f.planilha.files[0];
    if (!arq) { avisar("Escolha a planilha (.xlsx ou .ods).", "erro"); return; }
    const ext = (arq.name.match(/\.[^.]+$/) || [""])[0].toLowerCase();
    if (![".xlsx", ".ods"].includes(ext)) { avisar("Formato não aceito: envie .xlsx (Excel) ou .ods (LibreOffice).", "erro"); return; }
    let abas;
    try { abas = lerPlanilha(window.XLSX, await arq.arrayBuffer()); } catch { avisar("Não consegui ler a planilha. Confira se é .xlsx ou .ods válido.", "erro"); return; }
    if (ext === ".xlsx" && imp.eCadastroSiscomsoft(abas)) { await previaSiscomsoft(tela, abas, arq.name, cfg); return; }
    const previa = imp.lerSimples(abas[0] ? abas[0].linhas : [], cfg.empresas, f.empresa_padrao.value, await d.funcionarios());
    if (previa.erro) { avisar(previa.erro, "erro"); return; }
    previaSimples(tela, previa, arq.name);
  }); };
});

function previaSimples(tela, previa, arquivo) {
  const n = (s) => previa.linhas.filter((l) => l.situacao === s).length;
  const nNovo = n("novo");
  $("#passo1", tela).hidden = true;
  $("#previa", tela).innerHTML = html`<p>Prévia de <b>${arquivo}</b>:</p>
    <div class="contagem"><span class="selo ok">${nNovo} novo(s) — serão cadastrados</span> <span class="selo falta">${n("duplicado")} já existente(s)/repetido(s) — ignorados</span>
      <span class="selo problema">${n("erro")} com erro — ignorados</span></div>
    <div class="rolagem"><table class="tabela"><thead><tr><th>Linha</th><th>Situação</th><th>Nome</th><th>Apelido</th><th>Função</th><th>Setor</th><th>Empresa</th><th>Turno</th><th>Admissão</th><th>Siscomsoft</th></tr></thead><tbody>
      ${previa.linhas.length ? previa.linhas.map((l) => { const x = l.dados; return cru(html`<tr class="imp-${l.situacao}"><td class="num">${l.num}</td>
        <td class="sit ${{ novo: "ok", duplicado: "falta", erro: "problema" }[l.situacao]}">${l.situacao}${l.mensagens.map((m) => cru(html`<br><small>${m}</small>`))}</td>
        <td><b>${x.nome}</b></td><td>${x.apelido}</td><td>${x.funcao}</td><td>${x.setor}</td><td>${x.empresa}</td><td>${x.turno}</td><td>${fmtData(x.admissao)}</td><td>${x.usuario_siscomsoft}</td></tr>`); })
        : cru('<tr><td colspan="10" class="nota">A planilha não tem linhas de funcionários.</td></tr>')}</tbody></table></div>
    <div class="botoes-linha">${nNovo ? cru(html`<button class="botao-pequeno destaque" type="button" id="confirmar-imp">Confirmar: cadastrar ${nNovo} funcionário(s)</button>`) : ""}
      <a class="botao-pequeno" href="#/funcionarios/importar">${nNovo ? "Cancelar" : "Enviar outra planilha"}</a></div>`;
  const b = $("#confirmar-imp", tela);
  if (b) b.onclick = () => acao(b, async () => {
    const existentes = new Set((await d.funcionarios()).map((x) => `${x.nome.toLowerCase()}|${x.empresa}`));
    let criados = 0;
    for (const l of previa.linhas) {
      const x = l.dados, k = `${x.nome.toLowerCase()}|${x.empresa}`;
      if (l.situacao !== "novo" || existentes.has(k)) continue;
      await d.criarFuncionario({ ...x, desligamento: null });
      existentes.add(k); criados++;
    }
    const ign = previa.linhas.length - criados;
    await sessao.auditar("importacao_funcionarios", "planilha", "importar", { antes: null, depois: { arquivo, criados, ignorados: ign } });
    avisarDepois(`${criados} funcionário(s) importado(s).` + (ign ? ` ${ign} linha(s) ignorada(s).` : ""));
    ir("funcionarios/cadastro");
  });
}

const SELO = { novo: ["NOVO", "st-EM-ABERTO"], juntar: ["JUNTAR", "st-FECHADO"], atualizar: ["ATUALIZAR", "st-PROCESSANDO"],
  sem_mudanca: ["SEM MUDANÇA", "st-IGN"], ambiguo: ["AMBÍGUO", "st-REVER"], socio: ["SÓCIO — NÃO IMPORTA", "st-IGN"] };
const selo = (a) => cru(html`<span class="selo-status ${SELO[a][1]}">${SELO[a][0]}</span>`);

async function previaSiscomsoft(tela, abas, arquivo, cfg) {
  const dados = imp.lerSiscomsoft(abas);
  if (dados.erro) { avisar(dados.erro, "erro"); return; }
  const empresa = cfg.empresas.includes("OPA") ? "OPA" : cfg.empresas[0];
  const plano = imp.planejar(dados, await existentesComCpf(), await socios(), empresa);
  const r = plano.resumo;
  const perguntas = {};
  for (const i of plano.itens) if (i.ambiguo && i.ambiguo.nome_escala) (perguntas[i.ambiguo.nome_escala] ||= []).push(i);
  $("#passo1", tela).hidden = true;
  $("#previa", tela).innerHTML = html`<h2>Prévia — cadastro do Siscomsoft</h2>
    <p class="nota" style="text-align:left">Arquivo <b>${arquivo}</b>. <b>Nada foi gravado ainda.</b> Empresa: ${empresa}. A data de cadastro vira admissão <b>a confirmar</b>.
      O usuário do Siscomsoft entra só como <b>sugestão</b> (você confirma depois). CPF, celular e endereço aparecem aqui só como “preenchido/alterado”.</p>
    <p class="contagem"><span class="selo-status st-EM-ABERTO">${r.novo} novo(s)</span> <span class="selo-status st-FECHADO">${r.juntar} juntado(s) com existentes</span>
      <span class="selo-status st-PROCESSANDO">${r.atualizar} atualizado(s)</span> <span class="selo-status st-IGN">${r.sem_mudanca} sem mudança</span>
      <span class="selo-status st-REVER">${r.ambiguo} ambíguo(s)</span>${r.socio ? cru(html` <span class="selo-status st-IGN">${r.socio} sócio(s) — não entram como funcionário</span>`) : ""}
      <span class="selo-status st-IGN">${r.ignorado} ignorado(s)</span></p>
    <form id="f-sis">
      ${Object.entries(perguntas).map(([ne, itens]) => { const c = itens[0].ambiguo.candidatos; return cru(html`<div class="faixa amarela"><b>Pergunta: quem é “${ne}” da escala?</b>
        ${c.length ? cru(html`Cadastro da escala: <b>${c[0].nome}</b> (nº ${c[0].id}).`) : "Ainda não há ninguém com esse nome na escala cadastrada."}
        <select name="escala::${ne}" class="campo-texto campo-curto"><option value="">decidir depois (importa os dois separados)</option>
          ${itens.map((i) => cru(html`<option value="${i.linha.codigo}">código ${i.linha.codigo} — ${i.linha.nome}</option>`))}</select></div>`); })}
      <div class="rolagem"><table class="tabela"><thead><tr><th>Código</th><th>Nome completo</th><th>O que vai acontecer</th><th>Com quem</th><th>O que muda</th><th>Observação</th></tr></thead><tbody>
      ${plano.itens.map((i) => { const l = i.linha; return cru(html`<tr><td>${l.codigo}</td><td><b>${l.nome}</b>${l.nome_escala ? cru(html`<br><small class="nota">na escala: ${l.nome_escala}</small>`) : ""}</td>
        <td>${selo(i.acao)}</td>
        <td>${i.com ? cru(html`nº ${i.com.id} — <b>${i.com.nome}</b><br><small class="nota">${i.motivo}</small>`) : i.acao === "ambiguo" ? cru(html`<select name="amb::${l.codigo}" class="campo-texto campo-curto">
            <option value="pular">não importar agora</option>${i.ambiguo.candidatos.map((c) => cru(html`<option value="${c.id}">juntar com nº ${c.id} — ${c.nome}</option>`))}<option value="novo">criar novo</option></select><br><small class="nota">${i.motivo}</small>`) : "—"}</td>
        <td><small>${i.acao === "socio" ? "nada (não entra como funcionário)" : i.acao === "novo" ? "cadastro completo (dados do Siscomsoft)" : imp.descrever(i.mudancas, i.com).join("; ")}</small></td>
        <td><small>${i.acao === "socio" ? cru(html`🤝 ${i.motivo}. Se também trabalhar na loja, cadastre à mão.<br>`) : i.socio ? cru(html`🤝 também é sócio: liga ao cadastro de sócio “${i.socio.nome}”<br>`) : ""}
          ${l.usuario ? cru(html`usuário sugerido: <b>${l.usuario}</b> (confirmar depois)<br>`) : ""}${i.ambiguo && i.ambiguo.nome_escala ? i.motivo : ""}</small></td></tr>`); })}
      </tbody></table></div>
      ${plano.ignoradas.length ? cru(html`<h2>Linhas ignoradas</h2><ul>${plano.ignoradas.map((x) => cru(html`<li>linha ${x.num} ${x.nome} — ${x.motivo}</li>`))}</ul>`) : ""}
      <div class="botoes-linha"><button class="botao-grande" type="submit">Confirmar e gravar</button> <a class="botao-pequeno" href="#/funcionarios/importar">Cancelar</a></div>
      <p class="nota" style="text-align:left">Tudo fica registrado na auditoria.</p></form>`;
  const form = $("#f-sis", tela);
  form.onsubmit = (ev) => { ev.preventDefault(); acao($('button[type="submit"]', form), async () => {
    const escolhas = Object.fromEntries(new FormData(form));
    const existentes = await existentesComCpf();                  // refaz o plano com os dados de AGORA
    const plano2 = imp.planejar(dados, existentes, await socios(), empresa);
    const porId = Object.fromEntries(existentes.map((x) => [x.id, x]));
    const c = { novo: 0, juntar: 0, atualizar: 0, sem_mudanca: 0, pulado: 0, escala: 0, socio: 0 };
    const pendentes = new Set();
    for (const item of plano2.itens) {
      const l = item.linha;
      let ac = item.acao, alvo = item.com;
      const amb = item.ambiguo;
      if (ac === "socio") { c.socio++; continue; }
      if (ac === "ambiguo") {
        const e = escolhas[`amb::${l.codigo}`] || "pular";
        if (e === "novo") { ac = "novo"; alvo = null; }
        else if (/^\d+$/.test(e) && porId[Number(e)]) { ac = "juntar"; alvo = porId[Number(e)]; }
        else { c.pulado++; continue; }
      } else if (amb && amb.nome_escala) {
        const esc = escolhas[`escala::${amb.nome_escala}`] || "";
        if (esc === l.codigo && amb.candidatos.length === 1) { ac = "juntar"; alvo = amb.candidatos[0]; c.escala++; }
        else if (!esc) pendentes.add(`${amb.nome_escala} — código ${l.codigo} ${l.nome}`);
      }
      const mud = imp.mudancas(l, alvo, item.socio, empresa);
      if (ac === "novo") { await d.criarFuncionario(mud, "importar_criar"); c.novo++; }
      else if (Object.keys(mud).length) { await d.alterarFuncionario(alvo.id, mud, "importar_atualizar", d.CAMPOS_IMPORTACAO); c[ac === "juntar" ? "juntar" : "atualizar"]++; }
      else c.sem_mudanca++;
    }
    await sessao.auditar("importacao_funcionarios", "siscomsoft", "importar", { antes: null, depois: { arquivo, ...c, pendentes_escala: [...pendentes].sort().join("; ") } });
    avisarDepois(`Importação concluída: ${c.novo} novo(s), ${c.juntar} juntado(s) com cadastros existentes, ${c.atualizar} atualizado(s), ${c.sem_mudanca} sem mudança`
      + (c.pulado ? `, ${c.pulado} pulado(s)` : "") + (c.socio ? `, ${c.socio} sócio(s) não importado(s)` : "") + ".");
    if (pendentes.size) avisarDepois("Falta decidir na escala: " + [...pendentes].sort().join("; ") + ". Quando souber, importe de novo e escolha qual é.", "aviso");
    if ((await d.funcionarios()).some((x) => x.usuario_sugerido)) { avisarDepois("Há usuários do Siscomsoft SUGERIDOS para confirmar.", "aviso"); ir("funcionarios/sugeridos"); }
    else ir("funcionarios/cadastro");
  }); };
}
