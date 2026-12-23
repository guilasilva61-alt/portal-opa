// Importação de funcionários — porta de rh/importacao.py (planilha simples) e rh/importacao_siscomsoft.py
// (cadastro “Funcionários ativos” do Siscomsoft). As linhas vêm de planilha.js (lerPlanilha), já como valores.
import { normaliza, dataBr } from "../util.js";
import { nomeProprio } from "../caixa/motor.js";

const nz = (v) => normaliza(v === null || v === undefined ? "" : typeof v === "object" ? "" : String(v));
const vazio = (v) => v === null || v === undefined || v === "";
const z = (n) => String(n).padStart(2, "0");

// ------------------------------------------------------------- planilha simples

export const COLUNAS = {
  nome: ["NOME", "NOME COMPLETO", "FUNCIONARIO", "COLABORADOR"],
  apelido: ["APELIDO", "NOME DE GUERRA", "COMO E CHAMADO"],
  funcao: ["FUNCAO", "CARGO"],
  setor: ["SETOR", "DEPARTAMENTO"],
  empresa: ["EMPRESA", "LOJA", "CNPJ/EMPRESA"],
  turno: ["TURNO", "HORARIO", "HORARIO PREVISTO", "JORNADA"],
  admissao: ["ADMISSAO", "DATA DE ADMISSAO", "DATA ADMISSAO", "ADMITIDO EM"],
  usuario_siscomsoft: ["USUARIO SISCOMSOFT", "USUARIO NO SISCOMSOFT", "SISCOMSOFT", "USUARIO"],
};
export const TITULOS_MODELO = ["Nome", "Apelido", "Função", "Setor", "Empresa", "Turno", "Admissão", "Usuário Siscomsoft"];
const MAX_LINHAS = 2000;

function serialParaIso(n) {
  const d = new Date(Date.UTC(1899, 11, 30) + Math.floor(n) * 86400000);
  return `${d.getUTCFullYear()}-${z(d.getUTCMonth() + 1)}-${z(d.getUTCDate())}`;
}
function dataSimples(v) {
  if (vazio(v)) return [null, null];
  if (typeof v === "object" && v.tipo === "dt") return [v.data, null];
  if (typeof v === "number" && v > 20000 && v < 80000) return [serialParaIso(v), null];
  const t = String(v).trim();
  let iso = dataBr(t);
  if (!iso && /^\d{4}-\d{2}-\d{2}/.test(t)) {
    const x = t.slice(0, 10), dt = new Date(x + "T00:00:00Z");
    if (!isNaN(dt) && dt.toISOString().slice(0, 10) === x) iso = x;
  }
  return iso ? [iso, null] : [null, `admissão “${t}” não é uma data (use dd/mm/aaaa)`];
}
const textoCel = (v) => (vazio(v) ? "" : typeof v === "object" ? (v.data ? `${v.data} ${v.hora || ""}`.trim() : v.hora || "") : String(v).trim());

