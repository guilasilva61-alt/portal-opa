// Fechamento de caixa: vendas por operadora × comprovantes digitados. Porta fiel de concilia/caixa.py.
// Valores sempre em CENTAVOS (inteiros).
import { normaliza, brl, CREDITO, DEBITO, PIX } from "../util.js";
import { sha1 } from "../sha1.js";

export const VALE = "VALE", SANGRIA = "SANGRIA", DINHEIRO = "DINHEIRO";
export const CARTEIRAS = [CREDITO, DEBITO, PIX, VALE, SANGRIA];
export const CARTEIRAS_DIGITACAO = [...CARTEIRAS, DINHEIRO];
export const TIPOS_VALE_PADRAO = new Set(["VALE FUNCIONARIO"]);
export const TIPOS_DINHEIRO = new Set(["DINHEIRO"]);

export const OK = "OK", CARTEIRA_TROCADA = "CARTEIRA TROCADA", VALOR_DIVERGENTE = "VALOR DIVERGENTE";
export const JUNCAO = "POSSÍVEL JUNÇÃO", DIVISAO = "POSSÍVEL DIVISÃO";
export const SEM_COMPROVANTE = "SEM COMPROVANTE", COMPROVANTE_SEM_VENDA = "COMPROVANTE SEM VENDA";
export const SUGESTOES = [CARTEIRA_TROCADA, VALOR_DIVERGENTE, JUNCAO, DIVISAO];
export const ERROS = [SEM_COMPROVANTE, COMPROVANTE_SEM_VENDA];

export const reais = (c) => brl(c);
const cmp = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
const cmpTupla = (x, y) => { for (let i = 0; i < x.length; i++) { const r = cmp(x[i], y[i]); if (r) return r; } return 0; };
const ordenar = (lst, chave) => [...lst].sort((a, b) => cmpTupla(chave(a), chave(b)));
const soNumeros = (t) => /^\d+$/.test(t);

// ------------------------------------------------------------- operadoras

export function operadoras(pagamentos, data = null) {
  const pags = {}, vendas = {};
  for (const p of pagamentos) {
    if (data === null || p.data_venda === data) {
      pags[p.usuario] = (pags[p.usuario] || 0) + 1;
      (vendas[p.usuario] ||= new Set()).add(p.nf);
    }
  }
  return ordenar(Object.entries(pags).map(([usuario, n]) => ({ usuario, pagamentos: n, vendas: vendas[usuario].size })),
    (o) => [-o.pagamentos, o.usuario]);
}

// ------------------------------------------------------------- usuário compartilhado: recorte por caixa e horário

export const SALTO_SERIE = 50;

export function serieTxt(nf) {
  const t = String(nf);
  return t.length > 3 ? t.slice(0, -3) + "xxx" : t;
}

export class Recorte {
  constructor({ nf_ini = null, nf_fim = null, hora_ini = "", hora_fim = "" } = {}) {
    Object.assign(this, { nf_ini, nf_fim, hora_ini, hora_fim });
  }
  get vazio() { return this.nf_ini === null && this.nf_fim === null && !this.hora_ini && !this.hora_fim; }
  contem(p) {
    if (this.nf_ini !== null || this.nf_fim !== null) {
      if (!soNumeros(p.nf)) return false;
      const n = Number(p.nf);
      if ((this.nf_ini !== null && n < this.nf_ini) || (this.nf_fim !== null && n > this.nf_fim)) return false;
    }
    return this.contemHora(p.hora);
  }
  contemHora(hora) {
    const h = (hora || "").slice(0, 5);
    return !((this.hora_ini && h < this.hora_ini) || (this.hora_fim && h > this.hora_fim));
  }
  descricao() {
    const partes = [];
    if (this.nf_ini !== null || this.nf_fim !== null) {
      partes.push(`caixa da série ${serieTxt(this.nf_ini ?? this.nf_fim)} (NF ${this.nf_ini ?? "…"}–${this.nf_fim ?? "…"})`);
    }
    if (this.hora_ini || this.hora_fim) partes.push(`das ${this.hora_ini || "00:00"} às ${this.hora_fim || "23:59"}`);
    return partes.join(" · ") || "todas as vendas do dia";
  }
}

