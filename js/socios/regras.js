// Gestão Financeira dos Sócios — regras (porta de socios/regras.py, socios/config.py, web/socios_extrato.py e partes de
// web/vales.py). Valores sempre em CENTAVOS. Funções puras: os testes comparam com o Python.
import { brl, normaliza, fmtData } from "../util.js";
import { sha1 } from "../sha1.js";
import { documento, contraparte, detalhe } from "../conciliacao/extrato.js";

export const ENTRADA = "ENTRADA", SAIDA = "SAIDA";
export const ROTULO_DIRECAO = { [ENTRADA]: "Entrada na empresa", [SAIDA]: "Saída da empresa" };
export const NOTA_CONTADOR = "A classificação contábil/fiscal deve ser confirmada com o contador.";
// Consumo do sócio na loja (vale funcionário no caixa): não é dinheiro — fica fora do mapa, do dia, da ficha e do
// relatório do mês, e tem relatório próprio (“Vales na loja”).
export const TIPO_VALE = "consumo_loja";
export const NOME_TIPO_VALE = "Consumo na loja (vale)";
export const NOTA_DINHEIRO = "Somente movimentações em dinheiro. Vales da loja em relatório separado.";

/** round() do Python (empate vai para o par). */
export function pyRound(x) {
  const r = Math.round(x);
  return Math.abs(x % 1) === 0.5 ? 2 * Math.round(x / 2) : r;
}
/** str.splitlines() do Python. */
export const linhas = (t) => {
  const p = String(t ?? "").split(/\r\n|[\n\r\v\f\x1c\x1d\x1e\x85\u2028\u2029]/);
  if (p.length && p[p.length - 1] === "") p.pop();
  return p;
};

// ------------------------------------------------------------- configuração ([socios] e [tipos_movimentacao])

export function configSocios(c) {
  const s = c.socios || {};
  const lista = (v, padrao) => (Array.isArray(v) ? v : String(v ?? padrao).split(",")).map((x) => String(x).trim()).filter(Boolean);
  const cfg = {
    empresas: lista(s.empresas, "OPA"), contas: lista(s.contas, "Sicoob OPA"),
    formas: lista(s.formas, "PIX, Transferência, Dinheiro, Cheque, Outro"),
    saques: lista(s.saques_sem_identificacao, "SAQUE").map((x) => x.toUpperCase()),
    comprovante_max_mb: 10, vales_no_acerto: false, tipos: {}, erros: [],
  };
  const mb = parseInt(s.comprovante_max_mb ?? 10, 10);
  if (Number.isFinite(mb)) cfg.comprovante_max_mb = Math.max(1, mb); else cfg.erros.push("[socios] comprovante_max_mb inválido; usando 10");
  const vna = s.socios_vales_no_acerto;
  cfg.vales_no_acerto = vna === true || String(vna ?? "").trim().toLowerCase() === "sim";
  for (const [chave, valor] of Object.entries(c.tipos_movimentacao || {})) {
    const partes = Array.isArray(valor) ? valor.map((p) => String(p).trim()) : String(valor).split("|").map((p) => p.trim());
    if (partes.length !== 2 || !["entrada", "saida"].includes(partes[1].toLowerCase()) || !/^[a-z0-9_]+$/.test(chave)) {
      cfg.erros.push(`[tipos_movimentacao] linha inválida: ${chave} = ${partes.join(" | ")}`);
      continue;
    }
    cfg.tipos[chave] = { chave, nome: partes[0], direcao: partes[1].toLowerCase() === "entrada" ? ENTRADA : SAIDA };
  }
  if (!cfg.tipos[TIPO_VALE]) cfg.tipos[TIPO_VALE] = { chave: TIPO_VALE, nome: NOME_TIPO_VALE, direcao: SAIDA };
  else if (cfg.tipos[TIPO_VALE].direcao !== SAIDA) {
    cfg.erros.push(`[tipos_movimentacao] ${TIPO_VALE} tem que ser saida; usando saida`);
    cfg.tipos[TIPO_VALE].direcao = SAIDA;
  }
  cfg.tipo = (k) => cfg.tipos[k] || { chave: k, nome: `${k} (removido do config)`, direcao: SAIDA };
  cfg.tiposDa = (dir) => Object.values(cfg.tipos).filter((t) => t.direcao === dir);
  return cfg;
}

// ------------------------------------------------------------- valores

