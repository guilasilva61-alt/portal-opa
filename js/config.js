// Configuração padrão (porta do config.ini do portal antigo).
// Na nuvem, o ADMIN poderá mudar estes valores (documento config/geral do Firestore);
// o que não estiver lá usa o valor daqui.
import { normaliza, grupoCanonico, dataBr, CREDITO, DEBITO, PIX, FORA_DO_BANCO } from "./util.js";

export const CONFIG_PADRAO = {
  taxas: { [CREDITO]: 3.21, [DEBITO]: 1.19, [PIX]: 0 },
  taxas_a_confirmar: [DEBITO],
  prazos: { [CREDITO]: 1, [DEBITO]: 1, [PIX]: 0 },
  tolerancia: { valor_minimo: 100, percentual: 1 },          // centavos / %
  feriados: {
    "01/01/2026": "Confraternização Universal", "16/02/2026": "Carnaval", "17/02/2026": "Carnaval",
    "03/04/2026": "Sexta-feira Santa", "21/04/2026": "Tiradentes", "01/05/2026": "Dia do Trabalho",
    "04/06/2026": "Corpus Christi", "07/09/2026": "Independência", "12/10/2026": "Nossa Senhora Aparecida",
    "02/11/2026": "Finados", "15/11/2026": "Proclamação da República", "20/11/2026": "Consciência Negra",
    "25/12/2026": "Natal",
  },
  vendas_tipos: {
    "CARTÃO CRÉDITO PÓS": CREDITO, "CARTÃO DÉBITO PS": DEBITO, "Pix": PIX,
    "Dinheiro": FORA_DO_BANCO, "Vale Funcionario": FORA_DO_BANCO, "Boleto": FORA_DO_BANCO,
  },
  extrato_regras: [["CR ANT", CREDITO], ["CR CMP", DEBITO], ["CR CPS", DEBITO], ["PIX RECEB", PIX]],
  extrato_revisar: [["TRANSF.RECEB-PIX SI",
    "Pode ser PIX de cliente com conta Sicoob (mesmo histórico de transferência entre pessoas) — conferir"]],
  caixa: {
    tolerancia_valor: 100, digitos_trocados: true, juncao_divisao: true,
    tipos_vale: ["Vale Funcionario"], tolerancia_dinheiro: 0,
    usuarios_compartilhados: ["treinamento01", "treinamento02"],
  },
  folha: { motivos: ["Meta", "Assiduidade", "Função", "Produtividade", "Complemento", "Outros"], recibo_vias: 1 },
  sessao_minutos: 60,
  funcionarios: {
    empresas: ["OPA", "Empório Alves", "Aero Atacado"],
    setores: ["Caixa", "Açougue", "Padaria", "Hortifruti", "Depósito", "Frente de loja", "Administrativo", "Limpeza"],
    anexo_max_mb: 10,
  },
  fechamento: { intragrupo: ["EMPORIO ALVES"] },
  // [tipos_ocorrencia]: chave → [nome, cor, ícone, medida (dia/periodo/horas), natureza (ausencia/presenca/neutro)]
  tipos_ocorrencia: {
    falta_injustificada: ["Falta injustificada", "#d32f2f", "✖", "dia", "ausencia"],
    falta_justificada: ["Falta justificada", "#f57c00", "◐", "dia", "ausencia"],
    atestado: ["Atestado médico", "#1976d2", "✚", "periodo", "ausencia"],
    atraso: ["Atraso", "#fbc02d", "⏰", "horas", "presenca"],
    saida_antecipada: ["Saída antecipada", "#8d6e63", "⇥", "horas", "presenca"],
    esqueceu_ponto: ["Esqueceu de bater ponto", "#9c27b0", "?", "dia", "presenca"],
    folga: ["Folga/compensação", "#43a047", "☀", "periodo", "ausencia"],
    troca_turno: ["Troca de turno", "#4fc3f7", "⇄", "dia", "neutro"],
    advertencia: ["Advertência", "#e91e63", "!", "dia", "neutro"],
    suspensao: ["Suspensão", "#212121", "⛔", "periodo", "ausencia"],
    hora_extra: ["Hora extra autorizada", "#00897b", "+", "horas", "presenca"],
    outros: ["Outros", "#90a4ae", "•", "dia", "neutro"],
    ferias: ["Férias", "#6d4c41", "✈", "periodo", "ausencia"],
    afastamento: ["Afastamento", "#546e7a", "⚕", "periodo", "ausencia"],
  },
  // [escala_turnos]: código → [nome, cor, início, fim, carga (horas), tipo (trabalho/folga)]
  escala_turnos: {
    D: ["DIA", "#00B050", "", "", "", "trabalho"], N: ["NOITE", "#00B0F0", "", "", "", "trabalho"],
    I: ["INTERMEDIÁRIO", "#FF0000", "", "", "", "trabalho"], F: ["FOLGA", "#FFFF00", "", "", "", "folga"],
  },
  escala: {
    cor_cabecalho: "#ED7D31", cor_sabado: "#7030A0", cor_domingo: "#E6007E", cor_feriado: "#E6007E",
    max_dias_seguidos: 6, max_domingos_sem_folga: 2, interjornada_minima_horas: 11,
    ocorrencias_na_escala: ["ferias", "atestado", "afastamento"],
    ocorrencias_em_folga: ["falta_injustificada", "falta_justificada", "atraso"],
  },
  socios: {
    empresas: ["OPA", "Empório Alves", "Aero Atacado"],
    contas: ["Sicoob OPA", "Caixa da loja (dinheiro)", "Outra conta"],
    formas: ["PIX", "Transferência", "Dinheiro", "Cheque", "Outro"],
    saques_sem_identificacao: ["SAQUE"], comprovante_max_mb: 10, socios_vales_no_acerto: false,
  },
  // [tipos_movimentacao]: chave → [nome, direção (entrada/saida)]
  tipos_movimentacao: {
    aporte: ["Aporte", "entrada"], emprestimo_socio: ["Empréstimo do sócio à empresa", "entrada"],
    devolucao_retirada: ["Devolução de retirada", "entrada"], retirada: ["Retirada/distribuição", "saida"],
    pro_labore: ["Pró-labore", "saida"], devolucao_emprestimo: ["Devolução de empréstimo ao sócio", "saida"],
    despesa_pessoal: ["Despesa pessoal paga pela empresa", "saida"], consumo_loja: ["Consumo na loja (vale)", "saida"],
    outros_saida: ["Outros", "saida"],
  },
};

