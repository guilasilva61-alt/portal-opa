// Fechamento de Caixa › “Conferência do dia”: todos os caixas de uma data (porta de web/caixa_conferencia.py: montar).
// Uma linha por operadora (usuário do relatório do Siscomsoft naquela data). Usuário compartilhado (treinamento01):
// uma linha por fechamento (“treinamento01 (Nome)”) e mais uma “SEM FECHAMENTO” para as vendas que sobraram.
// Os valores por carteira vêm SEMPRE do relatório; o resultado vem do fechamento (congelado se FECHADO, recalculado se
// ABERTO). Dados marcados como TESTE nunca entram. Também usado pelo Fechamento do mês (saídas × caixa).
import { banco } from "../../banco.js";
import * as cx from "../../caixa/motor.js";
import * as d from "./dados.js";

export const COLUNAS = [["credito", "Crédito"], ["debito", "Débito"], ["pix", "PIX"], ["dinheiro", "Dinheiro"], ["vale", "Vale Func."], ["outros", "Outros"]];
const QUADRO = [["credito", "Crédito", cx.CREDITO], ["debito", "Débito", cx.DEBITO], ["pix", "PIX", cx.PIX], ["vale", "Vale Funcionário", cx.VALE]];

/** Percentuais em DÉCIMOS (324 = 32,4%) que somam exatamente 100,0% (a diferença vai para a maior parcela). */
export function pctDecimos(valores) {
  const total = valores.reduce((a, b) => a + b, 0);
  if (total <= 0) return valores.map(() => 0);
  const arred = (x) => { const f = Math.floor(x), r = x - f; return r > 0.5 || (r === 0.5 && f % 2 !== 0) ? f + 1 : f; };   // round() do Python
  const dec = valores.map((v) => arred((v * 1000) / total));
  if (valores.some(Boolean)) {
    let maior = 0;
    valores.forEach((v, i) => { if (v > valores[maior]) maior = i; });
    dec[maior] += 1000 - dec.reduce((a, b) => a + b, 0);
  }
  return dec;
}
export const fmtPct = (dd) => `${Math.trunc(dd / 10)},${((dd % 10) + 10) % 10}%`;
/** '1.234,56' / '-10,00' → centavos (null para vazio/—). */
export function cent(t) {
  if (t === null || t === undefined || t === "" || t === "—") return null;
  if (typeof t === "number") return t;
  let s = String(t).trim();
  const sinal = s.startsWith("-") ? -1 : 1;
  s = s.replace(/^-+/, "").replaceAll(".", "").replaceAll(",", "");
  return /^\d+$/.test(s) ? sinal * parseInt(s, 10) : null;
}

const escolher = (fs) => {
  const fechados = fs.filter((f) => f.status === "Fechado");
  const lista = fechados.length ? fechados : fs;
  return lista.length ? lista.reduce((a, b) => (b.id > a.id ? b : a)) : null;
};