export const pagamentosDoUsuario = (pagamentos, usuario, data, recorte = null) =>
  pagamentos.filter((p) => p.usuario === usuario && p.data_venda === data && (!recorte || recorte.contem(p)));

export function vendas(pagamentos) {
  const v = {};
  for (const p of pagamentos) {
    const x = (v[p.nf] ||= { nf: p.nf, hora: p.hora, valor: 0, pagamentos: 0 });
    x.valor += p.valor;
    x.pagamentos += 1;
  }
  return v;
}

export function seriesDoDia(pagamentos, usuario, data) {
  const vs = vendas(pagamentosDoUsuario(pagamentos, usuario, data));
  const nums = ordenar(Object.values(vs).filter((x) => soNumeros(x.nf)).map((x) => [Number(x.nf), x.hora]), (t) => t);
  const series = [];
  let atual = [];
  for (const [n, h] of nums) {
    if (atual.length && n - atual[atual.length - 1][0] > SALTO_SERIE) { series.push(atual); atual = []; }
    atual.push([n, h]);
  }
  if (atual.length) series.push(atual);
  return series.map((s) => {
    const horas = s.map(([, h]) => h).sort();
    const ini = s[0][0], fim = s[s.length - 1][0];
    return { ini, fim, vendas: s.length, serie: serieTxt(ini), hora_ini: horas[0].slice(0, 5), hora_fim: horas[horas.length - 1].slice(0, 5),
      rotulo: `Caixa da série ${serieTxt(ini)} — NF ${ini} a ${fim}, ${s.length} venda(s), das ${horas[0].slice(0, 5)} às ${horas[horas.length - 1].slice(0, 5)}` };
  });
}

export const datasDoRelatorio = (pagamentos) => [...new Set(pagamentos.map((p) => p.data_venda))].sort();

// ------------------------------------------------------------- itens do sistema

export function carteiraDoPagamento(p, tiposVale = TIPOS_VALE_PADRAO) {
  if ([CREDITO, DEBITO, PIX].includes(p.grupo)) return p.grupo;
  if (tiposVale.has(normaliza(p.tipo))) return VALE;
  return null;
}

export function chaveSangria(s, n = 1) {
  const base = `${s.data}|${s.hora}|${s.valor}|${s.usuario_codigo}|${normaliza(s.observacao)}|${n}`;
  return sha1(base).slice(0, 20);
}

export function sangriasComChave(sangrias) {
  const vistos = {};
  return sangrias.map((s) => {
    const k = [s.data, s.hora, s.valor, s.usuario_codigo, s.observacao].join("\u0000");
    vistos[k] = (vistos[k] || 0) + 1;
    return { ...s, chave: chaveSangria(s, vistos[k]), centavos: s.valor };
  });
}

export function itensSistema(pagamentos, usuario, data, tiposVale = TIPOS_VALE_PADRAO, sangrias = null) {
  const itens = [];
  for (const p of ordenar(pagamentos, (p) => [p.hora, p.nf, p.documento])) {
    if (p.usuario === usuario && p.data_venda === data) {
      const cart = carteiraDoPagamento(p, tiposVale);
      if (cart) itens.push({ id: `${p.nf}|${p.documento}`, carteira: cart, valor: p.valor, nf: p.nf, documento: p.documento, hora: p.hora, tipo: p.tipo });
    }
  }
  for (const s of ordenar(sangrias || [], (s) => [s.hora])) {
    if (s.data === data) {
      itens.push({ id: `SANGRIA|${s.chave}`, carteira: SANGRIA, valor: s.centavos, nf: "",
        documento: `Sangria — ${s.observacao || "sem observação"}`, hora: s.hora, tipo: "Sangria" });
    }
  }
  return itens;
}