/** brutas: linhas da 1ª aba. → {linhas: [{num, dados, situacao, mensagens}], colunas, erro} */
export function lerSimples(brutas, empresas, empresaPadrao, existentes) {
  brutas = brutas.slice(0, MAX_LINHAS + 1);
  const mapa = {};
  let inicio = null;
  for (let n = 0; n < Math.min(10, brutas.length); n++) {
    const titulos = brutas[n].map(nz);
    if (titulos.some((t) => COLUNAS.nome.includes(t))) {
      for (const [campo, aceitos] of Object.entries(COLUNAS)) titulos.forEach((t, i) => { if (aceitos.includes(t) && !(campo in mapa)) mapa[campo] = i; });
      inicio = n + 1;
      break;
    }
  }
  if (inicio === null) return { linhas: [], colunas: [], erro: "Não achei a linha de títulos com a coluna “Nome”. Use o modelo: Nome, Apelido, Função, Setor, Empresa, Turno, Admissão." };
  const empNorm = Object.fromEntries(empresas.map((e) => [normaliza(e), e]));
  const ja = new Set(existentes.map((f) => `${normaliza(f.nome)}|${f.empresa}`));
  const noArquivo = new Set(), linhas = [];
  brutas.slice(inicio).forEach((bruta, k) => {
    const n = inicio + k + 1;
    const valor = (c) => (mapa[c] !== undefined && mapa[c] < bruta.length ? bruta[mapa[c]] : null);
    if (bruta.every(vazio)) return;
    const msgs = [], d = {};
    for (const c of Object.keys(COLUNAS)) if (c !== "admissao") d[c] = textoCel(valor(c));
    d.nome = d.nome.split(/\s+/).filter(Boolean).join(" ");
    d.usuario_siscomsoft = d.usuario_siscomsoft.toLowerCase();
    const [adm, e] = dataSimples(valor("admissao"));
    d.admissao = adm;
    if (e) msgs.push(e);
    if (!d.nome) msgs.push("sem nome");
    else if (normaliza(d.nome).startsWith("(EXEMPLO")) msgs.push("linha de exemplo do modelo — apague da planilha");
    const emp = d.empresa || empresaPadrao;
    if (empNorm[normaliza(emp)]) d.empresa = empNorm[normaliza(emp)];
    else msgs.push(`empresa “${emp}” não está na lista das configurações (${empresas.join(", ")})`);
    const chave = `${normaliza(d.nome)}|${d.empresa}`;
    let situacao;
    if (msgs.length) situacao = "erro";
    else if (ja.has(chave)) { situacao = "duplicado"; msgs.push("já cadastrado — será ignorado"); }
    else if (noArquivo.has(chave)) { situacao = "duplicado"; msgs.push("repetido na planilha — será ignorado"); }
    else { situacao = "novo"; noArquivo.add(chave); }
    linhas.push({ num: n, dados: d, situacao, mensagens: msgs });
  });
  return { linhas, colunas: Object.keys(COLUNAS).filter((c) => c in mapa), erro: null };
}

// ------------------------------------------------------------- cadastro do Siscomsoft

export const COLUNAS_SIS = {
  codigo: ["CODIGO", "COD", "CODIGO CLIENTE"], nome: ["NOME COMPLETO", "NOME"],
  apelido: ["APELIDO", "APELIDO / FANTASIA", "FANTASIA"], cpf: ["CPF"], celular: ["CELULAR", "TELEFONE", "FONE"],
  endereco: ["ENDERECO"], bairro: ["BAIRRO"], cidade: ["CIDADE"], uf: ["UF", "ESTADO"], cep: ["CEP"],
  limite: ["LIMITE CREDITO (VALE)", "LIMITE CREDITO", "LIMITE DE CREDITO", "LIMITE"],
  cadastro: ["CADASTRO", "DATA DE CADASTRO", "DATA CADASTRO"],
  nome_escala: ["NOME NA ESCALA (OUT/26)", "NOME NA ESCALA"], usuario: ["USUARIO SISCOMSOFT (SUGESTAO)", "USUARIO SISCOMSOFT"],
};
export const ROTULO = { nome: "nome", apelido: "apelido", cpf: "CPF", celular: "celular", endereco: "endereço", bairro: "bairro",
  cidade: "cidade", uf: "UF", cep: "CEP", limite_vale: "limite do vale", admissao: "admissão", codigo_siscomsoft: "código Siscomsoft",
  empresa: "empresa", socio_id: "sócio", usuario_sugerido: "usuário Siscomsoft (sugestão)", admissao_a_confirmar: "admissão a confirmar" };
const PESSOAIS = new Set(["cpf", "celular", "endereco"]);

const txt = (v) => (vazio(v) ? "" : typeof v === "object" ? textoCel(v) : String(v).split(/\s+/).filter(Boolean).join(" "));
const digitos = (v) => txt(v).replace(/\D/g, "");
function centavos(v) {
  if (vazio(v)) return null;
  if (typeof v === "number") return Math.round(v * 100);
  const t = txt(v).replace("R$", "").replaceAll(".", "").replace(",", ".").trim();
  const n = Number(t);
  return t && isFinite(n) ? Math.round(n * 100) : null;
}
function dataSis(v) {
  if (v && typeof v === "object" && v.tipo === "dt") return v.data;
  const m = /^\s*(\d{1,2})\/(\d{1,2})\/(\d{4})/.exec(txt(v));
  return m ? `${m[3]}-${z(m[2])}-${z(m[1])}` : null;
}