/** Monta a conferência do dia (iso “AAAA-MM-DD”). */
export async function montar(dia, incluirAbertos = true) {
  await d.carregarConfig();
  const tiposVale = cx.tiposValeDoConfig(d.cfg);
  let pags = [], sangrias = [], totalRelatorio = null;
  const relatorios = [];
  const atual = await d.versaoAtual(dia);
  if (atual) {
    const rel = await banco.obter("caixa_relatorios", atual.hash);
    if (!(rel && rel.teste)) {
      try {
        const vs = await d.vendasDe(dia, atual.hash);
        relatorios.push(`${atual.nome} (v${atual.versao})`);
        if (vs.totais_arquivo && Object.keys(vs.totais_arquivo).length) totalRelatorio = Object.values(vs.totais_arquivo).reduce((a, b) => a + b, 0);   // já em centavos
        const vistos = new Set();
        for (const p of vs.pagamentos) {
          const k = JSON.stringify([p.arquivo, p.linha, p.nf, p.documento, p.valor, p.tipo]);
          if (p.data_venda === dia && !vistos.has(k)) { vistos.add(k); pags.push(p); }
        }
        const vistas = new Set();
        for (const s of cx.sangriasComChave(vs.sangrias || [])) if (s.data === dia && !vistas.has(s.chave)) { vistas.add(s.chave); sangrias.push(s); }
      } catch (e) { console.error(e); pags = []; sangrias = []; }        // relatório ilegível não derruba a folha
    }
  }
  const codigos = await d.codigos();
  const fechs = await d.listar({ data: dia });
  const linhas = [];
  const linha = async (nome, pagsLinha, f = null, status = null, ignorado = false) => {
    const v = cx.valoresPorColuna(pagsLinha, tiposVale);
    const item = { nome, valores: v, total: Object.values(v).reduce((a, b) => a + b, 0), vendas: new Set(pagsLinha.map((p) => p.nf)).size,
      conferente: f && !ignorado ? f.conferente : "", fid: f ? f.id : null, status, sangrias: 0, resultado: null, observacao: "",
      f: ignorado ? null : f, rever: !!(f && !ignorado && f.rever && f.status === "Fechado") };
    if (f && !ignorado) {
      const r = f.status === "Fechado" && f.resultado ? JSON.parse(f.resultado) : await d.calcular(f);
      const din = r.dinheiro || {};
      item.sangrias = cent(din.sangrias) || 0;
      item.resultado = { diferenca: r.total_diferenca ?? "—", diferenca_centavos: r.total_diferenca_centavos || 0, dinheiro: din.rotulo ?? "—",
        dinheiro_situacao: din.situacao || "", pendentes: (r.n_pendentes || 0) + (r.n_erros || 0) };
      item.r = r;
      item.observacao = (f.observacao || "").trim();
    }
    linhas.push(item);
  };
  for (const o of cx.operadoras(pags, dia)) {
    const usuario = o.usuario;
    let fs = fechs.filter((f) => f.operadora === usuario);
    const ignorados = incluirAbertos ? [] : fs.filter((f) => f.status !== "Fechado");
    fs = fs.filter((f) => !ignorados.some((x) => x.id === f.id));
    const doo = cx.pagamentosDoUsuario(pags, usuario, dia);
    if (d.eCompartilhado(usuario) && fs.length) {
      const cobertas = new Set();
      for (const f of [...fs].sort((a, b) => ((a.hora_ini || "") < (b.hora_ini || "") ? -1 : (a.hora_ini || "") > (b.hora_ini || "") ? 1 : (a.nf_ini || 0) - (b.nf_ini || 0) || a.id - b.id))) {
        const parte = cx.pagamentosDoUsuario(pags, usuario, dia, d.recorteDe(f)).filter((p) => !cobertas.has(p.nf));
        parte.forEach((p) => cobertas.add(p.nf));
        await linha(d.nomeOperadora(f), parte, f, f.status === "Fechado" ? "FECHADO" : "PROCESSANDO");
      }
      const resto = doo.filter((p) => !cobertas.has(p.nf));
      if (resto.length) await linha(usuario, resto, null, ignorados.length ? "PROCESSANDO (não incluído)" : "SEM FECHAMENTO");
    } else {
      const f = escolher(fs);
      if (f) await linha(d.nomeOperadora(f), doo, f, f.status === "Fechado" ? "FECHADO" : "PROCESSANDO");
      else if (ignorados.length) await linha(usuario, doo, escolher(ignorados), "PROCESSANDO (não incluído)", true);
      else {
        await linha(usuario, doo, null, "SEM FECHAMENTO");
        linhas[linhas.length - 1].sangrias = sangrias.filter((s) => codigos[s.usuario_codigo] === usuario).reduce((a, s) => a + s.centavos, 0);
      }
    }
  }
  pctDecimos(linhas.map((x) => x.total)).forEach((pd, i) => {
    const item = linhas[i];
    item.pct_dia = fmtPct(pd);
    item.pcts = Object.fromEntries(COLUNAS.map(([k], j) => [k, fmtPct(pctDecimos(COLUNAS.map(([kk]) => item.valores[kk]))[j])]));
  });
  const tot = Object.fromEntries(COLUNAS.map(([k]) => [k, linhas.reduce((a, x) => a + x.valores[k], 0)]));
  const totalDia = Object.values(tot).reduce((a, b) => a + b, 0);
  const totalSangrias = sangrias.reduce((a, s) => a + s.centavos, 0);
  const sangriasNasLinhas = linhas.reduce((a, x) => a + x.sangrias, 0);
  const quadro = [];
  const comFech = linhas.filter((x) => x.r);
  for (const [, rot, cart] of QUADRO) {
    let sis = 0, conf = 0;
    for (const x of comFech) {
      const c = (x.r.carteiras || []).find((c) => c.carteira === cart);
      if (c) { sis += cent(c.valor_sistema) || 0; conf += cent(c.valor_comprovantes) || 0; }
    }
    quadro.push({ rotulo: rot, sistema: sis, conferido: conf, diferenca: conf - sis });
  }
  let sis = 0, conf = 0, lancou = false;
  for (const x of comFech) {
    const dn = x.r.dinheiro || {};
    sis += cent(dn.vendas) || 0;
    if (cent(dn.total_conferido) !== null) { conf += cent(dn.total_conferido); lancou = true; }
  }
  quadro.push({ rotulo: "Dinheiro (lançado + sangrias − troco)", sistema: sis, conferido: lancou ? conf : null, diferenca: lancou ? conf - sis : null });
  const somaLinhas = linhas.reduce((a, x) => a + x.total, 0);
  return { dia, linhas, totais: tot, total_dia: totalDia, total_sangrias: totalSangrias, sangrias_sem_dono: totalSangrias - sangriasNasLinhas,
    verificacao: { total_relatorio: totalRelatorio, soma_linhas: somaLinhas, ok: somaLinhas === totalDia && (totalRelatorio === null || totalRelatorio === totalDia) },
    pcts_total: Object.fromEntries(COLUNAS.map(([k], j) => [k, fmtPct(pctDecimos(COLUNAS.map(([kk]) => tot[kk]))[j])])),
    fonte: linhas.length <= 8 ? 8.6 : Math.max(7.0, Math.round((8.6 - 0.3 * (linhas.length - 8)) * 10) / 10),
    quadro, relatorios, incluir_abertos: incluirAbertos,
    observacoes: linhas.filter((x) => x.observacao).map((x) => ({ nome: x.nome, texto: x.observacao.slice(0, 160) + (x.observacao.length > 160 ? "…" : "") })) };
}

/** Total vendido segundo os fechamentos de caixa, dia a dia (null = dia sem relatório de caixa). */
export async function caixaDoPeriodo(ini, fim) {
  const dias = new Map();
  await d.carregarConfig();
  for (let dt = new Date(ini + "T12:00:00Z"); dt.toISOString().slice(0, 10) <= fim; dt.setUTCDate(dt.getUTCDate() + 1)) {
    const iso = dt.toISOString().slice(0, 10);
    try {
      const m = await montar(iso);
      dias.set(iso, m.linhas.length ? { total: m.total_dia, sem_fechamento: m.linhas.filter((x) => x.status === "SEM FECHAMENTO").length, caixas: m.linhas.length } : null);
    } catch (e) { console.error(e); dias.set(iso, null); }
  }
  return dias;
}