export function valoresPorColuna(pagamentos, tiposVale = TIPOS_VALE_PADRAO) {
  const v = { credito: 0, debito: 0, pix: 0, dinheiro: 0, vale: 0, outros: 0 };
  const chave = { [CREDITO]: "credito", [DEBITO]: "debito", [PIX]: "pix", [VALE]: "vale" };
  for (const p of pagamentos) {
    const cart = carteiraDoPagamento(p, tiposVale);
    if (cart in chave) v[chave[cart]] += p.valor;
    else if (TIPOS_DINHEIRO.has(normaliza(p.tipo))) v.dinheiro += p.valor;
    else v.outros += p.valor;
  }
  return v;
}

export function totaisSistema(pagamentos, usuario, data, tiposVale = TIPOS_VALE_PADRAO) {
  const cart = Object.fromEntries(CARTEIRAS.map((c) => [c, { qtd: 0, valor: 0 }]));
  const dinheiro = { qtd: 0, valor: 0 };
  const fora = {};
  for (const p of pagamentos) {
    if (p.usuario !== usuario || p.data_venda !== data) continue;
    const c = carteiraDoPagamento(p, tiposVale);
    const alvo = c ? cart[c] : (TIPOS_DINHEIRO.has(normaliza(p.tipo)) ? dinheiro : (fora[p.tipo] ||= { qtd: 0, valor: 0 }));
    alvo.qtd += 1;
    alvo.valor += p.valor;
  }
  const foraOrd = Object.fromEntries(Object.keys(fora).sort(cmp).map((k) => [k, fora[k]]));
  return { carteiras: cart, dinheiro, fora_do_banco: foraOrd };
}

// ------------------------------------------------------------- vales

const MINUSCULAS = new Set(["da", "de", "do", "das", "dos", "e"]);

export function nomeProprio(texto) {
  return texto.toLowerCase().split(/\s+/).filter(Boolean).map((w, i) => {
    if (i && MINUSCULAS.has(w)) return w;
    if (w.startsWith("(")) return "(" + w.slice(1, 2).toUpperCase() + w.slice(2);
    return w.slice(0, 1).toUpperCase() + w.slice(1);
  }).join(" ");
}

export function separarCliente(texto) {
  const t = String(texto || "").split(/\s+/).filter(Boolean).join(" ");
  const m = /^(\d+)\s*-\s*(.*)$/.exec(t);
  const [codigo, resto] = m ? [m[1], m[2]] : ["", t];
  let nome = resto.replace(/-+$/, "").trim();
  for (let i = 0; i < resto.length; i++) {
    if (resto[i] === "-" && resto.slice(0, i).trim() && resto.slice(0, i).trim() === resto.slice(i + 1).trim()) {
      nome = resto.slice(0, i).trim();
      break;
    }
  }
  const comp = /\(([^)]*)\)\s*$/.exec(nome);
  const base = comp ? nome.slice(0, comp.index).trim() : nome;
  return { codigo, nome: base, complemento: comp ? comp[1].trim() : "", exibicao: nomeProprio(nome), chave_nome: normaliza(base) };
}

export function valesDoDia(pagamentos, data, usuario = null, tiposVale = TIPOS_VALE_PADRAO) {
  return ordenar(pagamentos, (p) => [p.data_venda, p.hora, p.nf])
    .filter((p) => (data === null || p.data_venda === data) && (usuario === null || p.usuario === usuario) && tiposVale.has(normaliza(p.tipo)))
    .map((p) => ({ documento: p.documento, nf: p.nf, hora: p.hora, data: p.data_venda, valor: p.valor,
      operadora: p.usuario, cliente: separarCliente(p.cliente) }));
}

// ------------------------------------------------------------- dinheiro (contagem da gaveta)

export const CEDULAS = [20000, 10000, 5000, 2000, 1000, 500, 200];
export const MOEDAS = [100, 50, 25, 10, 5];
export const CONFERE = "CONFERE", SOBRA = "SOBRA", FALTA = "FALTA";

export const totalContagem = (qtds) => Object.entries(qtds).reduce((s, [v, q]) => s + Number(v) * Number(q), 0);