/** Valor digitado → centavos. Aqui, número inteiro é em REAIS: '5000' → R$ 5.000,00. */
export function lerReais(texto) {
  const t = String(texto || "").trim().replaceAll("R$", "").replaceAll(" ", "");
  if (!t) throw new Error("Informe o valor.");
  let c;
  if (/^\d{1,3}(\.\d{3})+$/.test(t) || /^\d+$/.test(t)) c = Number(t.replaceAll(".", "")) * 100;
  else if (/^(\d{1,3}(\.\d{3})+|\d+),\d{1,2}$/.test(t)) {
    const [inteiro, dec] = t.replaceAll(".", "").split(",");
    c = Number(inteiro) * 100 + Number(dec.padEnd(2, "0"));
  } else if (/^\d+\.\d{2}$/.test(t)) {
    const [inteiro, dec] = t.split(".");
    c = Number(inteiro) * 100 + Number(dec);
  } else throw new Error(`Valor “${texto}” não reconhecido. Use, por exemplo, 5.000,00 ou 5000.`);
  if (c <= 0) throw new Error("O valor precisa ser maior que zero.");
  if (c > 100_000_000_00) throw new Error("Valor acima de R$ 100 milhões — confira a digitação.");
  return c;
}
/** Igual a lerReais, mas devolve null em vez de erro (para mostrar “= R$ …” enquanto digita). */
export const lerReaisOuNada = (t) => { try { return lerReais(t); } catch { return null; } };

export const reais = (c) => brl(c || 0);

/** Para o mapa: 5.000,00 → '5 mil'; 1.250,00 → '1,3 mil'; 850,00 → '850'. */
export function reaisCompacto(c) {
  const a = Math.abs(c);
  const umaCasa = (decimos) => { const i = Math.floor(decimos / 10), d = decimos % 10; return d ? `${i},${d}` : String(i); };
  if (a >= 100_000_000) return umaCasa(Math.floor((a + 5_000_000) / 10_000_000)) + " mi";
  if (a >= 100_000) return umaCasa(Math.floor((a + 5_000) / 10_000)) + " mil";
  return a % 100 === 0 ? String(a / 100) : `${Math.floor(a / 100)},${String(a % 100).padStart(2, "0")}`;
}

/** participação em centésimos de % (2500) → '25,00%' */
export const pct = (bp) => `${(bp / 100).toFixed(2)}%`.replace(".", ",");

export function lerPct(texto) {
  const t = String(texto || "").trim().replaceAll("%", "").replaceAll(" ", "").replaceAll(",", ".");
  if (!/^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/.test(t)) throw new Error("Participação inválida (ex.: 25 ou 33,33).");
  const v = pyRound(Number(t) * 100);
  if (!(v >= 0 && v <= 10000)) throw new Error("Participação deve estar entre 0% e 100%.");
  return v;
}

// ------------------------------------------------------------- saldos

export const sinal = (m) => (m.direcao === ENTRADA ? m.valor : -m.valor);

export function totaisPorSocio(movs, socios) {
  const t = new Map(socios.map((s) => [s.id, { entradas: 0, saidas: 0, qtd: 0 }]));
  for (const m of movs) {
    if (!t.has(m.socio_id)) t.set(m.socio_id, { entradas: 0, saidas: 0, qtd: 0 });
    const x = t.get(m.socio_id);
    x[m.direcao === ENTRADA ? "entradas" : "saidas"] += m.valor;
    x.qtd += 1;
  }
  for (const x of t.values()) x.liquido = x.entradas - x.saidas;
  return Object.fromEntries(t);
}

/** Acerto entre sócios: a retirada líquida total é dividida conforme a participação %. diferença positiva = retirou
 * ACIMA do proporcional (deve aos demais); negativa = ABAIXO (tem a receber). A soma das diferenças dá zero. */
export function acerto(movs, socios) {
  const tot = totaisPorSocio(movs, socios);
  const comPart = socios.filter((s) => s.participacao > 0);
  const somaPart = comPart.reduce((a, s) => a + s.participacao, 0);
  const retiradaTotal = socios.reduce((a, s) => a + tot[s.id].saidas - tot[s.id].entradas, 0);
  const ls = socios.map((s) => {
    const ret = tot[s.id].saidas - tot[s.id].entradas;
    const prop = somaPart ? pyRound((retiradaTotal * s.participacao) / somaPart) : 0;
    return { socio: s, retirada_liquida: ret, proporcional: prop, diferenca: ret - prop, ...tot[s.id] };
  });
  const resto = ls.reduce((a, l) => a + l.diferenca, 0);
  if (resto && ls.length && somaPart) {
    let maior = null;
    for (const l of ls) if (l.socio.participacao > 0 && (!maior || l.socio.participacao > maior.socio.participacao)) maior = l;
    maior.proporcional += resto;
    maior.diferenca -= resto;
  }
  return { linhas: ls, retirada_total: retiradaTotal, soma_participacao: somaPart, participacao_ok: somaPart === 10000 };
}