/** abas: de lerPlanilha. → {linhas, ignoradas, erro} */
export function lerSiscomsoft(abas) {
  const ws = abas.find((w) => normaliza(w.nome) === "FUNCIONARIOS ATIVOS") || abas[0];
  const brutas = ws ? ws.linhas : [];
  const mapa = {};
  let inicio = null;
  for (let n = 0; n < Math.min(15, brutas.length); n++) {
    const titulos = brutas[n].map(nz);
    if (titulos.includes("CODIGO") && titulos.some((t) => COLUNAS_SIS.nome.includes(t))) {
      for (const [campo, aceitos] of Object.entries(COLUNAS_SIS)) titulos.forEach((t, i) => { if (aceitos.includes(t) && !(campo in mapa)) mapa[campo] = i; });
      inicio = n + 1;
      break;
    }
  }
  if (inicio === null) return { linhas: [], ignoradas: [], erro: "não achei o cabeçalho com “Código” e “Nome completo”" };
  const linhas = [], ignoradas = [], vistos = new Set();
  for (let k = inicio; k < brutas.length; k++) {
    const r = brutas[k], n = k + 1;
    if (r.every(vazio)) continue;
    const val = (c) => (c in mapa && mapa[c] < r.length ? r[mapa[c]] : null);
    if (normaliza(txt(val("codigo"))).startsWith("TOTAL")) break;
    const codigo = digitos(val("codigo")), nome = txt(val("nome"));
    if (!codigo || !nome) { ignoradas.push({ num: n, motivo: "sem código ou sem nome", nome }); continue; }
    if (vistos.has(codigo)) { ignoradas.push({ num: n, motivo: `código ${codigo} repetido na planilha`, nome }); continue; }
    vistos.add(codigo);
    linhas.push({ num: n, codigo, nome, apelido: txt(val("apelido")), cpf: digitos(val("cpf")), celular: digitos(val("celular")),
      endereco: txt(val("endereco")), bairro: txt(val("bairro")), cidade: txt(val("cidade")), uf: txt(val("uf")).toUpperCase(),
      cep: digitos(val("cep")), limite_vale: centavos(val("limite")), cadastro: dataSis(val("cadastro")),
      nome_escala: txt(val("nome_escala")), usuario: txt(val("usuario")).toLowerCase() });
  }
  return { linhas, ignoradas, erro: null };
}
export const eCadastroSiscomsoft = (abas) => { try { return lerSiscomsoft(abas).erro === null; } catch { return false; } };

const chave = (t) => normaliza(t || "").replace(/[^A-Z0-9 ]/g, "").trim();
function candidatosPorNome(l, existentes) {
  const nome = chave(l.nome), apelido = chave(l.apelido), tokens = nome.split(" ");
  return existentes.filter((f) => {
    const fn = chave(f.nome), ft = fn.split(" ");
    return fn === nome || (apelido && fn === apelido) || (ft.length >= 2 && ft.every((x, i) => tokens[i] === x) && tokens.length >= ft.length);
  });
}