export function conferirDinheiro(contado, esperado, tolerancia = 0) {
  const dif = contado - esperado;
  if (Math.abs(dif) <= tolerancia) return [CONFERE, dif];
  return [dif > 0 ? SOBRA : FALTA, dif];
}

export function conferirDinheiroVendas(lancado, sangrias, troco, vendido, tolerancia = 0) {
  const total = lancado + sangrias - troco;
  const [situacao, diferenca] = conferirDinheiro(total, vendido, tolerancia);
  return { total_conferido: total, situacao, diferenca };
}

// ------------------------------------------------------------- digitação

/** Valor digitado → centavos. "54,58" → 5458; "5458" → 5458; "1.234,56" → 123456. Erro em português. */
export function lerValor(texto) {
  const t = (texto || "").trim().replace(/R\$/g, "").replace(/ /g, "");
  if (!t) throw new Error("Digite um valor.");
  let c;
  if (/^\d+$/.test(t)) c = Number(t);
  else if (/^(?:\d{1,3}(\.\d{3})*,\d{1,2}|\d+,\d{1,2})$/.test(t)) {
    const [inteiro, dec] = t.replace(/\./g, "").split(",");
    c = Number(inteiro) * 100 + Number(dec.padEnd(2, "0"));
  } else if (/^\d+\.\d{2}$/.test(t)) {
    const [inteiro, dec] = t.split(".");
    c = Number(inteiro) * 100 + Number(dec);
  } else throw new Error(`Valor “${texto}” não reconhecido. Use 54,58 ou só os números 5458.`);
  if (c <= 0) throw new Error("O valor precisa ser maior que zero.");
  if (c > 10_000_000) throw new Error("Valor acima de R$ 100.000,00 — confira a digitação.");
  return c;
}

// ------------------------------------------------------------- conferência

export const regrasPadrao = () => ({ tolerancia_centavos: 100, digitos_trocados: true, juncao_divisao: true });
export const regrasDoConfig = (cfg) => ({ tolerancia_centavos: cfg.caixa.tolerancia_valor,
  digitos_trocados: cfg.caixa.digitos_trocados, juncao_divisao: cfg.caixa.juncao_divisao });
export const tiposValeDoConfig = (cfg) => (cfg.tiposVale.size ? cfg.tiposVale : TIPOS_VALE_PADRAO);

export function chaveOcorrencia(oc) {
  return [oc.tipo, oc.sistema.map((i) => i.id).sort(cmp).join(","),
    ordenar(oc.comprovantes, (c) => [c.id]).map((c) => String(c.id)).join(",")].join("|");
}
export const classeOcorrencia = (oc) => (oc.tipo === OK ? "ok" : SUGESTOES.includes(oc.tipo) ? "sugestao" : "erro");
export const valorSistema = (oc) => oc.sistema.reduce((s, i) => s + i.valor, 0);
export const valorComprovantes = (oc) => oc.comprovantes.reduce((s, c) => s + c.valor, 0);
export const carteiraOcorrencia = (oc) => (oc.comprovantes.length ? oc.comprovantes[0].carteira : oc.sistema[0].carteira);
const ocorrencia = (tipo, sistema = [], comprovantes = [], mensagem = "") => ({ tipo, sistema, comprovantes, mensagem });

export function digitosParecidos(a, b) {
  const sa = String(a), sb = String(b);
  if (sa.length !== sb.length || sa === sb) return false;
  const dif = [];
  for (let i = 0; i < sa.length; i++) if (sa[i] !== sb[i]) dif.push(i);
  if (dif.length === 1) return true;
  return dif.length === 2 && sa[dif[0]] === sb[dif[1]] && sa[dif[1]] === sb[dif[0]];
}