/** Linha do tempo com saldo acumulado (entradas − saídas), do mais antigo para o mais novo. */
export function extratoDoSocio(movs, saldoInicial = 0) {
  let saldo = saldoInicial;
  return [...movs].sort((a, b) => (a.data < b.data ? -1 : a.data > b.data ? 1 : a.id - b.id))
    .map((m) => { saldo += sinal(m); return { ...m, saldo }; });
}

/** {socio_id: {dia: {entradas, saidas, movs}}} */
export function mapaDoMes(movs) {
  const r = {};
  for (const x of movs) {
    const cel = ((r[x.socio_id] ||= {})[x.data] ||= { entradas: 0, saidas: 0, movs: [] });
    cel[x.direcao === ENTRADA ? "entradas" : "saidas"] += x.valor;
    cel.movs.push(x);
  }
  return r;
}

/** {socio_id: {tipo: {qtd, valor, direcao}}} (na ordem em que aparecem) */
export function porSocioETipo(movs) {
  const r = new Map();
  for (const m of movs) {
    if (!r.has(m.socio_id)) r.set(m.socio_id, new Map());
    const g = r.get(m.socio_id);
    if (!g.has(m.tipo)) g.set(m.tipo, { qtd: 0, valor: 0, direcao: m.direcao });
    const x = g.get(m.tipo);
    x.qtd += 1;
    x.valor += m.valor;
  }
  return r;
}

const ordTipo = (a, b) => (a.direcao !== ENTRADA) - (b.direcao !== ENTRADA) || (a.tipo.nome < b.tipo.nome ? -1 : a.tipo.nome > b.tipo.nome ? 1 : 0);

/** Dados do relatório do mês (porta de _relatorio_dados): movs já sem os vales. */
export function relatorioDados(movs, socios, cfg) {
  const por = porSocioETipo(movs);
  const tot = totaisPorSocio(movs, socios);
  const grupos = [];
  for (const s of socios) {
    if (!tot[s.id].qtd) continue;
    const tipos = [...por.get(s.id).entries()].map(([k, v]) => ({ tipo: cfg.tipo(k), ...v })).sort(ordTipo);
    grupos.push({ socio: s, tipos, tot: tot[s.id], movs: movs.filter((m) => m.socio_id === s.id) });
  }
  const pt = new Map();
  for (const m of movs) {
    if (!pt.has(m.tipo)) pt.set(m.tipo, { tipo: cfg.tipo(m.tipo), qtd: 0, valor: 0, direcao: m.direcao, por_socio: {} });
    const x = pt.get(m.tipo);
    x.qtd += 1;
    x.valor += m.valor;
    x.por_socio[m.socio_id] = (x.por_socio[m.socio_id] || 0) + m.valor;
  }
  const vals = Object.values(tot);
  return { grupos, por_tipo: [...pt.values()].sort(ordTipo), movs,
    entradas: vals.reduce((a, t) => a + t.entradas, 0), saidas: vals.reduce((a, t) => a + t.saidas, 0) };
}

// ------------------------------------------------------------- extrato do banco (mesmos PDFs da conciliação)

/** Lançamentos lidos pelo leitor da conciliação → itens com chave estável (iguais no mesmo dia ganham 1º, 2º…). */
export function itensDoExtrato(lancamentos) {
  const vistos = new Map();
  return lancamentos.map((l) => {
    const base = `${l.data}|${l.natureza}|${l.valor}|${normaliza(l.historico)}|${documento(l)}`;
    vistos.set(base, (vistos.get(base) || 0) + 1);
    return { chave: sha1(`${base}|${vistos.get(base)}`).slice(0, 24), data: l.data, historico: l.historico, valor: l.valor,
      direcao: l.natureza === "C" ? ENTRADA : SAIDA, contraparte: contraparte(l), detalhe: detalhe(l), documento: documento(l), arquivo: l.arquivo };
  });
}
/** Completa um item guardado com a busca e a descrição. */
export const completarItem = (it) => ({ ...it, busca: normaliza(`${it.historico} ${it.detalhe}`),
  descricao: `${fmtData(it.data)} ${it.historico} R$ ${reais(it.valor)}` + (it.contraparte ? ` (${it.contraparte})` : "") });

