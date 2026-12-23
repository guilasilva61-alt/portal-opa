// Leitor do relatório "Vendas por Tipo de Recebimento" do Siscomsoft (.xlsx).
// Porta fiel de concilia/leitor_vendas.py: colunas achadas PELO NOME do cabeçalho; cada célula de dados vai
// para o rótulo mais próximo (considerando as células mescladas). Valores em centavos, datas "AAAA-MM-DD".
import { normaliza, decimalParaCentavos, brl, dataBr, fmtData, somaDias, DESCONHECIDO } from "../util.js";
import { letraColuna } from "../planilha.js";

const RE_DATA = /^\s*(\d{1,2}\/\d{1,2}\/\d{4})/;
const RE_NF = /^\d[\d./-]*$/;
const RE_HORA = /(?<!\d)(\d{1,2}:\d{2}(?::\d{2})?)(?!\d)/;

const CAB_VENDA = {
  vendedor: ["vendedor"],
  nf: ["no nf", "n nf", "nf", "numero nf", "num nf", "nfce", "no nfce", "documento fiscal"],
  pedido: ["no pedido", "n pedido", "pedido", "numero pedido"],
  cliente: ["cliente"],
  usuario: ["usuario"],
  data: ["dt fatura", "data fatura", "dt faturamento", "data", "dt emissao", "data emissao"],
  desconto: ["desconto", "desc", "vl desconto", "valor desconto"],
  valor: ["valor", "valor total", "vl total", "total"],
};
const CAB_VENDA_OBRIG = ["vendedor", "nf", "cliente", "usuario", "data", "valor"];
const CAB_PAG = {
  documento: ["documento", "doc"],
  tipo: ["tpquitacao", "tp quitacao", "tipo quitacao", "tipo de quitacao", "forma de pagamento", "tipo recebimento"],
  vencimento: ["dt vencimento", "data vencimento", "vencimento", "dt venc"],
  valor: ["valor", "valor pago", "vl pago"],
};
const CAB_PAG_OBRIG = ["documento", "tipo", "valor"];
const NOMES = { vendedor: "Vendedor", nf: "Nº NF", cliente: "Cliente", usuario: "Usuário", data: "Dt. Fatura",
  valor: "Valor", documento: "Documento", tipo: "TpQuitação", observacao: "Observação" };

export class RelatorioInvalido extends Error {}

const vazio = (v) => v === null || v === undefined || v === "";

// ------------------------------------------------------------- conversões tolerantes

/** Texto da célula como o str() do Python mostraria. */
function strCel(v) {
  if (v === null || v === undefined) return "";
  if (typeof v === "object") return v.tipo === "dt" ? `${v.data} ${v.hora}` : v.hora;
  if (typeof v === "boolean") return v ? "True" : "False";
  return String(v);
}

function rot(v) {
  if (v === null || v === undefined) return "";
  const t = strCel(v).normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  return t.replace(/[^a-z0-9 ]+/g, " ").replace(/\s+/g, " ").trim();
}

const txt = (v) => (v === null || v === undefined ? "" : strCel(v).replace(/\s+/g, " ").trim());

/** Número ou texto ("1.234,56", "R$ 10,00", "-5,00") → centavos; null se não for valor. */
function valor(v) {
  if (typeof v === "boolean" || v === null || v === undefined || typeof v === "object") return null;
  if (typeof v === "number") return decimalParaCentavos(String(v));
  let s = String(v).trim().replace(/R\$/g, "").replace(/ /g, "").replace(/\u00a0/g, "");
  if (!/^(?:-?\d{1,3}(\.\d{3})*(,\d+)?|-?\d+([.,]\d+)?)$/.test(s)) return null;
  if (s.includes(",")) s = s.replace(/\./g, "").replace(",", ".");
  return decimalParaCentavos(s);
}

/** data/hora ou texto "dd/mm/aaaa hh:mm:ss" → [data, "hh:mm:ss"]. */
function dataHora(v) {
  if (v && typeof v === "object") return v.tipo === "dt" ? [v.data, v.hora] : [null, ""];
  if (typeof v !== "string") return [null, ""];
  const m = RE_DATA.exec(v);
  if (!m) return [null, ""];
  const d = dataBr(m[1]);
  const h = RE_HORA.exec(v.slice(m[0].length));
  return [d, h ? h[1] : ""];
}

function hora(v) {
  if (v && typeof v === "object") return v.hora;
  const m = RE_HORA.exec(txt(v));
  return m ? m[1] : "";
}