/** Comprovantes × sistema. 'rejeitadas' = chaves de sugestões que o conferente rejeitou. */
export function conferir(sistema, comprovantes, regras = null, rejeitadas = new Set()) {
  regras = regras || regrasPadrao();
  const ocorrencias = [];
  const sobraS = ordenar(sistema, (i) => [i.hora, i.nf, i.documento]);
  const sobraC = ordenar(comprovantes, (c) => [c.ordem]);
  const aceita = (oc) => !rejeitadas.has(chaveOcorrencia(oc));
  const tira = (itensS, itensC) => {
    for (const i of itensS) sobraS.splice(sobraS.indexOf(i), 1);
    for (const c of itensC) sobraC.splice(sobraC.indexOf(c), 1);
  };

  // 1) bate: mesma carteira e mesmo valor
  for (const c of [...sobraC]) {
    const par = sobraS.find((i) => i.carteira === c.carteira && i.valor === c.valor);
    if (par) { tira([par], [c]); ocorrencias.push(ocorrencia(OK, [par], [c])); }
  }
  // 2) carteira trocada
  for (const c of [...sobraC]) {
    for (const i of sobraS) {
      if (i.carteira !== c.carteira && i.valor === c.valor) {
        const oc = ocorrencia(CARTEIRA_TROCADA, [i], [c], `comprovante ${c.carteira}, sistema ${i.carteira}`);
        if (aceita(oc)) { tira([i], [c]); ocorrencias.push(oc); break; }
      }
    }
  }
  // 3) diferença pequena
  divergentes(sobraS, sobraC, regras, aceita, tira, ocorrencias, false);
  // 4) junção / divisão
  if (regras.juncao_divisao) {
    const posicao = new Map(ordenar(comprovantes, (c) => [c.ordem]).map((c, n) => [c.id, n]));
    for (const i of [...sobraS]) {
      const seq = sequenciaQueSoma(sobraC, posicao, i);
      if (seq) {
        const oc = ocorrencia(DIVISAO, [i], seq, `venda ${reais(i.valor)} = soma de ${seq.length} comprovantes digitados em sequência (${seq.map((c) => reais(c.valor)).join(" + ")})`);
        if (aceita(oc)) { tira([i], seq); ocorrencias.push(oc); }
      }
    }
    for (const c of [...sobraC]) {
      const par = parQueSoma(sobraS.filter((i) => i.carteira === c.carteira), c.valor, (i) => i.valor);
      if (par) {
        const oc = ocorrencia(JUNCAO, [...par], [c], `comprovante ${reais(c.valor)} = soma de 2 vendas (${reais(par[0].valor)} + ${reais(par[1].valor)})`);
        if (aceita(oc)) { tira(par, [c]); ocorrencias.push(oc); }
      }
    }
    for (const i of [...sobraS]) {
      const par = parQueSoma(sobraC.filter((c) => c.carteira === i.carteira), i.valor, (c) => c.valor);
      if (par) {
        const oc = ocorrencia(DIVISAO, [i], [...par], `venda ${reais(i.valor)} = soma de 2 comprovantes (${reais(par[0].valor)} + ${reais(par[1].valor)})`);
        if (aceita(oc)) { tira([i], par); ocorrencias.push(oc); }
      }
    }
  }
  // 4c) erro de dígito
  if (regras.digitos_trocados) divergentes(sobraS, sobraC, regras, aceita, tira, ocorrencias, true);
  // 5) sobras
  for (const i of sobraS) ocorrencias.push(ocorrencia(SEM_COMPROVANTE, [i], [], `documento ${i.documento}, ${i.hora}, ${reais(i.valor)}`));
  for (const c of sobraC) ocorrencias.push(ocorrencia(COMPROVANTE_SEM_VENDA, [], [c], `${c.carteira} ${reais(c.valor)}`));
  return ocorrencias;
}