export function formaSugerida(historico, formas) {
  const h = normaliza(historico);
  for (const [texto, forma] of [["SAQUE", "Dinheiro"], ["PIX", "PIX"], ["TRANSF", "Transferência"], ["TED", "Transferência"], ["DOC", "Transferência"], ["CHEQUE", "Cheque"]]) {
    if (h.includes(texto) && formas.includes(forma)) return forma;
  }
  return formas.includes("Outro") ? "Outro" : formas[0] || "";
}

const nomesDoSocio = (s) => linhas(s.nomes_banco).filter((n) => n.trim()).map(normaliza);

/** Classifica os lançamentos do extrato: pendentes de sócio, saques sem identificação e já tratados.
 * lidos = {itens (completos), dias, arquivos}; vinculadas = {chave: mov_id}; descartadas = Set(chave). */
export function analisar(socios, vinculadas, descartadas, lidos, cfg) {
  const nomes = socios.filter((s) => s.ativo).flatMap((s) => nomesDoSocio(s).map((n) => [s, n]));
  const pendentes = [], saques = [], vinculados = [];
  const eSaque = (it) => cfg.saques.some((x) => normaliza(it.historico).includes(x));
  for (const it of lidos.itens) {
    const achados = new Map();
    for (const [s, n] of nomes) if (n && it.busca.includes(n)) achados.set(s.id, s);
    const item = { ...it, socios: [...achados.values()], socio_id: achados.size === 1 ? [...achados.keys()][0] : null,
      forma_sugerida: formaSugerida(it.historico, cfg.formas) };
    if (it.chave in vinculadas) {
      if (achados.size || eSaque(it)) vinculados.push({ ...item, mov_id: vinculadas[it.chave] });
      continue;
    }
    if (descartadas.has(it.chave)) continue;
    if (achados.size) pendentes.push(item);
    else if (it.direcao === SAIDA && eSaque(it)) saques.push(item);
  }
  return { pendentes, saques, vinculados, dias: lidos.dias, arquivos: lidos.arquivos,
    sem_nome: socios.filter((s) => s.ativo && !String(s.nomes_banco || "").trim()) };
}

/** Lançamento do extrato pela chave, com a forma e o sócio sugeridos (porta de lancamento_por_chave). */
export function lancamentoPorChave(itens, chave, socios, cfg) {
  const it = itens.find((x) => x.chave === chave);
  if (!it) return null;
  const ids = new Set(socios.filter((s) => s.ativo).filter((s) => nomesDoSocio(s).some((n) => it.busca.includes(n))).map((s) => s.id));
  return { ...it, forma_sugerida: formaSugerida(it.historico, cfg.formas), socio_id: ids.size === 1 ? [...ids][0] : null };
}

// ------------------------------------------------------------- vales de sócio (Fechamento de Caixa)

export const chaveVale = (v) => "vale:" + sha1(`${v.data}|${v.documento}|${v.valor}`).slice(0, 20);

/** 'NFCE57061.11' → '57061' (número da NFC-e); outro formato volta como veio. */
export function cupom(doc) {
  const m = /^\s*NFC-?E\s*(\d+)/i.exec(doc || "");
  return m ? m[1] : doc || "";
}
export const motivoVale = (doc, operadora, data, hora) =>
  `Vale na loja — cupom ${cupom(doc)}, caixa ${operadora}, ${data.slice(8, 10)}/${data.slice(5, 7)} ${(hora || "").slice(0, 5)}`.trimEnd();
export const descricaoVale = (data, doc, cliente, operadora, valor) =>
  `${fmtData(data)} Vale funcionário ${doc} — ${cliente} (caixa ${operadora}) R$ ${reais(valor)}`;

/** Vale de sócio guardado → lançamento a vincular (porta de origem_por_chave, parte do vale). */
export function origemDoVale(p, cfg) {
  return { chave: p._id || p.chave, origem: "vale", data: p.data, valor: p.valor, direcao: SAIDA,
    historico: `Vale funcionário ${p.documento}`, contraparte: p.cliente_nome,
    detalhe: `caixa ${p.operadora} · relatório ${p.relatorio}`, forma_sugerida: cfg.formas.includes("Outro") ? "Outro" : cfg.formas[0] || "",
    socio_id: p.socio_id, tipo_sugerido: TIPO_VALE, descricao: descricaoVale(p.data, p.documento, p.cliente_nome, p.operadora, p.valor) };
}