/** Junta a configuração salva na nuvem com a padrão e devolve a forma pronta para uso. */
export function montarConfig(salva = {}) {
  const c = structuredClone(CONFIG_PADRAO);
  for (const [k, v] of Object.entries(salva || {})) {
    c[k] = v && typeof v === "object" && !Array.isArray(v) && c[k] && typeof c[k] === "object" ? { ...c[k], ...v } : v;
  }
  const tipos = {};
  for (const [tipo, grupo] of Object.entries(c.vendas_tipos)) {
    const g = grupoCanonico(grupo);
    if (g) tipos[normaliza(tipo)] = g;
  }
  const avisos = [];
  const aConfirmar = new Set((c.taxas_a_confirmar || []).map(grupoCanonico).filter(Boolean));
  for (const g of [...aConfirmar].sort()) {
    avisos.push({ nivel: "ATENÇÃO", origem: "Configurações", mensagem: `Taxa de ${g} (${String(c.taxas[g]).replace(".", ",")}%) é PROVISÓRIA — confirmar com a SIPAG e depois desmarcar “a confirmar” em Administração › Configurações.` });
  }
  return {
    ...c,
    avisos,
    taxasAConfirmar: aConfirmar,
    extratoRegras: (c.extrato_regras || []).map(([t, g]) => [normaliza(t), grupoCanonico(g)]).filter(([, g]) => [CREDITO, DEBITO, PIX].includes(g)),
    extratoRevisar: (c.extrato_revisar || []).map(([t, o]) => [normaliza(t), String(o).trim()]),
    tiposNormalizados: tipos,
    grupoVenda: (tp) => tipos[normaliza(tp)] || null,
    tiposVale: new Set((c.caixa.tipos_vale || []).map(normaliza).filter(Boolean)),
    feriadosIso: new Set(Object.keys(c.feriados).map(dataBr).filter(Boolean)),
  };
}

export const PREFIXO_COMPARTILHADO = "treinamento";
export function eUsuarioCompartilhado(usuario, lista) {
  const u = (usuario || "").trim().toLowerCase();
  return !!u && (lista.includes(u) || u.startsWith(PREFIXO_COMPARTILHADO));
}