// ------------------------------------------------------------- localização por rótulo

class Layout {
  constructor(campos, linha) { this.campos = campos; this.linha = linha; }

  /** Cada célula preenchida vai para o rótulo mais próximo → {campo: [valores]} */
  distribuir(valores, spans) {
    const saida = {};
    valores.forEach((v, i) => {
      if (vazio(v)) return;
      const ini = i, fim = spans[i] ?? i;
      let melhor = null;
      for (const [campo, [a, b]] of Object.entries(this.campos)) {
        const sobrepoe = Math.min(fim, b) - Math.max(ini, a) + 1;
        const dist = sobrepoe > 0 ? 0 : (a > fim ? a - fim : ini - b);
        const chave = [dist, -Math.max(sobrepoe, 0), a >= ini ? 0 : 1];
        if (!melhor || menor(chave, melhor[0])) melhor = [chave, campo];
      }
      (saida[melhor[1]] ||= []).push(v);
    });
    return saida;
  }
}
const menor = (x, y) => { for (let k = 0; k < x.length; k++) if (x[k] !== y[k]) return x[k] < y[k]; return false; };

function acharLayout(valores, spans, dicionario, nlin) {
  const campos = {};
  valores.forEach((v, i) => {
    const r = rot(v);
    if (!r) return;
    for (const [campo, aceitos] of Object.entries(dicionario)) {
      if (aceitos.includes(r) && !(campo in campos)) { campos[campo] = [i, spans[i] ?? i]; break; }
    }
  });
  return Object.keys(campos).length ? new Layout(campos, nlin) : null;
}

function numeroADireita(valores, i) {
  for (const v of valores.slice(i + 1)) {
    const n = valor(v);
    if (n !== null) return n;
    if (rot(v)) return null;
  }
  return null;
}

function primeiro(lst, conv) {
  for (const v of lst || []) {
    const r = conv(v);
    if (r !== null && r !== undefined && r !== "") return r;
  }
  return null;
}

// ------------------------------------------------------------- leitura

/**
 * Lê as abas de UM arquivo (saída de lerPlanilha). cfg precisa de grupoVenda(tipo).
 * Retorna {pagamentos, dias (Set), totalRodape, avisos, extras}.
 */