function divergentes(sobraS, sobraC, regras, aceita, tira, ocorrencias, porDigito) {
  const candidatos = [];
  for (const c of sobraC) {
    for (const i of sobraS) {
      if (i.carteira !== c.carteira) continue;
      const dif = Math.abs(i.valor - c.valor);
      const entra = porDigito ? digitosParecidos(i.valor, c.valor) && dif > regras.tolerancia_centavos : dif <= regras.tolerancia_centavos;
      if (entra) candidatos.push([dif, c.ordem, i.hora, c, i]);
    }
  }
  // sorted() do Python é estável: empate nas 3 primeiras chaves mantém a ordem de inserção
  candidatos.sort((x, y) => cmpTupla(x.slice(0, 3), y.slice(0, 3)));
  for (const [, , , c, i] of candidatos) {
    if (sobraC.includes(c) && sobraS.includes(i)) {
      const motivo = porDigito ? "possível erro de dígito" : `diferença de ${reais(c.valor - i.valor)}`;
      const oc = ocorrencia(VALOR_DIVERGENTE, [i], [c], `comprovante ${reais(c.valor)}, sistema ${reais(i.valor)} — ${motivo}`);
      if (aceita(oc)) { tira([i], [c]); ocorrencias.push(oc); }
    }
  }
}

export const SEQUENCIA_MIN = 3, SEQUENCIA_MAX = 5;

function sequenciaQueSoma(sobraC, posicao, item) {
  const sobra = new Map(sobraC.map((c) => [posicao.get(c.id), c]));
  const inicios = [...sobra.keys()].sort((a, b) => a - b);
  for (let tam = SEQUENCIA_MIN; tam <= SEQUENCIA_MAX; tam++) {
    for (const ini of inicios) {
      const seq = Array.from({ length: tam }, (_, k) => sobra.get(ini + k));
      if (seq.every((c) => c && c.carteira === item.carteira) && seq.reduce((s, c) => s + c.valor, 0) === item.valor) return seq;
    }
  }
  return null;
}

function parQueSoma(itens, alvo, valor) {
  const vistos = new Map();
  for (const it of itens) {
    const falta = alvo - valor(it);
    if (vistos.has(falta)) return [vistos.get(falta), it];
    if (!vistos.has(valor(it))) vistos.set(valor(it), it);
  }
  return null;
}

export function resumoCarteiras(sistema, comprovantes) {
  const r = {};
  for (const cart of CARTEIRAS) {
    const s = sistema.filter((i) => i.carteira === cart).map((i) => i.valor);
    const c = comprovantes.filter((x) => x.carteira === cart).map((x) => x.valor);
    const soma = (l) => l.reduce((a, b) => a + b, 0);
    r[cart] = { qtd_sistema: s.length, valor_sistema: soma(s), qtd_comprovantes: c.length, valor_comprovantes: soma(c), diferenca: soma(c) - soma(s) };
  }
  return r;
}

// ------------------------------------------------------------- mover para outro caixa: prévia

export const CARTEIRAS_1A1_VENDAS = [CREDITO, DEBITO, PIX, VALE];

export function batemPorCarteira(comprovantes, itens) {
  const livres = {};
  for (const i of itens) livres[i.carteira + "|" + i.valor] = (livres[i.carteira + "|" + i.valor] || 0) + 1;
  const saida = Object.fromEntries(CARTEIRAS_1A1_VENDAS.map((c) => [c, { comprovantes: 0, batem: 0 }]));
  for (const c of comprovantes) {
    if (!(c.carteira in saida)) continue;
    saida[c.carteira].comprovantes += 1;
    const k = c.carteira + "|" + c.valor;
    if ((livres[k] || 0) > 0) { livres[k] -= 1; saida[c.carteira].batem += 1; }
  }
  const vals = Object.values(saida);
  saida.TOTAL = { comprovantes: vals.reduce((s, v) => s + v.comprovantes, 0), batem: vals.reduce((s, v) => s + v.batem, 0) };
  return saida;
}

export function repetidos(origem, destino) {
  const livres = {};
  for (const d of destino) if (d.carteira !== DINHEIRO) (livres[d.carteira + "|" + d.valor] ||= []).push(d);
  const pares = [];
  for (const o of origem) {
    const lst = livres[o.carteira + "|" + o.valor];
    if (o.carteira !== DINHEIRO && lst && lst.length) pares.push([o, lst.shift()]);
  }
  return pares;
}