/** Decide o que fazer com cada linha (nada é gravado). existentes: funcionários com cpf (dos dados pessoais). */
export function planejar(dados, existentes, socios, empresa = "OPA") {
  const ativos = existentes.filter((f) => !f.excluido);
  const porCodigo = Object.fromEntries(ativos.filter((f) => f.codigo_siscomsoft).map((f) => [f.codigo_siscomsoft, f]));
  const porCpf = Object.fromEntries(ativos.filter((f) => f.cpf).map((f) => [f.cpf, f]));
  const socioPorNome = Object.fromEntries(socios.map((s) => [chave(s.nome_completo || s.nome), s]));
  const usados = {}, itens = [];
  for (const l of dados.linhas) {
    const item = { linha: l, acao: "novo", com: null, mudancas: {}, motivo: "", ambiguo: null, socio: socioPorNome[chave(l.nome)] || null };
    const escala = l.nome_escala;
    const alvo = porCodigo[l.codigo];
    if (alvo) Object.assign(item, { acao: "atualizar", com: alvo, motivo: `mesmo código Siscomsoft (${l.codigo})` });
    else if (escala.includes("?")) {
      const base = chave(escala.replaceAll("?", ""));
      const cands = ativos.filter((f) => chave(f.apelido || f.nome) === base || chave(f.nome) === base);
      Object.assign(item, { acao: "novo", ambiguo: { nome_escala: escala, candidatos: cands }, motivo: `“${escala}” na escala é ambíguo — você escolhe qual dos cadastros é` });
    } else {
      let achou = null, motivo = "";
      if (escala) {
        const cands = ativos.filter((f) => chave(f.apelido) === chave(escala) || chave(f.nome) === chave(escala));
        if (cands.length === 1) { achou = cands[0]; motivo = `nome na escala “${escala}”`; }
      }
      if (!achou && l.cpf && porCpf[l.cpf]) { achou = porCpf[l.cpf]; motivo = "mesmo CPF"; }
      if (!achou) {
        const cands = candidatosPorNome(l, ativos).filter((f) => !(f.id in usados));
        if (cands.length === 1) { achou = cands[0]; motivo = `mesmo nome (“${cands[0].nome}”)`; }
        else if (cands.length > 1) Object.assign(item, { acao: "ambiguo", ambiguo: { nome_escala: "", candidatos: cands }, motivo: "mais de um cadastro com nome parecido — escolha" });
      }
      if (achou) {
        if (achou.id in usados) Object.assign(item, { acao: "ambiguo", ambiguo: { nome_escala: escala, candidatos: [achou] }, motivo: `o cadastro “${achou.nome}” já foi juntado com outra linha` });
        else Object.assign(item, { acao: "juntar", com: achou, motivo });
      }
    }
    if (item.acao === "novo" && item.socio && !item.ambiguo) Object.assign(item, { acao: "socio", motivo: `é sócio (“${item.socio.nome}”) — não entra como funcionário` });
    if (item.com) usados[item.com.id] = l.codigo;
    item.mudancas = mudancas(l, item.com, item.socio, empresa);
    if (item.acao === "atualizar" && !Object.keys(item.mudancas).length) item.acao = "sem_mudanca";
    itens.push(item);
  }
  const resumo = Object.fromEntries(["novo", "juntar", "atualizar", "sem_mudanca", "ambiguo", "socio"].map((k) => [k, itens.filter((i) => i.acao === k).length]));
  resumo.ignorado = dados.ignoradas.length;
  resumo.pendencias_escala = itens.filter((i) => i.ambiguo && i.ambiguo.nome_escala).length;
  return { itens, ignoradas: dados.ignoradas, resumo };
}

export function mudancas(l, existente, socio, empresa) {
  const novo = { nome: nomeProprio(l.nome), codigo_siscomsoft: l.codigo, cpf: l.cpf, celular: l.celular, endereco: l.endereco, bairro: l.bairro,
    cidade: l.cidade, uf: l.uf, cep: l.cep, limite_vale: l.limite_vale, empresa };
  const apelido = l.nome_escala && !l.nome_escala.includes("?") ? l.nome_escala.replaceAll("?", "").trim() : l.apelido || "";
  if (socio) novo.socio_id = socio.id;
  if (!existente) {
    Object.assign(novo, { apelido, admissao: l.cadastro, admissao_a_confirmar: !!l.cadastro, usuario_sugerido: l.usuario });
    return Object.fromEntries(Object.entries(novo).filter(([k, v]) => !vazio(v) || k === "admissao_a_confirmar"));
  }
  const m = {};
  for (const [k, v] of Object.entries(novo)) {
    if (vazio(v)) continue;
    if (k === "empresa" && existente.empresa) continue;
    if ((existente[k] ?? null) !== v) m[k] = v;
  }
  if (!existente.apelido && apelido) m.apelido = apelido;
  if (!existente.admissao && l.cadastro) Object.assign(m, { admissao: l.cadastro, admissao_a_confirmar: true });
  if (l.usuario && l.usuario !== existente.usuario_siscomsoft && l.usuario !== existente.usuario_sugerido) m.usuario_sugerido = l.usuario;
  return m;
}

export function descrever(m, existente) {
  const saida = [];
  for (const [k, v] of Object.entries(m)) {
    if (k === "admissao_a_confirmar") continue;
    const rot = ROTULO[k] || k, antes = (existente || {})[k];
    if (PESSOAIS.has(k)) saida.push(`${rot}: ${antes ? "alterado" : "preenchido"}`);
    else if (k === "limite_vale") saida.push(`${rot}: ${((antes || 0) / 100).toFixed(2)} → ${(v / 100).toFixed(2)}`.replaceAll(".", ","));
    else if (k === "admissao") saida.push(`${rot}: ${v.slice(8, 10)}/${v.slice(5, 7)}/${v.slice(0, 4)} (a confirmar)`);
    else if (k === "socio_id") saida.push("ligado ao cadastro de sócio");
    else if (antes) saida.push(`${rot}: “${antes}” → “${v}”`);
    else saida.push(`${rot}: “${v}”`);
  }
  return saida;
}