export function lerArquivoVendas(abas, nome, cfg) {
  const avisos = [];
  const pagamentos = [];
  let dias = new Set();
  let totalRodape = null;
  const sintetico = {};
  const tiposDesconhecidos = {};
  const extras = { sangrias: [], suprimentos: [], total_suprimento: null, total_sangria: null, sintetico, descontos: [] };
  const av = (nivel, mensagem) => avisos.push({ nivel, origem: nome, mensagem });

  abas.forEach((ws, iAba) => {
    let layVenda = null, layPag = null, layMov = null, venda = null;
    let secao = "vendas";
    let linhasComDados = 0;

    const fechaVenda = () => {
      if (venda && venda.pagamentos.length) {
        const soma = venda.pagamentos.reduce((s, p) => s + p.valor, 0);
        if (soma !== venda.total) {
          av("ATENÇÃO", `NF ${venda.nf} (linha ${venda.linha}): soma dos pagamentos ${brl(soma)} ≠ valor da venda ${brl(venda.total)}`);
        }
      } else if (venda) {
        av("ATENÇÃO", `NF ${venda.nf} (linha ${venda.linha}): venda sem linha de pagamento`);
      }
    };

    ws.linhas.forEach((c, idx) => {
      const nlin = idx + 1;
      if (c.every(vazio)) return;
      linhasComDados++;
      const spans = ws.mesclas[nlin] || {};
      const rots = c.map(rot);
      const preenchidos = c.map((v, i) => (vazio(v) ? -1 : i)).filter((i) => i >= 0);

      if (rots.includes("vendedor")) { layVenda = acharLayout(c, spans, CAB_VENDA, nlin); return; }
      if (rots.includes("documento") && rots.some((r) => CAB_PAG.tipo.includes(r))) {
        layPag = acharLayout(c, spans, CAB_PAG, nlin); return;
      }

      const iPer = rots.findIndex((r) => r === "periodo" || r.startsWith("periodo "));
      if (iPer >= 0) {
        const datas = c.slice(iPer + 1).map((v) => dataHora(v)[0]).filter(Boolean);
        if (datas.length >= 2 && datas[0] <= datas[1]) {
          for (let d = datas[0]; d <= datas[1]; d = somaDias(d, 1)) dias.add(d);
        }
        return;
      }

      const iTv = rots.findIndex((r) => r === "totais vendas");
      if (iTv >= 0) { const n = numeroADireita(c, iTv); if (n !== null) totalRodape = n; return; }
      if (rots.some((r) => r.startsWith("totais vendas"))) return;
      const iSup = rots.findIndex((r) => r.startsWith("total suprimento"));
      const iSan = rots.findIndex((r) => r.startsWith("total sangria"));
      const iRec = rots.findIndex((r) => r.startsWith("total recebimento"));
      if (iSup >= 0 || iSan >= 0 || iRec >= 0) {
        let n;
        if (iSup >= 0 && (n = numeroADireita(c, iSup)) !== null) extras.total_suprimento = n;
        if (iSan >= 0 && (n = numeroADireita(c, iSan)) !== null) extras.total_sangria = n;
        if (iRec >= 0 && (secao === "sangria" || secao === "suprimento")) secao = "fim";
        return;
      }

      if (rots.some((r) => r.startsWith("tipo recebimento"))) { fechaVenda(); venda = null; secao = "sintetico"; return; }
      const iMov = rots.findIndex((r) => r === "sangria" || r === "suprimento");
      if (iMov >= 0 && (rots.includes("observacao") || rots.includes("valor"))) {
        fechaVenda(); venda = null; secao = rots[iMov];
        const campos = { data: [iMov, spans[iMov] ?? iMov] };
        rots.forEach((r, i) => {
          if (["observacao", "obs", "historico"].includes(r)) campos.observacao = [i, spans[i] ?? i];
          else if (r === "valor") campos.valor = [i, spans[i] ?? i];
          else if (r === "usuario") campos.usuario = [i, spans[i] ?? i];
        });
        layMov = new Layout(campos, nlin);
        if (!("valor" in campos)) {
          const t = secao[0].toUpperCase() + secao.slice(1);
          av("ERRO", `Linha ${nlin}: não encontrei a coluna 'Valor' no cabeçalho do bloco ${t} — esse bloco não foi lido`);
        }
        return;
      }
      if (secao === "sintetico") {
        const t = (c.find((v) => typeof v === "string" && txt(v)) ?? null);
        const n = c.map(valor).find((x) => x !== null) ?? null;
        if (t !== null && txt(t) && n !== null) {
          const k = normaliza(txt(t));
          sintetico[k] = (sintetico[k] || 0) + n;
        }
        return;
      }
      if (secao === "sangria" || secao === "suprimento") {
        if (!layMov || !("valor" in layMov.campos)) return;
        let dMov = null, hr = null;
        const resto = [...c];
        for (const i of preenchidos) {
          const [dd, hh] = dataHora(c[i]);
          if (dd && dMov === null) { dMov = dd; resto[i] = null; hr = hr || hh || null; }
          else if (hr === null && hora(c[i]) && valor(c[i]) === null) { hr = hora(c[i]); resto[i] = null; }
        }
        const campos = layMov.distribuir(resto, spans);
        const v = primeiro(campos.valor, valor);
        if (dMov && v !== null) {
          const usu = txt(primeiro(campos.usuario, txt) || "");
          extras[secao === "sangria" ? "sangrias" : "suprimentos"].push({
            data: dMov, hora: hr || "", valor: v,
            observacao: (campos.observacao || []).map(txt).join(" "),
            usuario_codigo: usu.split(".")[0], arquivo: nome, linha: nlin });
        } else {
          av("ATENÇÃO", `Linha ${nlin} do bloco ${secao[0].toUpperCase() + secao.slice(1)} não reconhecida (ignorada)`);
        }
        return;
      }
      if (secao === "fim") return;
      if (nlin === 1 || rots.some((r) => r.startsWith("siscomsoft"))) return;

      if (!layVenda || !layPag) {
        if (pagamentos.length || c.some((v) => valor(v) !== null)) {
          const faltou = !layVenda
            ? "das vendas (linha com 'Vendedor', 'Nº NF', 'Cliente', 'Usuário', 'Dt. Fatura', 'Valor')"
            : "dos pagamentos (linha com 'Documento', 'TpQuitação', 'Valor')";
          throw new RelatorioInvalido(`não encontrei o cabeçalho ${faltou} antes da linha ${nlin} — confira se é o relatório 'Vendas por Tipo de Recebimento' do Siscomsoft`);
        }
        return;
      }
      for (const [lay, obrig] of [[layVenda, CAB_VENDA_OBRIG], [layPag, CAB_PAG_OBRIG]]) {
        for (const campo of obrig) {
          if (!(campo in lay.campos)) throw new RelatorioInvalido(`não encontrei a coluna '${NOMES[campo]}' no cabeçalho (linha ${lay.linha})`);
        }
      }

      const cv = layVenda.distribuir(c, spans);
      const dt = primeiro(cv.data, (v) => (dataHora(v)[0] ? dataHora(v) : null));
      const total = primeiro(cv.valor, valor);
      const nf = txt(primeiro(cv.nf, txt));
      if (dt && total !== null && RE_NF.test(nf)) {
        fechaVenda();
        const desconto = primeiro(cv.desconto, valor) || 0;
        venda = { nf, linha: nlin, data: dt[0], hora: dt[1],
          vendedor: txt((cv.vendedor || []).map(txt).join(" ")),
          cliente: txt((cv.cliente || []).map(txt).join(" ")),
          usuario: txt(primeiro(cv.usuario, txt) || ""), total, desconto, pagamentos: [] };
        if (desconto) extras.descontos.push({ nf, data: dt[0], hora: dt[1], desconto, valor: total, usuario: venda.usuario, linha: nlin });
        return;
      }
      const cp = layPag.distribuir(c, spans);
      const doc = txt(primeiro(cp.documento, txt));
      const tipo = txt(primeiro(cp.tipo, txt));
      const v = primeiro(cp.valor, valor);
      if (doc && tipo && v !== null && valor(tipo) === null) {
        if (!venda) { av("ERRO", `Linha ${nlin}: pagamento '${doc}' sem cabeçalho de venda acima — ignorado`); return; }
        let grupo = cfg.grupoVenda(tipo);
        if (!grupo) { grupo = DESCONHECIDO; tiposDesconhecidos[tipo] = (tiposDesconhecidos[tipo] || 0) + 1; }
        const venc = primeiro(cp.vencimento, (x) => dataHora(x)[0]);
        const p = { arquivo: nome, linha: nlin, data_venda: venda.data, hora: venda.hora, nf: venda.nf,
          vendedor: venda.vendedor, cliente: venda.cliente, total_venda: venda.total, documento: doc, tipo, grupo,
          vencimento: venc, valor: v, usuario: venda.usuario, desconto: venda.desconto };
        venda.pagamentos.push(p);
        pagamentos.push(p);
        return;
      }
      const vals = preenchidos.map((i) => `${letraColuna(i)}=${strCel(c[i])}`);
      av("ATENÇÃO", `Linha ${nlin} não reconhecida (ignorada): ${vals.join("; ").slice(0, 200)}`);
    });
    fechaVenda();
    if (linhasComDados && !layVenda && !pagamentos.length && iAba === 0) {
      throw new RelatorioInvalido("não encontrei o cabeçalho das vendas (linha com 'Vendedor', 'Nº NF', 'Cliente', 'Usuário', 'Dt. Fatura', 'Valor') — confira se é o relatório 'Vendas por Tipo de Recebimento' do Siscomsoft");
    }
  });

  for (const [tipo, qtd] of Object.entries(tiposDesconhecidos)) {
    av("ERRO", `TpQuitação desconhecido '${tipo}' (${qtd} pagamento(s)) — inclua nos tipos de venda da configuração. Esses valores NÃO entram na conciliação.`);
  }

  const soma = pagamentos.reduce((s, p) => s + p.valor, 0);
  if (totalRodape === null) {
    av("ATENÇÃO", "Não encontrei a linha 'Totais Vendas:' no fim do relatório — não foi possível validar o total do arquivo (o relatório pode estar incompleto)");
  } else if (soma !== totalRodape) {
    av("ERRO", `Soma dos pagamentos ${brl(soma)} ≠ 'Totais Vendas' ${brl(totalRodape)} (diferença ${brl(soma - totalRodape)}) — o arquivo pode estar incompleto ou mal lido`);
  } else {
    av("INFO", `${pagamentos.length} pagamentos somando ${brl(soma)} — confere com 'Totais Vendas'`);
  }

  if (extras.descontos.length) {
    const tot = extras.descontos.reduce((s, x) => s + x.desconto, 0);
    av("INFO", `${extras.descontos.length} venda(s) com desconto, total ${brl(tot)}: ` +
      extras.descontos.slice(0, 10).map((x) => `NF ${x.nf} (${x.usuario}) ${brl(x.desconto)}`).join(", "));
  }

  if (Object.keys(sintetico).length) {
    const porTipo = {};
    for (const p of pagamentos) porTipo[normaliza(p.tipo)] = (porTipo[normaliza(p.tipo)] || 0) + p.valor;
    for (const tipo of [...new Set([...Object.keys(sintetico), ...Object.keys(porTipo)])].sort()) {
      if ((sintetico[tipo] || 0) !== (porTipo[tipo] || 0)) {
        av("ERRO", `Tipo '${tipo}': soma lida ${brl(porTipo[tipo] || 0)} ≠ bloco Sintético ${brl(sintetico[tipo] || 0)}`);
      }
    }
  }

  if (!dias.size) {
    dias = new Set(pagamentos.map((p) => p.data_venda));
    av("ATENÇÃO", "Não encontrei a linha 'Período:' do relatório; considerando importados apenas os dias com vendas");
  }
  const fora = [...new Set(pagamentos.map((p) => p.data_venda))].filter((d) => !dias.has(d)).sort();
  if (fora.length) {
    av("ATENÇÃO", "Vendas com data fora do período do relatório: " + fora.map(fmtData).join(", "));
    fora.forEach((d) => dias.add(d));
  }
  const somaSangria = extras.sangrias.reduce((s, x) => s + x.valor, 0);
  if (extras.total_sangria !== null && somaSangria !== extras.total_sangria) {
    av("ATENÇÃO", `Sangrias lidas somam ${brl(somaSangria)}, mas o “Total Sangria” do relatório é ${brl(extras.total_sangria)}`);
  }
  return { pagamentos, dias, totalRodape, avisos, extras };
}