/** Vales na loja do mês, por sócio (porta de _vales_dados). movs = movimentações consumo_loja do mês. */
export function valesDados(movs, socios, pend) {
  const grupos = [];
  for (const s of socios) {
    const itens = movs.filter((m) => m.socio_id === s.id).map((m) => {
      const p = pend[m.extrato_chave || ""];
      return { mid: m.id, data: m.data, valor: m.valor, motivo: m.motivo, hora: ((p && p.hora) || "").slice(0, 5),
        operadora: p ? p.operadora : "", cupom: p ? cupom(p.documento) : "", registrado_por: m.registrado_por };
    });
    if (itens.length) {
      itens.sort((a, b) => (a.data + "|" + a.hora < b.data + "|" + b.hora ? -1 : a.data + "|" + a.hora > b.data + "|" + b.hora ? 1 : a.mid - b.mid));
      grupos.push({ socio: s, itens, total: itens.reduce((x, i) => x + i.valor, 0) });
    }
  }
  return { grupos, total: grupos.reduce((x, g) => x + g.total, 0), qtd: grupos.reduce((x, g) => x + g.itens.length, 0) };
}

// ------------------------------------------------------------- validação da movimentação (porta de _dados_mov)

/** form: valores do formulário; socio: cadastro escolhido (ou null). Devolve [dados, erros]. */
export function validarMov(form, cfg, socio, existente = null) {
  const erros = [];
  const d = Object.fromEntries(["direcao", "tipo", "forma", "empresa", "conta", "motivo"].map((k) => [k, String(form[k] || "").trim()]));
  const dt = String(form.data || "").trim();
  d.data = /^\d{4}-\d{2}-\d{2}$/.test(dt) && !Number.isNaN(Date.parse(dt + "T00:00:00Z")) && new Date(dt + "T00:00:00Z").toISOString().slice(0, 10) === dt ? dt : null;
  if (!d.data) erros.push("Data inválida.");
  d.socio_id = parseInt(form.socio_id || 0, 10) || 0;
  if (!socio || (!socio.ativo && !(existente && existente.socio_id === d.socio_id))) erros.push("Escolha o sócio.");
  if (![ENTRADA, SAIDA].includes(d.direcao)) erros.push("Escolha se é ENTRADA na empresa ou SAÍDA da empresa.");
  const tipo = cfg.tipos[d.tipo];
  if (!tipo) erros.push("Escolha o tipo.");
  else if ([ENTRADA, SAIDA].includes(d.direcao) && tipo.direcao !== d.direcao) erros.push(`O tipo “${tipo.nome}” é de ${ROTULO_DIRECAO[tipo.direcao].toLowerCase()} — confira a direção.`);
  try { d.valor = lerReais(form.valor); } catch (e) { erros.push(e.message); d.valor = null; }
  for (const [campo, lista, rotulo] of [["forma", cfg.formas, "a forma"], ["empresa", cfg.empresas, "a empresa"], ["conta", cfg.contas, "a conta"]]) {
    if (d.tipo === TIPO_VALE && (campo === "forma" || campo === "conta") && !d[campo]) continue;
    if (!lista.includes(d[campo]) && !(existente && existente[campo] === d[campo] && d[campo])) erros.push(`Escolha ${rotulo}.`);
  }
  if (d.motivo.length < 3) erros.push("O MOTIVO é obrigatório (para que foi o dinheiro).");
  return [d, erros];
}

/** Cadastro do sócio (porta de _dados_socio). */
export function validarSocio(form) {
  const erros = [];
  const d = { nome: String(form.nome || "").trim(), nome_completo: String(form.nome_completo || "").trim(),
    participacao_provisoria: !!form.participacao_provisoria, ativo: !!form.ativo };
  const ls = linhas(form.nomes_banco || "").map((x) => x.split(/\s+/).filter(Boolean).join(" "));
  d.nomes_banco = [...new Set(ls.filter(Boolean))].join("\n");
  if (!d.nome) erros.push("Nome é obrigatório.");
  try { d.participacao = lerPct(form.participacao ?? "0"); } catch (e) { erros.push(e.message); }
  return [d, erros];
}