export const chavePagamento = (p) => [p.data_venda, p.nf, p.documento, normaliza(p.tipo), p.valor].join("|");

/** Vários arquivos [{nome, abas}] → resultado único, sem duplicar pagamentos repetidos entre arquivos. */
export function lerVendas(arquivos, cfg) {
  const res = { pagamentos: [], dias_cobertos: new Set(), avisos: [], arquivos: [], totais_arquivo: {},
    conferencias: [], sangrias: [], suprimentos: [], total_suprimento: null, total_sangria: null };
  if (!arquivos.length) res.avisos.push({ nivel: "ATENÇÃO", origem: "Vendas", mensagem: "Nenhum relatório .xlsx enviado" });
  const vistos = new Set();
  for (const arq of arquivos) {
    let r;
    try {
      r = lerArquivoVendas(arq.abas, arq.nome, cfg);
    } catch (e) {
      const msg = e instanceof RelatorioInvalido ? `Relatório não reconhecido: ${e.message}` : `Não foi possível ler o arquivo: ${e.message}`;
      res.avisos.push({ nivel: "ERRO", origem: arq.nome, mensagem: msg });
      continue;
    }
    res.arquivos.push(arq.nome);
    res.avisos.push(...r.avisos);
    if (r.totalRodape !== null) res.totais_arquivo[arq.nome] = r.totalRodape;
    const soma = r.pagamentos.reduce((s, p) => s + p.valor, 0);
    res.conferencias.push({ arquivo: arq.nome, qtd: r.pagamentos.length, soma, total_relatorio: r.totalRodape,
      ok: r.totalRodape !== null && soma === r.totalRodape });
    const novos = r.pagamentos.filter((p) => !vistos.has(chavePagamento(p)));
    const repetidos = r.pagamentos.length - novos.length;
    if (repetidos) res.avisos.push({ nivel: "ATENÇÃO", origem: arq.nome, mensagem: `${repetidos} pagamento(s) já lidos em outro arquivo foram ignorados (sem duplicar)` });
    r.pagamentos.forEach((p) => vistos.add(chavePagamento(p)));
    res.pagamentos.push(...novos);
    if (![...r.dias].every((d) => res.dias_cobertos.has(d))) {
      res.sangrias.push(...r.extras.sangrias);
      res.suprimentos.push(...r.extras.suprimentos);
      if (r.extras.total_suprimento !== null) res.total_suprimento = (res.total_suprimento || 0) + r.extras.total_suprimento;
      if (r.extras.total_sangria !== null) res.total_sangria = (res.total_sangria || 0) + r.extras.total_sangria;
    }
    r.dias.forEach((d) => res.dias_cobertos.add(d));
  }
  return res;
}
