/**
 * BOONUS CRÉDITO - MOTOR FINANCEIRO, EQUIPE, COMPARTILHAMENTO GRANULAR, PDF E SUPABASE
 * Arquitetura: Vanilla JS | Tabela Price c/ Carência Real | IOF Decreto 6.306/2007 | RLS CRED_
 */

const SUPABASE_URL = "https://vlnzhrhzzhbzdvhmsuap.supabase.co";
const SUPABASE_ANON_KEY = "sb_publishable_fmqGGaxEPBatRTMzL5sTnw_FWrgvqr6";
const REDIRECT_URL = "https://boonus.app.br/credito/";

const supabaseClient = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

// Estado global da aplicação
const state = {
  user: null,
  operations: [],
  sharedPermissionsMap: {}, // operacao_id -> { nivel_acesso, master_email }
  currentScope: "MINHAS",   // "MINHAS" | "COMPARTILHADAS"
  currentOpId: null,
  isRecoveryMode: false,
  teamMembers: [],
  selectedInviteId: null,
  teamPermissions: [],
  indices: {
    cdiAnual: 14.65,
    cdiMensal: 1.1456,
    selicAnual: 14.75,
    selicMensal: 1.1530,
    ipcaAnualProj: 4.50,
    ipcaMensal: 0.3675,
    fonte: "Fallback técnico (aguardando BCB)",
    atualizado: false
  }
};

// ============================================================================
// 1. UTILITÁRIOS DE FORMATAÇÃO E DATAS (PADRÃO BR dd/mm/aaaa + FERIADOS ANBIMA)
// ============================================================================

const BRL = new Intl.NumberFormat("pt-BR", {
  style: "currency",
  currency: "BRL"
});

function formatCurrency(value) {
  return BRL.format(Number(value || 0));
}

function parseBRLInput(str) {
  if (typeof str === "number") return str;
  if (!str) return 0;
  const cleaned = String(str).replace(/[^\d,.-]/g, "").replace(/\./g, "").replace(",", ".");
  return parseFloat(cleaned) || 0;
}

function formatDateBR(isoDate) {
  if (!isoDate) return "-";
  const [y, m, d] = isoDate.split("T")[0].split("-");
  return `${d}/${m}/${y}`;
}

function toISODate(dateObj) {
  const y = dateObj.getFullYear();
  const m = String(dateObj.getMonth() + 1).padStart(2, "0");
  const d = String(dateObj.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function parseLocalDate(isoStr) {
  const [y, m, d] = isoStr.split("T")[0].split("-").map(Number);
  return new Date(y, m - 1, d, 12, 0, 0);
}

function diffDaysBetween(startDateObj, endDateObj) {
  const msPerDay = 1000 * 60 * 60 * 24;
  return Math.round((endDateObj.getTime() - startDateObj.getTime()) / msPerDay);
}

function brDateToISO(brStr) {
  if (!brStr) return null;
  const clean = brStr.trim();
  const match = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(clean);
  if (!match) return null;

  const day = parseInt(match[1], 10);
  const month = parseInt(match[2], 10);
  const year = parseInt(match[3], 10);

  if (year < 1900 || year > 2200 || month < 1 || month > 12 || day < 1 || day > 31) {
    return null;
  }

  const testDate = new Date(year, month - 1, day, 12, 0, 0);
  if (
    testDate.getFullYear() !== year ||
    testDate.getMonth() !== month - 1 ||
    testDate.getDate() !== day
  ) {
    return null;
  }

  return `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

function maskDateBRInput(inputEl) {
  let digits = inputEl.value.replace(/\D/g, "").slice(0, 8);
  if (digits.length >= 5) {
    inputEl.value = `${digits.slice(0, 2)}/${digits.slice(2, 4)}/${digits.slice(4)}`;
  } else if (digits.length >= 3) {
    inputEl.value = `${digits.slice(0, 2)}/${digits.slice(2)}`;
  } else {
    inputEl.value = digits;
  }
}

document.querySelectorAll(".date-br-input").forEach(el => {
  el.addEventListener("input", () => maskDateBRInput(el));
});

function getEasterDate(year) {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return new Date(year, month - 1, day, 12, 0, 0);
}

function addDays(dateObj, days) {
  const copy = new Date(dateObj.getTime());
  copy.setDate(copy.getDate() + days);
  return copy;
}

function isNationalBankHoliday(dateObj) {
  const year = dateObj.getFullYear();
  const iso = toISODate(dateObj);

  const fixed = [
    `${year}-01-01`, // Confraternização Universal
    `${year}-04-21`, // Tiradentes
    `${year}-05-01`, // Dia do Trabalho
    `${year}-09-07`, // Independência do Brasil
    `${year}-10-12`, // Nossa Senhora Aparecida
    `${year}-11-02`, // Finados
    `${year}-11-15`, // Proclamação da República
    `${year}-11-20`, // Consciência Negra
    `${year}-12-25`  // Natal
  ];
  if (fixed.includes(iso)) return true;

  const easter = getEasterDate(year);
  const mobile = [
    toISODate(addDays(easter, -48)), // Segunda de Carnaval
    toISODate(addDays(easter, -47)), // Terça de Carnaval
    toISODate(addDays(easter, -2)),  // Sexta-Feira Santa
    toISODate(addDays(easter, 60))   // Corpus Christi
  ];
  return mobile.includes(iso);
}

function isBusinessDay(dateObj) {
  const dow = dateObj.getDay();
  if (dow === 0 || dow === 6) return false;
  return !isNationalBankHoliday(dateObj);
}

function nextBusinessDay(dateObj) {
  let current = new Date(dateObj.getTime());
  while (!isBusinessDay(current)) {
    current = addDays(current, 1);
  }
  return current;
}

function suggestFirstPaymentDateBR(operationDateISO) {
  const base = parseLocalDate(operationDateISO);
  const plus30 = addDays(base, 30);
  return formatDateBR(toISODate(nextBusinessDay(plus30)));
}

function generateInstallmentDates(firstDueISO, count) {
  const first = parseLocalDate(firstDueISO);
  const targetDay = first.getDate();
  const dates = [];

  for (let i = 0; i < count; i++) {
    const year = first.getFullYear();
    const month = first.getMonth() + i;
    const lastDayOfMonth = new Date(year, month + 1, 0).getDate();
    const clampedDay = Math.min(targetDay, lastDayOfMonth);
    const rawDate = new Date(year, month, clampedDay, 12, 0, 0);
    dates.push(toISODate(nextBusinessDay(rawDate)));
  }
  return dates;
}

function showToast(msg) {
  const container = document.getElementById("toast-container");
  const el = document.createElement("div");
  el.className = "toast";
  el.textContent = msg;
  container.appendChild(el);
  setTimeout(() => el.remove(), 4500);
}

function escapeHTML(str) {
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

// ============================================================================
// 2. BUSCA DE ÍNDICES OFICIAIS DO BANCO CENTRAL DO BRASIL (SGS & FOCUS)
// ============================================================================

async function fetchOfficialBCBIndices() {
  const tickerEl = document.getElementById("indices-ticker");
  try {
    const [resSelic, resCdi, resIpca] = await Promise.all([
      fetch("https://api.bcb.gov.br/dados/serie/bcdata.sgs.432/dados/ultimos/1?formato=json"),
      fetch("https://api.bcb.gov.br/dados/serie/bcdata.sgs.12/dados/ultimos/1?formato=json"),
      fetch("https://api.bcb.gov.br/dados/serie/bcdata.sgs.433/dados/ultimos/12?formato=json")
    ]);

    if (resSelic.ok) {
      const selicData = await resSelic.json();
      const selicAA = parseFloat(selicData[0].valor);
      if (!isNaN(selicAA)) {
        state.indices.selicAnual = selicAA;
        state.indices.selicMensal = (Math.pow(1 + selicAA / 100, 1 / 12) - 1) * 100;
      }
    }

    if (resCdi.ok) {
      const cdiData = await resCdi.json();
      const cdiDia = parseFloat(cdiData[0].valor);
      if (!isNaN(cdiDia)) {
        const cdiAA = (Math.pow(1 + cdiDia / 100, 252) - 1) * 100;
        const cdiAM = (Math.pow(1 + cdiDia / 100, 21) - 1) * 100;
        state.indices.cdiAnual = cdiAA;
        state.indices.cdiMensal = cdiAM;
      }
    }

    if (resIpca.ok) {
      const ipcaData = await resIpca.json();
      let fator12m = 1;
      ipcaData.forEach(item => {
        fator12m *= (1 + parseFloat(item.valor) / 100);
      });
      const ipca12m = (fator12m - 1) * 100;
      state.indices.ipcaAnualProj = ipca12m;
      state.indices.ipcaMensal = (Math.pow(fator12m, 1 / 12) - 1) * 100;
    }

    try {
      const year = new Date().getFullYear();
      const focusUrl = `https://olinda.bcb.gov.br/olinda/servico/Expectativas/versao/v1/odata/ExpectativasMercadoAnuais?$filter=Indicador%20eq%20'IPCA'%20and%20DataReferencia%20eq%20'${year}'&$top=1&$orderby=Data%20desc&$format=json`;
      const resFocus = await fetch(focusUrl);
      if (resFocus.ok) {
        const focusJson = await resFocus.json();
        if (focusJson.value && focusJson.value.length > 0) {
          const ipcaFocus = parseFloat(focusJson.value[0].Mediana);
          if (!isNaN(ipcaFocus)) {
            state.indices.ipcaAnualProj = ipcaFocus;
            state.indices.ipcaMensal = (Math.pow(1 + ipcaFocus / 100, 1 / 12) - 1) * 100;
          }
        }
      }
    } catch (_) {
      // Mantém acumulado 12m SGS se Olinda oscilar
    }

    state.indices.fonte = "BCB Oficial (SGS / Focus)";
    state.indices.atualizado = true;

    tickerEl.textContent =
      `BCB Oficial: CDI ${state.indices.cdiAnual.toFixed(2)}% a.a. (${state.indices.cdiMensal.toFixed(4)}% a.m.) | ` +
      `Selic ${state.indices.selicAnual.toFixed(2)}% a.a. | ` +
      `IPCA Proj. ${state.indices.ipcaAnualProj.toFixed(2)}% a.a. (${state.indices.ipcaMensal.toFixed(4)}% a.m.)`;
  } catch (err) {
    tickerEl.textContent =
      `Taxas de referência (Contingência): CDI ${state.indices.cdiAnual.toFixed(2)}% a.a. | Selic ${state.indices.selicAnual.toFixed(2)}% a.a. | IPCA ${state.indices.ipcaAnualProj.toFixed(2)}% a.a.`;
  }
}

// ============================================================================
// 3. MOTOR MATEMÁTICO FINANCEIRO (TABELA PRICE + CARÊNCIA REAL + IOF + SALDO CURVA)
// ============================================================================

function getEffectiveMonthlyRatePercent(tipoTaxa, taxaMensalDigitada) {
  const spread = Number(taxaMensalDigitada || 0) / 100;
  let indexMonthly = 0;

  if (tipoTaxa === "PREFIXADO") {
    return Number(taxaMensalDigitada || 0);
  }
  if (tipoTaxa === "CDI_MAIS") {
    indexMonthly = state.indices.cdiMensal / 100;
  } else if (tipoTaxa === "SELIC") {
    indexMonthly = state.indices.selicMensal / 100;
  } else if (tipoTaxa === "IPCA_MAIS") {
    indexMonthly = state.indices.ipcaMensal / 100;
  }

  return ((1 + indexMonthly) * (1 + spread) - 1) * 100;
}

function calculateOfficialIOF(principal, dataInicioISO, qtdParcelas, firstDueISO, monthlyRatePercent) {
  const ALIQUOTA_FLAT = 0.0038;     // 0,38%
  const ALIQUOTA_DIARIA = 0.000082; // 0,0082% ao dia
  const TETO_DIAS = 365;

  const unitSchedule = buildRawPriceSchedule(1, dataInicioISO, qtdParcelas, firstDueISO, monthlyRatePercent);
  const startDate = parseLocalDate(dataInicioISO);

  let fatorIOFDiario = 0;
  for (const p of unitSchedule) {
    const dueDate = parseLocalDate(p.data_vencimento);
    const diffDays = Math.max(0, diffDaysBetween(startDate, dueDate));
    const diasTributaveis = Math.min(TETO_DIAS, diffDays);
    fatorIOFDiario += p.valor_amortizacao * ALIQUOTA_DIARIA * diasTributaveis;
  }

  const aliquotaTotalEfetiva = ALIQUOTA_FLAT + fatorIOFDiario;
  const montanteFinanciado = aliquotaTotalEfetiva < 0.95
    ? principal / (1 - aliquotaTotalEfetiva)
    : principal * (1 + aliquotaTotalEfetiva);
  const valorIOF = Number((montanteFinanciado - principal).toFixed(2));

  return {
    valorIOF,
    montanteFinanciado: Number((principal + valorIOF).toFixed(2))
  };
}

function buildRawPriceSchedule(baseAmount, dataInicioISO, qtdParcelas, firstDueISO, monthlyRatePercent) {
  const i = monthlyRatePercent / 100;
  const dates = generateInstallmentDates(firstDueISO, qtdParcelas);
  const startDate = parseLocalDate(dataInicioISO || firstDueISO);
  const firstDueDate = parseLocalDate(dates[0]);

  const daysToFirst = Math.max(0, diffDaysBetween(startDate, firstDueDate));
  const gracePeriods = daysToFirst / 30;

  let pmt = 0;
  if (i === 0) {
    pmt = baseAmount / qtdParcelas;
  } else {
    let sumDiscountFactors = 0;
    for (let k = 1; k <= qtdParcelas; k++) {
      sumDiscountFactors += Math.pow(1 + i, -(gracePeriods + (k - 1)));
    }
    pmt = baseAmount / sumDiscountFactors;
  }

  let saldoDevedor = baseAmount;
  const parcelas = [];

  for (let n = 1; n <= qtdParcelas; n++) {
    const periodExponent = n === 1 ? gracePeriods : 1;
    const juros = saldoDevedor * (Math.pow(1 + i, periodExponent) - 1);
    let amortizacao = pmt - juros;
    let valorParcela = pmt;

    if (n === qtdParcelas) {
      amortizacao = saldoDevedor;
      valorParcela = amortizacao + juros;
    }

    saldoDevedor = Math.max(0, saldoDevedor - amortizacao);

    parcelas.push({
      numero_parcela: n,
      data_vencimento: dates[n - 1],
      valor_parcela: Number(valorParcela.toFixed(2)),
      valor_amortizacao: Number(amortizacao.toFixed(2)),
      valor_juros: Number(juros.toFixed(2)),
      paga: false,
      data_pagamento: null,
      valor_pago: null,
      editada_manualmente: false
    });
  }

  return parcelas;
}

function calculatePriceSchedule(principal, dataInicioISO, qtdParcelas, firstDueISO, monthlyRatePercent, cobrarIOF = false) {
  let valorIOF = 0;
  let baseFinanciada = principal;

  if (cobrarIOF && principal > 0) {
    const iofCalc = calculateOfficialIOF(principal, dataInicioISO, qtdParcelas, firstDueISO, monthlyRatePercent);
    valorIOF = iofCalc.valorIOF;
    baseFinanciada = iofCalc.montanteFinanciado;
  }

  const parcelas = buildRawPriceSchedule(baseFinanciada, dataInicioISO, qtdParcelas, firstDueISO, monthlyRatePercent);
  return { parcelas, valorIOF, baseFinanciada };
}

function evolveBalanceToDate(op, allInstallments, targetDateObj) {
  const startDate = parseLocalDate(op.data_inicio);
  const effectiveRatePercent = getEffectiveMonthlyRatePercent(op.tipo_taxa, op.taxa_mensal);
  const iMensal = effectiveRatePercent / 100;
  const baseFinanciada = Number(op.valor_principal || 0) + (op.cobrar_iof ? Number(op.valor_iof || 0) : 0);

  let saldoCurva = baseFinanciada;
  let dataCursor = startDate;

  const pagasOrdenadas = allInstallments
    .filter(p => p.paga)
    .map(p => ({
      dataEvento: parseLocalDate(p.data_pagamento || p.data_vencimento),
      valorAbatido: Number(p.valor_pago != null ? p.valor_pago : p.valor_parcela)
    }))
    .filter(pg => pg.dataEvento.getTime() <= targetDateObj.getTime())
    .sort((a, b) => a.dataEvento.getTime() - b.dataEvento.getTime());

  for (const pg of pagasOrdenadas) {
    const diasTrecho = Math.max(0, diffDaysBetween(dataCursor, pg.dataEvento));
    if (diasTrecho > 0 && iMensal > 0) {
      saldoCurva *= Math.pow(1 + iMensal, diasTrecho / 30);
    }
    saldoCurva = Math.max(0, saldoCurva - pg.valorAbatido);
    if (pg.dataEvento.getTime() > dataCursor.getTime()) {
      dataCursor = pg.dataEvento;
    }
  }

  const diasAteAlvo = Math.max(0, diffDaysBetween(dataCursor, targetDateObj));
  if (diasAteAlvo > 0 && iMensal > 0) {
    saldoCurva *= Math.pow(1 + iMensal, diasAteAlvo / 30);
  }

  return saldoCurva;
}

function computeOperationMetrics(op, parcelas) {
  const today = new Date();
  today.setHours(12, 0, 0, 0);

  const effectiveRatePercent = getEffectiveMonthlyRatePercent(op.tipo_taxa, op.taxa_mensal);
  const iMensal = effectiveRatePercent / 100;

  const sorted = [...parcelas].sort((a, b) => a.numero_parcela - b.numero_parcela);

  let pagasCount = 0;
  let saldoDevedorFinalNominal = 0;
  let proximoVencto = null;
  let hasOverdue = false;
  let valorParcelaReferencia = sorted.length > 0 ? Number(sorted[0].valor_parcela) : 0;

  for (const p of sorted) {
    if (p.paga) {
      pagasCount++;
      continue;
    }
    const valorNominal = Number(p.valor_parcela || 0);
    saldoDevedorFinalNominal += valorNominal;

    const venctoDate = parseLocalDate(p.data_vencimento);
    if (!proximoVencto) {
      proximoVencto = p.data_vencimento;
      valorParcelaReferencia = valorNominal;
    }
    if (diffDaysBetween(today, venctoDate) < 0) {
      hasOverdue = true;
    }
  }

  let status = "Ativa";
  if (pagasCount === sorted.length && sorted.length > 0) {
    status = "Quitada";
  } else if (hasOverdue) {
    status = "Em Atraso";
  }

  if (status === "Quitada") {
    return {
      status,
      pagasCount,
      totalParcelas: sorted.length,
      proximoVencto: null,
      valorParcelaReferencia,
      saldoDevedorAtual: 0,
      saldoDevedorFinal: 0,
      effectiveRatePercent,
      todayBreakdownMap: {}
    };
  }

  let saldoCurva = evolveBalanceToDate(op, sorted, today);

  const openItems = [];
  let sumRawToday = 0;

  for (const p of sorted) {
    if (p.paga) continue;
    const valorNominal = Number(p.valor_parcela || 0);
    const venctoDate = parseLocalDate(p.data_vencimento);
    const diffDays = diffDaysBetween(today, venctoDate);

    let rawTodayVal = valorNominal;
    if (iMensal > 0 && diffDays !== 0) {
      if (diffDays > 0) {
        rawTodayVal = valorNominal / Math.pow(1 + iMensal, diffDays / 30);
      } else {
        rawTodayVal = valorNominal * Math.pow(1 + iMensal, Math.abs(diffDays) / 30);
      }
    }

    openItems.push({
      id: p.id,
      valorNominal,
      diffDays,
      rawTodayVal
    });
    sumRawToday += rawTodayVal;
  }

  const saldoDevedorAtualFinal = Number(
    (hasOverdue
      ? Math.max(saldoCurva, sumRawToday)
      : (iMensal > 0 ? Math.min(saldoCurva, saldoDevedorFinalNominal) : saldoDevedorFinalNominal)
    ).toFixed(2)
  );

  const todayBreakdownMap = {};
  if (openItems.length > 0) {
    const scaleFactor = sumRawToday > 0 ? saldoDevedorAtualFinal / sumRawToday : 1;
    let accumulatedAssigned = 0;

    openItems.forEach((item, idx) => {
      let assignedVal = 0;
      if (idx === openItems.length - 1) {
        assignedVal = Number(Math.max(0, saldoDevedorAtualFinal - accumulatedAssigned).toFixed(2));
      } else {
        assignedVal = Number((item.rawTodayVal * scaleFactor).toFixed(2));
        accumulatedAssigned += assignedVal;
      }

      const delta = Number((assignedVal - item.valorNominal).toFixed(2));
      todayBreakdownMap[item.id] = {
        valorHoje: assignedVal,
        delta,
        isOverdue: item.diffDays < 0,
        daysDiff: Math.abs(item.diffDays)
      };
    });
  }

  return {
    status,
    pagasCount,
    totalParcelas: sorted.length,
    proximoVencto,
    valorParcelaReferencia,
    saldoDevedorAtual: saldoDevedorAtualFinal,
    saldoDevedorFinal: Number(saldoDevedorFinalNominal.toFixed(2)),
    effectiveRatePercent,
    todayBreakdownMap
  };
}

// ============================================================================
// 4. AUTENTICAÇÃO SUPABASE + BLOQUEIO APÓS 3 ERROS + DESBLOQUEIO POR E-MAIL
// ============================================================================

function setAuthAlert(elementId, message, type = "error") {
  const el = document.getElementById(elementId);
  el.textContent = message;
  el.className = `alert-box alert-${type}`;
  el.classList.remove("hidden");
}

function clearAuthAlerts() {
  ["login-alert", "signup-alert", "reset-alert"].forEach(id => {
    const el = document.getElementById(id);
    el.classList.add("hidden");
    el.textContent = "";
  });
}

function switchAuthTab(tab) {
  clearAuthAlerts();
  document.querySelectorAll(".tab-btn").forEach(b => {
    b.classList.toggle("active", b.dataset.tab === tab);
  });
  document.getElementById("form-login").classList.toggle("hidden", tab !== "login");
  document.getElementById("form-signup").classList.toggle("hidden", tab !== "signup");
  document.getElementById("form-reset-password").classList.add("hidden");
}

document.querySelectorAll(".tab-btn").forEach(btn => {
  btn.addEventListener("click", () => switchAuthTab(btn.dataset.tab));
});

document.querySelectorAll(".toggle-pass").forEach(btn => {
  btn.addEventListener("click", () => {
    const input = document.getElementById(btn.dataset.target);
    input.type = input.type === "password" ? "text" : "password";
  });
});

document.getElementById("form-signup").addEventListener("submit", async (e) => {
  e.preventDefault();
  clearAuthAlerts();

  const nome = document.getElementById("signup-name").value.trim();
  const email = document.getElementById("signup-email").value.trim().toLowerCase();
  const password = document.getElementById("signup-password").value;
  const confirm = document.getElementById("signup-password-confirm").value;

  if (password !== confirm) {
    setAuthAlert("signup-alert", "As senhas digitadas não coincidem.");
    return;
  }

  const btn = document.getElementById("btn-signup");
  btn.disabled = true;
  btn.textContent = "Cadastrando...";

  try {
    const { data, error } = await supabaseClient.auth.signUp({
      email,
      password,
      options: {
        emailRedirectTo: REDIRECT_URL,
        data: { nome }
      }
    });

    if (error) throw error;

    if (data.session) {
      showToast("Cadastro realizado com sucesso!");
    } else {
      setAuthAlert(
        "signup-alert",
        "Cadastro criado! Verifique sua caixa de entrada para confirmar o e-mail e fazer login.",
        "success"
      );
    }
  } catch (err) {
    setAuthAlert("signup-alert", err.message || "Erro ao realizar cadastro.");
  } finally {
    btn.disabled = false;
    btn.textContent = "Cadastrar e Entrar";
  }
});

document.getElementById("form-login").addEventListener("submit", async (e) => {
  e.preventDefault();
  clearAuthAlerts();

  const email = document.getElementById("login-email").value.trim().toLowerCase();
  const password = document.getElementById("login-password").value;
  const btn = document.getElementById("btn-login");

  btn.disabled = true;
  btn.textContent = "Verificando...";

  try {
    const { data: statusData } = await supabaseClient.rpc("cred_verificar_bloqueio", {
      p_email: email
    });

    if (statusData && statusData.bloqueado) {
      await supabaseClient.auth.resetPasswordForEmail(email, { redirectTo: REDIRECT_URL });
      setAuthAlert(
        "login-alert",
        "Acesso bloqueado por 3 tentativas incorretas. Enviamos um link para o seu e-mail para criar uma nova senha e desbloquear o acesso.",
        "warning"
      );
      return;
    }

    const { data, error } = await supabaseClient.auth.signInWithPassword({
      email,
      password
    });

    if (error) {
      const { data: failInfo } = await supabaseClient.rpc("cred_registrar_falha_login", {
        p_email: email
      });

      if (failInfo && failInfo.bloqueado) {
        await supabaseClient.auth.resetPasswordForEmail(email, { redirectTo: REDIRECT_URL });
        setAuthAlert(
          "login-alert",
          "Você errou a senha 3 vezes. Seu acesso foi bloqueado e um link foi enviado para o seu e-mail para criar uma nova senha e desbloquear.",
          "warning"
        );
      } else {
        const restantes = failInfo ? failInfo.restantes : "poucas";
        setAuthAlert(
          "login-alert",
          `E-mail ou senha inválidos. Tentativas restantes antes do bloqueio: ${restantes}.`,
          "error"
        );
      }
      return;
    }

    await supabaseClient.rpc("cred_resetar_bloqueio", { p_email: email });
    showToast("Bem-vindo ao Boonus Crédito!");
  } catch (err) {
    setAuthAlert("login-alert", err.message || "Falha na autenticação.");
  } finally {
    btn.disabled = false;
    btn.textContent = "Acessar Plataforma";
  }
});

document.getElementById("btn-forgot-password").addEventListener("click", async () => {
  clearAuthAlerts();
  const email = document.getElementById("login-email").value.trim().toLowerCase();
  if (!email) {
    setAuthAlert("login-alert", "Digite seu e-mail no campo acima para receber o link de redefinição e desbloqueio.", "warning");
    return;
  }

  const { error } = await supabaseClient.auth.resetPasswordForEmail(email, {
    redirectTo: REDIRECT_URL
  });

  if (error) {
    setAuthAlert("login-alert", error.message, "error");
  } else {
    setAuthAlert(
      "login-alert",
      `Link enviado para ${email}. Acesse seu e-mail e clique no link para definir uma nova senha e desbloquear sua conta.`,
      "success"
    );
  }
});

document.getElementById("form-reset-password").addEventListener("submit", async (e) => {
  e.preventDefault();
  clearAuthAlerts();

  const newPassword = document.getElementById("new-password").value;
  const confirm = document.getElementById("new-password-confirm").value;

  if (newPassword !== confirm) {
    setAuthAlert("reset-alert", "As senhas não coincidem.");
    return;
  }

  const btn = document.getElementById("btn-save-new-password");
  btn.disabled = true;
  btn.textContent = "Desbloqueando...";

  try {
    const { data, error } = await supabaseClient.auth.updateUser({
      password: newPassword
    });

    if (error) throw error;

    const userEmail = data.user?.email;
    if (userEmail) {
      await supabaseClient.rpc("cred_resetar_bloqueio", { p_email: userEmail });
    }

    state.isRecoveryMode = false;
    showToast("Nova senha salva e acesso desbloqueado com sucesso!");
    enterApp(data.user);
  } catch (err) {
    setAuthAlert("reset-alert", err.message || "Erro ao atualizar senha.");
  } finally {
    btn.disabled = false;
    btn.textContent = "Salvar Nova Senha e Desbloquear";
  }
});

document.getElementById("btn-logout").addEventListener("click", async () => {
  await supabaseClient.auth.signOut();
  state.user = null;
  state.operations = [];
  document.getElementById("app-view").classList.add("hidden");
  document.getElementById("auth-view").classList.remove("hidden");
});

// ============================================================================
// 5. NAVEGAÇÃO PRINCIPAL (CARTEIRA VS. EQUIPE) E ESCOPO DE OPERAÇÕES
// ============================================================================

async function activateMainSection(section) {
  document.querySelectorAll(".main-nav-btn").forEach(b => {
    b.classList.toggle("active", b.dataset.section === section);
  });
  document.getElementById("section-carteira").classList.toggle("hidden", section !== "carteira");
  document.getElementById("section-equipe").classList.toggle("hidden", section !== "equipe");

  if (section === "equipe") {
    await loadTeamSection();
  }
}

function activateOperationsScope(scope) {
  state.currentScope = scope;
  document.querySelectorAll(".scope-btn").forEach(b => {
    b.classList.toggle("active", b.dataset.scope === scope);
  });
  renderOperationsTable();
}

document.addEventListener("click", async (e) => {
  const navBtn = e.target.closest(".main-nav-btn");
  if (navBtn) {
    e.preventDefault();
    await activateMainSection(navBtn.dataset.section);
    return;
  }

  const scopeBtn = e.target.closest(".scope-btn");
  if (scopeBtn) {
    e.preventDefault();
    activateOperationsScope(scopeBtn.dataset.scope);
    return;
  }

  const pdfBtn = e.target.closest("#btn-export-pdf");
  if (pdfBtn) {
    e.preventDefault();
    e.stopPropagation();
    generateOperationPDF();
    return;
  }
});

async function enterApp(user) {
  state.user = user;
  document.getElementById("auth-view").classList.add("hidden");
  document.getElementById("app-view").classList.remove("hidden");
  document.getElementById("user-display").textContent = user.email;

  try {
    await supabaseClient.rpc("cred_vincular_convites_usuario");
  } catch (_) {
    // Ignora caso a função ainda não tenha sido criada no SQL
  }

  await fetchOfficialBCBIndices();
  await loadOperations();
}

async function loadOperations() {
  const tbody = document.getElementById("operations-tbody");
  tbody.innerHTML = `<tr><td colspan="11" class="empty-state">Carregando operações...</td></tr>`;

  // Busca permissões compartilhadas comigo (incluindo e-mail do gestor Master)
  state.sharedPermissionsMap = {};
  try {
    const { data: sharedPerms } = await supabaseClient
      .from("CRED_operacoes_permissoes")
      .select("operacao_id, nivel_acesso, convidado_email, CRED_convites_equipe(master_email)")
      .ilike("convidado_email", state.user.email);

    if (sharedPerms) {
      sharedPerms.forEach(sp => {
        const masterMail = sp.CRED_convites_equipe ? sp.CRED_convites_equipe.master_email : "Gestor Master";
        state.sharedPermissionsMap[sp.operacao_id] = {
          nivel_acesso: sp.nivel_acesso,
          master_email: masterMail
        };
      });
    }
  } catch (_) {
    // Tabela de permissões opcional até rodar o SQL
  }

  const { data: ops, error: opErr } = await supabaseClient
    .from("CRED_operacoes")
    .select("*")
    .order("data_inicio", { ascending: false });

  if (opErr) {
    showToast("Erro ao carregar operações: " + opErr.message);
    return;
  }

  if (!ops || ops.length === 0) {
    state.operations = [];
    renderOperationsTable();
    return;
  }

  const opIds = ops.map(o => o.id);
  const { data: allParcelas, error: parcErr } = await supabaseClient
    .from("CRED_parcelas")
    .select("*")
    .in("operacao_id", opIds)
    .order("numero_parcela", { ascending: true });

  if (parcErr) {
    showToast("Erro ao carregar parcelas: " + parcErr.message);
    return;
  }

  state.operations = ops.map(op => {
    const parcelas = (allParcelas || []).filter(p => p.operacao_id === op.id);
    const metrics = computeOperationMetrics(op, parcelas);

    // Se a operação está no mapa de compartilhadas comigo e não pertence ao meu user_id, é compartilhada;
    // caso contrário, pertence ao próprio usuário Master logado.
    const sharedInfo = state.sharedPermissionsMap[op.id];
    const isSharedWithMe = Boolean(sharedInfo && op.user_id !== state.user.id);
    const isOwner = !isSharedWithMe;
    const accessLevel = isOwner ? "MASTER" : sharedInfo.nivel_acesso;

    return {
      ...op,
      isOwner,
      accessLevel, // "MASTER" | "EDICAO" | "CONSULTA"
      masterEmail: isOwner ? state.user.email : (sharedInfo.master_email || "Gestor Master"),
      parcelas,
      metrics
    };
  });

  // Se o usuário logado é apenas convidado (0 próprias e >=1 compartilhada), abre direto em "Compartilhadas Comigo"
  const minhasCount = state.operations.filter(o => o.isOwner).length;
  const compCount = state.operations.filter(o => !o.isOwner).length;
  if (minhasCount === 0 && compCount > 0 && state.currentScope === "MINHAS") {
    state.currentScope = "COMPARTILHADAS";
    document.querySelectorAll(".scope-btn").forEach(b => {
      b.classList.toggle("active", b.dataset.scope === "COMPARTILHADAS");
    });
  }

  renderOperationsTable();
}

function formatIndexerLabel(op) {
  const taxa = Number(op.taxa_mensal || 0);
  const iofTag = op.cobrar_iof ? " + IOF" : "";
  if (op.tipo_taxa === "PREFIXADO") {
    return `Pré ${taxa.toFixed(2)}% a.m.${iofTag}`;
  }
  if (op.tipo_taxa === "CDI_MAIS") {
    return (taxa === 0 ? "100% CDI" : `CDI + ${taxa.toFixed(2)}% a.m.`) + iofTag;
  }
  if (op.tipo_taxa === "SELIC") {
    return (taxa === 0 ? "100% Selic" : `Selic + ${taxa.toFixed(2)}% a.m.`) + iofTag;
  }
  if (op.tipo_taxa === "IPCA_MAIS") {
    return (taxa === 0 ? "100% IPCA" : `IPCA + ${taxa.toFixed(2)}% a.m.`) + iofTag;
  }
  return op.tipo_taxa + iofTag;
}

function renderOperationsTable() {
  const tbody = document.getElementById("operations-tbody");
  const filterText = document.getElementById("search-op").value.trim().toLowerCase();

  const minhasOps = state.operations.filter(op => op.isOwner);
  const compartilhadasOps = state.operations.filter(op => !op.isOwner);

  document.getElementById("count-minhas").textContent = String(minhasOps.length);
  document.getElementById("count-compartilhadas").textContent = String(compartilhadasOps.length);

  const isSharedView = state.currentScope === "COMPARTILHADAS";
  document.getElementById("th-owner-col").classList.toggle("hidden", !isSharedView);

  const scopeList = isSharedView ? compartilhadasOps : minhasOps;
  const filtered = scopeList.filter(op =>
    op.nome_operacao.toLowerCase().includes(filterText) ||
    (op.masterEmail && op.masterEmail.toLowerCase().includes(filterText))
  );

  // Atualiza KPIs com base na visão selecionada (Minhas ou Compartilhadas)
  let totalPrincipal = 0;
  let totalSaldoAtual = 0;
  let totalSaldoFinal = 0;
  let ativasCount = 0;

  scopeList.forEach(op => {
    totalPrincipal += Number(op.valor_principal || 0);
    totalSaldoAtual += op.metrics.saldoDevedorAtual;
    totalSaldoFinal += op.metrics.saldoDevedorFinal;
    if (op.metrics.status !== "Quitada") ativasCount++;
  });

  document.getElementById("kpi-principal").textContent = formatCurrency(totalPrincipal);
  document.getElementById("kpi-saldo-atual").textContent = formatCurrency(totalSaldoAtual);
  document.getElementById("kpi-saldo-final").textContent = formatCurrency(totalSaldoFinal);
  document.getElementById("kpi-ativas").textContent = String(ativasCount);

  const colSpanCount = isSharedView ? 11 : 10;

  if (filtered.length === 0) {
    const emptyMsg = !isSharedView
      ? `Nenhuma operação própria encontrada. Clique em <strong>+ Nova Operação</strong> para cadastrar.`
      : `Nenhuma operação compartilhada com você até o momento.`;
    tbody.innerHTML = `<tr><td colspan="${colSpanCount}" class="empty-state">${emptyMsg}</td></tr>`;
    return;
  }

  tbody.innerHTML = filtered.map(op => {
    const m = op.metrics;
    const statusClass =
      m.status === "Quitada" ? "status-quitada" :
      m.status === "Em Atraso" ? "status-atrasada" : "status-ativa";

    const isPos = op.tipo_taxa !== "PREFIXADO";
    const projTag = isPos && m.status !== "Quitada" ? ` <small title="Considera projeção oficial BCB">*</small>` : "";

    const permBadge = !op.isOwner
      ? `<br><span class="shared-tag">${op.accessLevel === "EDICAO" ? "✏️ Pode Editar" : "👁️ Somente Consulta"}</span>`
      : "";

    const ownerColHtml = isSharedView
      ? `<td><small style="color:#475569;font-weight:500;">${escapeHTML(op.masterEmail)}</small></td>`
      : "";

    return `
      <tr class="clickable-row" data-op-id="${op.id}">
        <td><span class="status-badge ${statusClass}">${m.status}</span></td>
        <td>${formatDateBR(op.data_inicio)}</td>
        <td><strong>${escapeHTML(op.nome_operacao)}</strong>${permBadge}</td>
        ${ownerColHtml}
        <td>${formatIndexerLabel(op)}</td>
        <td class="text-right">${formatCurrency(op.valor_principal)}</td>
        <td class="text-right">${formatCurrency(m.valorParcelaReferencia)}</td>
        <td class="text-center"><strong>${m.pagasCount}</strong> / ${m.totalParcelas}</td>
        <td class="text-center">${m.proximoVencto ? formatDateBR(m.proximoVencto) : "Quitada"}</td>
        <td class="text-right text-gold"><strong>${formatCurrency(m.saldoDevedorAtual)}</strong></td>
        <td class="text-right"><strong>${formatCurrency(m.saldoDevedorFinal)}</strong>${projTag}</td>
      </tr>
    `;
  }).join("");

  tbody.querySelectorAll("tr.clickable-row").forEach(row => {
    row.addEventListener("click", () => openOperationDetails(row.dataset.opId));
  });
}

document.getElementById("search-op").addEventListener("input", renderOperationsTable);

// ============================================================================
// 6. ABA EQUIPE: CONVIDAR USUÁRIOS E GERENCIAR PERMISSÕES GRANULARES
// ============================================================================

async function loadTeamSection() {
  const listEl = document.getElementById("team-members-list");
  listEl.innerHTML = `<div class="empty-state">Carregando membros da equipe...</div>`;

  const { data: members, error } = await supabaseClient
    .from("CRED_convites_equipe")
    .select("*")
    .eq("master_id", state.user.id)
    .order("criado_em", { ascending: false });

  if (error) {
    listEl.innerHTML = `<div class="alert-box alert-error">Execute o script SQL de compartilhamento no Supabase para ativar a aba Equipe (${error.message}).</div>`;
    return;
  }

  state.teamMembers = members || [];

  const { data: perms } = await supabaseClient
    .from("CRED_operacoes_permissoes")
    .select("*")
    .eq("master_id", state.user.id);

  state.teamPermissions = perms || [];

  renderTeamMembersList();
  if (state.selectedInviteId) {
    renderPermissionsTableForMember(state.selectedInviteId);
  }
}

function getInviteLink(email) {
  return `${REDIRECT_URL}?convite=${encodeURIComponent(email)}`;
}

function getMailtoInviteHref(member) {
  const inviteUrl = getInviteLink(member.convidado_email);
  const subject = encodeURIComponent("Convite de Acesso - Boonus Gestão de Crédito");
  const body = encodeURIComponent(
    `Olá ${member.convidado_nome},\n\n` +
    `Você foi convidado(a) para acessar operações de crédito compartilhadas na plataforma Boonus Crédito.\n\n` +
    `Para realizar seu cadastro e visualizar as operações compartilhadas, acesse o link abaixo:\n` +
    `${inviteUrl}\n\n` +
    `Importante: utilize este mesmo e-mail (${member.convidado_email}) ao fazer o seu Primeiro Acesso.`
  );
  return `mailto:${member.convidado_email}?subject=${subject}&body=${body}`;
}

function renderTeamMembersList() {
  const listEl = document.getElementById("team-members-list");

  if (state.teamMembers.length === 0) {
    listEl.innerHTML = `<div class="empty-state">Nenhum membro convidado ainda.</div>`;
    return;
  }

  listEl.innerHTML = state.teamMembers.map(m => {
    const isSelected = m.id === state.selectedInviteId;
    const statusClass = m.status === "Ativo" ? "status-quitada" : "status-pendente";
    const sharedCount = state.teamPermissions.filter(p => p.convite_id === m.id).length;

    return `
      <div class="member-card ${isSelected ? "selected" : ""}" data-member-id="${m.id}">
        <div class="member-card-top">
          <div>
            <strong>${escapeHTML(m.convidado_nome)}</strong>
            <small>${escapeHTML(m.convidado_email)}</small>
          </div>
          <span class="status-badge ${statusClass}">${m.status}</span>
        </div>
        <div style="font-size:0.75rem;color:#475569;">
          Operações liberadas: <strong>${sharedCount}</strong>
        </div>
        <div class="member-actions">
          <button type="button" class="btn btn-outline btn-xs btn-copy-invite" data-email="${escapeHTML(m.convidado_email)}">
            📋 Copiar Link
          </button>
          <a href="${getMailtoInviteHref(m)}" class="btn btn-primary btn-xs" onclick="event.stopPropagation();">
            ✉️ Enviar E-mail
          </a>
          <button type="button" class="btn btn-danger btn-xs btn-remove-member" data-id="${m.id}" data-nome="${escapeHTML(m.convidado_nome)}">
            Remover
          </button>
        </div>
      </div>
    `;
  }).join("");

  listEl.querySelectorAll(".member-card").forEach(card => {
    card.addEventListener("click", () => {
      state.selectedInviteId = card.dataset.memberId;
      renderTeamMembersList();
      renderPermissionsTableForMember(state.selectedInviteId);
    });
  });

  listEl.querySelectorAll(".btn-copy-invite").forEach(btn => {
    btn.addEventListener("click", async (e) => {
      e.stopPropagation();
      const link = getInviteLink(btn.dataset.email);
      await navigator.clipboard.writeText(link);
      showToast("Link de convite copiado! Envie ao convidado.");
    });
  });

  listEl.querySelectorAll(".btn-remove-member").forEach(btn => {
    btn.addEventListener("click", async (e) => {
      e.stopPropagation();
      if (!confirm(`Remover "${btn.dataset.nome}" da equipe e revogar todos os acessos dele?`)) return;
      const { error } = await supabaseClient
        .from("CRED_convites_equipe")
        .delete()
        .eq("id", btn.dataset.id);

      if (error) {
        showToast("Erro ao remover membro: " + error.message);
        return;
      }

      if (state.selectedInviteId === btn.dataset.id) {
        state.selectedInviteId = null;
        document.getElementById("permissions-table-wrapper").classList.add("hidden");
        document.getElementById("btn-save-permissions").classList.add("hidden");
        document.getElementById("permissions-empty-state").classList.remove("hidden");
      }

      showToast("Membro removido da equipe.");
      await loadTeamSection();
    });
  });
}

document.getElementById("form-invite-member").addEventListener("submit", async (e) => {
  e.preventDefault();

  const nome = document.getElementById("invite-name").value.trim();
  const email = document.getElementById("invite-email").value.trim().toLowerCase();

  if (email === state.user.email.toLowerCase()) {
    showToast("Você já é o proprietário Master desta conta.");
    return;
  }

  const btn = document.getElementById("btn-send-invite");
  btn.disabled = true;
  btn.textContent = "Cadastrando...";

  try {
    const { data, error } = await supabaseClient
      .from("CRED_convites_equipe")
      .upsert(
        {
          master_id: state.user.id,
          master_email: state.user.email,
          convidado_nome: nome,
          convidado_email: email
        },
        { onConflict: "master_id,convidado_email" }
      )
      .select()
      .single();

    if (error) throw error;

    document.getElementById("form-invite-member").reset();
    state.selectedInviteId = data.id;
    showToast(`Convite registrado para ${nome}! Defina as operações permitidas ao lado.`);
    await loadTeamSection();
  } catch (err) {
    showToast("Erro ao registrar convite: " + err.message);
  } finally {
    btn.disabled = false;
    btn.textContent = "+ Cadastrar Convite e Gerar Link";
  }
});

function renderPermissionsTableForMember(inviteId) {
  const member = state.teamMembers.find(m => m.id === inviteId);
  if (!member) return;

  const emptyEl = document.getElementById("permissions-empty-state");
  const wrapperEl = document.getElementById("permissions-table-wrapper");
  const saveBtn = document.getElementById("btn-save-permissions");
  const tbody = document.getElementById("permissions-tbody");

  document.getElementById("perm-panel-title").textContent = `Permissões de ${member.convidado_nome}`;
  document.getElementById("perm-panel-sub").textContent =
    `E-mail: ${member.convidado_email} — Escolha para cada operação ativa se terá Consulta ou Edição`;

  const activeOwnOps = state.operations.filter(
    op => op.isOwner && op.metrics.status !== "Quitada"
  );

  if (activeOwnOps.length === 0) {
    wrapperEl.classList.add("hidden");
    saveBtn.classList.add("hidden");
    emptyEl.textContent = "Você ainda não possui operações ativas cadastradas para compartilhar.";
    emptyEl.classList.remove("hidden");
    return;
  }

  emptyEl.classList.add("hidden");
  wrapperEl.classList.remove("hidden");
  saveBtn.classList.remove("hidden");

  tbody.innerHTML = activeOwnOps.map(op => {
    const existing = state.teamPermissions.find(
      p => p.convite_id === member.id && p.operacao_id === op.id
    );
    const currentLevel = existing ? existing.nivel_acesso : "NENHUM";
    const selectClass =
      currentLevel === "CONSULTA" ? "perm-select perm-consulta" :
      currentLevel === "EDICAO" ? "perm-select perm-edicao" : "perm-select";

    return `
      <tr>
        <td><strong>${escapeHTML(op.nome_operacao)}</strong></td>
        <td>${formatDateBR(op.data_inicio)}</td>
        <td class="text-right">${formatCurrency(op.valor_principal)}</td>
        <td class="text-right">
          <select class="${selectClass}" data-op-id="${op.id}">
            <option value="NENHUM" ${currentLevel === "NENHUM" ? "selected" : ""}>Sem Acesso</option>
            <option value="CONSULTA" ${currentLevel === "CONSULTA" ? "selected" : ""}>👁️ Apenas Consulta</option>
            <option value="EDICAO" ${currentLevel === "EDICAO" ? "selected" : ""}>✏️ Consulta e Edição</option>
          </select>
        </td>
      </tr>
    `;
  }).join("");

  tbody.querySelectorAll(".perm-select").forEach(sel => {
    sel.addEventListener("change", () => {
      sel.className =
        sel.value === "CONSULTA" ? "perm-select perm-consulta" :
        sel.value === "EDICAO" ? "perm-select perm-edicao" : "perm-select";
    });
  });
}

document.getElementById("btn-save-permissions").addEventListener("click", async () => {
  const member = state.teamMembers.find(m => m.id === state.selectedInviteId);
  if (!member) return;

  const btn = document.getElementById("btn-save-permissions");
  btn.disabled = true;
  btn.textContent = "Salvando...";

  try {
    const selects = document.querySelectorAll("#permissions-tbody .perm-select");
    const toUpsert = [];
    const toDeleteOpIds = [];

    selects.forEach(sel => {
      const opId = sel.dataset.opId;
      const val = sel.value;
      if (val === "NENHUM") {
        toDeleteOpIds.push(opId);
      } else {
        toUpsert.push({
          operacao_id: opId,
          master_id: state.user.id,
          convite_id: member.id,
          convidado_email: member.convidado_email,
          convidado_user_id: member.convidado_user_id || null,
          nivel_acesso: val,
          atualizado_em: new Date().toISOString()
        });
      }
    });

    if (toDeleteOpIds.length > 0) {
      const { error: delErr } = await supabaseClient
        .from("CRED_operacoes_permissoes")
        .delete()
        .eq("convite_id", member.id)
        .in("operacao_id", toDeleteOpIds);
      if (delErr) throw delErr;
    }

    if (toUpsert.length > 0) {
      const { error: upErr } = await supabaseClient
        .from("CRED_operacoes_permissoes")
        .upsert(toUpsert, { onConflict: "operacao_id,convidado_email" });
      if (upErr) throw upErr;
    }

    showToast(`Permissões de ${member.convidado_nome} atualizadas com sucesso!`);
    await loadTeamSection();
  } catch (err) {
    showToast("Erro ao salvar permissões: " + err.message);
  } finally {
    btn.disabled = false;
    btn.textContent = "Salvar Permissões";
  }
});

// ============================================================================
// 7. NOVA OPERAÇÃO (DATAS dd/mm/aaaa, +30 DIAS ÚTEIS, IOF OFICIAL E PREVIEW)
// ============================================================================

const modalNewOp = document.getElementById("modal-new-op");
const inputDataInicio = document.getElementById("op-data-inicio");
const inputPrimeiroVencto = document.getElementById("op-primeiro-vencto");
const selectTipoTaxa = document.getElementById("op-tipo-taxa");
const inputTaxa = document.getElementById("op-taxa");
const chkCobrarIOF = document.getElementById("op-cobrar-iof");

document.getElementById("btn-open-new-op").addEventListener("click", () => {
  const todayISO = toISODate(new Date());
  document.getElementById("form-new-op").reset();
  inputDataInicio.value = formatDateBR(todayISO);
  inputPrimeiroVencto.value = suggestFirstPaymentDateBR(todayISO);
  selectTipoTaxa.value = "PREFIXADO";
  inputTaxa.value = "1.50";
  chkCobrarIOF.checked = true;
  updateTaxaFieldUI();
  updateSimulationPreview();
  modalNewOp.classList.remove("hidden");
});

inputDataInicio.addEventListener("input", () => {
  const iso = brDateToISO(inputDataInicio.value);
  if (iso) {
    inputPrimeiroVencto.value = suggestFirstPaymentDateBR(iso);
  }
  updateSimulationPreview();
});

function updateTaxaFieldUI() {
  const tipo = selectTipoTaxa.value;
  const label = document.getElementById("label-op-taxa");
  const hint = document.getElementById("hint-op-taxa");

  if (tipo === "PREFIXADO") {
    label.textContent = "Taxa Pré-fixada (% a.m.)";
    hint.textContent = "Informe a taxa mensal contratada (ex: 1.50 para 1,50% a.m.).";
    if (Number(inputTaxa.value) === 0) inputTaxa.value = "1.50";
  } else if (tipo === "CDI_MAIS") {
    label.textContent = "Taxa Adicional ao CDI (% a.m.)";
    hint.textContent = "Para 100% do CDI, mantenha 0.00. Para CDI + spread mensal, informe o adicional.";
    inputTaxa.value = "0.00";
  } else if (tipo === "SELIC") {
    label.textContent = "Taxa Adicional à Selic (% a.m.)";
    hint.textContent = "Para 100% da Selic oficial BCB, mantenha 0.00.";
    inputTaxa.value = "0.00";
  } else if (tipo === "IPCA_MAIS") {
    label.textContent = "Taxa Adicional ao IPCA (% a.m.)";
    hint.textContent = "Para 100% do IPCA, mantenha 0.00. Para IPCA + juro real mensal, informe o adicional.";
    inputTaxa.value = "0.00";
  }
}

selectTipoTaxa.addEventListener("change", () => {
  updateTaxaFieldUI();
  updateSimulationPreview();
});

chkCobrarIOF.addEventListener("change", updateSimulationPreview);

["op-principal", "op-qtd-parcelas", "op-primeiro-vencto", "op-taxa"].forEach(id => {
  document.getElementById(id).addEventListener("input", updateSimulationPreview);
});

document.getElementById("op-principal").addEventListener("blur", (e) => {
  const val = parseBRLInput(e.target.value);
  if (val > 0) {
    e.target.value = val.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }
  updateSimulationPreview();
});

function updateSimulationPreview() {
  const principal = parseBRLInput(document.getElementById("op-principal").value);
  const qtd = parseInt(document.getElementById("op-qtd-parcelas").value, 10) || 1;
  const dataInicioISO = brDateToISO(inputDataInicio.value) || toISODate(new Date());
  const venctoISO = brDateToISO(inputPrimeiroVencto.value) || brDateToISO(suggestFirstPaymentDateBR(dataInicioISO));
  const tipo = selectTipoTaxa.value;
  const taxaDigitada = parseFloat(inputTaxa.value) || 0;
  const cobrarIOF = chkCobrarIOF.checked;

  const effectiveRate = getEffectiveMonthlyRatePercent(tipo, taxaDigitada);
  const badge = document.getElementById("sim-badge-tipo");
  const obs = document.getElementById("sim-observacao");
  const iofBanner = document.getElementById("sim-iof-banner");

  iofBanner.classList.toggle("hidden", !cobrarIOF);

  if (tipo === "PREFIXADO") {
    badge.textContent = `Pré-fixado (${effectiveRate.toFixed(4)}% a.m.)`;
    obs.textContent =
      "Operação pré-fixada: os valores de parcela, custo total e saldo final total são exatos e fixos até o vencimento.";
  } else {
    badge.textContent = `Pós-fixado Proj. (${effectiveRate.toFixed(4)}% a.m.)`;
    obs.textContent =
      `Observação (Pós-fixado): Os valores futuros consideram as projeções e fechamentos oficiais do Banco Central (${state.indices.fonte}) e serão recalculados conforme a divulgação oficial de cada período.`;
  }

  if (principal <= 0) {
    document.getElementById("sim-iof-valor").textContent = "R$ 0,00";
    document.getElementById("sim-parcela").textContent = "R$ 0,00";
    document.getElementById("sim-custo-total").textContent = "R$ 0,00";
    document.getElementById("sim-saldo-final").textContent = "R$ 0,00";
    return;
  }

  const { parcelas, valorIOF } = calculatePriceSchedule(
    principal,
    dataInicioISO,
    qtd,
    venctoISO,
    effectiveRate,
    cobrarIOF
  );

  const saldoFinalTotal = parcelas.reduce((acc, p) => acc + p.valor_parcela, 0);
  const custoTotalEncargos = Math.max(0, saldoFinalTotal - principal);

  document.getElementById("sim-iof-valor").textContent = formatCurrency(valorIOF);
  document.getElementById("sim-parcela").textContent = formatCurrency(parcelas[0].valor_parcela);
  document.getElementById("sim-custo-total").textContent = formatCurrency(custoTotalEncargos);
  document.getElementById("sim-saldo-final").textContent = formatCurrency(saldoFinalTotal);
}

document.getElementById("form-new-op").addEventListener("submit", async (e) => {
  e.preventDefault();

  const nome = document.getElementById("op-nome").value.trim();
  const principal = parseBRLInput(document.getElementById("op-principal").value);
  const dataInicioISO = brDateToISO(inputDataInicio.value);
  const qtdParcelas = parseInt(document.getElementById("op-qtd-parcelas").value, 10);
  const primeiroVenctoISO = brDateToISO(inputPrimeiroVencto.value);
  const tipoTaxa = selectTipoTaxa.value;
  const taxaMensal = parseFloat(inputTaxa.value) || 0;
  const cobrarIOF = chkCobrarIOF.checked;

  if (!dataInicioISO || !primeiroVenctoISO) {
    showToast("Informe datas válidas no formato dd/mm/aaaa.");
    return;
  }

  if (principal <= 0 || qtdParcelas < 1) {
    showToast("Informe um valor principal e quantidade de parcelas válidos.");
    return;
  }

  const btn = document.getElementById("btn-save-op");
  btn.disabled = true;
  btn.textContent = "Gravando...";

  try {
    const effectiveRate = getEffectiveMonthlyRatePercent(tipoTaxa, taxaMensal);
    const { parcelas: schedule, valorIOF } = calculatePriceSchedule(
      principal,
      dataInicioISO,
      qtdParcelas,
      primeiroVenctoISO,
      effectiveRate,
      cobrarIOF
    );

    let indiceRef = 0;
    if (tipoTaxa === "CDI_MAIS") indiceRef = state.indices.cdiMensal;
    if (tipoTaxa === "SELIC") indiceRef = state.indices.selicMensal;
    if (tipoTaxa === "IPCA_MAIS") indiceRef = state.indices.ipcaMensal;

    const { data: opInserted, error: opErr } = await supabaseClient
      .from("CRED_operacoes")
      .insert({
        user_id: state.user.id,
        nome_operacao: nome,
        valor_principal: principal,
        data_inicio: dataInicioISO,
        qtd_parcelas: qtdParcelas,
        data_primeiro_vencto: primeiroVenctoISO,
        tipo_taxa: tipoTaxa,
        taxa_mensal: taxaMensal,
        indice_referencia_no_cadastro: indiceRef,
        cobrar_iof: cobrarIOF,
        valor_iof: valorIOF
      })
      .select()
      .single();

    if (opErr) throw opErr;

    const parcelasPayload = schedule.map(p => ({
      operacao_id: opInserted.id,
      user_id: state.user.id,
      ...p
    }));

    const { error: parcErr } = await supabaseClient
      .from("CRED_parcelas")
      .insert(parcelasPayload);

    if (parcErr) throw parcErr;

    modalNewOp.classList.add("hidden");
    showToast(`Operação "${nome}" cadastrada com sucesso!`);
    await loadOperations();
  } catch (err) {
    showToast("Erro ao salvar operação: " + err.message);
  } finally {
    btn.disabled = false;
    btn.textContent = "Salvar Operação";
  }
});

// ============================================================================
// 8. DETALHES DA OPERAÇÃO, PDF EXECUTIVO E EDIÇÃO PARCELA A PARCELA
// ============================================================================

const modalDetails = document.getElementById("modal-op-details");
const modalEditInst = document.getElementById("modal-edit-installment");

function openOperationDetails(opId) {
  state.currentOpId = opId;
  const op = state.operations.find(o => o.id === opId);
  if (!op) return;

  const canEdit = op.isOwner || op.accessLevel === "EDICAO";
  const canDelete = op.isOwner;

  document.getElementById("btn-delete-op").classList.toggle("hidden", !canDelete);
  document.getElementById("th-edit-col").classList.toggle("hidden", !canEdit);

  const m = op.metrics;
  document.getElementById("detail-op-title").textContent = op.nome_operacao;
  const accessSubtitle = !op.isOwner
    ? ` | Gestor: ${op.masterEmail} (${canEdit ? "Consulta e Edição" : "Somente Consulta"})`
    : "";
  document.getElementById("detail-op-subtitle").textContent =
    `Início: ${formatDateBR(op.data_inicio)} | ${formatIndexerLabel(op)} | ${m.totalParcelas} parcelas${accessSubtitle}`;

  document.getElementById("det-principal").textContent = formatCurrency(op.valor_principal);

  const iofCard = document.getElementById("det-iof-card");
  if (op.cobrar_iof && Number(op.valor_iof) > 0) {
    iofCard.classList.remove("hidden");
    document.getElementById("det-iof").textContent = formatCurrency(op.valor_iof);
  } else {
    iofCard.classList.add("hidden");
  }

  document.getElementById("det-progresso").textContent = `${m.pagasCount} / ${m.totalParcelas}`;
  document.getElementById("det-saldo-atual").textContent = formatCurrency(m.saldoDevedorAtual);
  document.getElementById("det-saldo-final").textContent = formatCurrency(m.saldoDevedorFinal);

  const avisoEl = document.getElementById("det-projecao-aviso");
  const iofResumoTexto = op.cobrar_iof
    ? ` IOF oficial cobrado e financiado: ${formatCurrency(op.valor_iof)} (0,38% flat + 0,0082% a.d. até 365 dias).`
    : " Operação isenta / sem cobrança de IOF.";

  if (op.tipo_taxa !== "PREFIXADO") {
    avisoEl.textContent =
      `Operação pós-fixada (${formatIndexerLabel(op)}): o Saldo Devedor Final e o desconto a valor presente utilizam as projeções e fechamentos oficiais do Banco Central (${state.indices.fonte}).${iofResumoTexto}`;
    avisoEl.classList.remove("hidden");
  } else {
    const somaParcelas = op.parcelas.reduce((acc, p) => acc + Number(p.valor_parcela), 0);
    const custoTotal = Math.max(0, somaParcelas - Number(op.valor_principal));
    avisoEl.textContent =
      `Operação pré-fixada: Custo total de encargos de ${formatCurrency(custoTotal)} e Saldo Final Total do contrato de ${formatCurrency(somaParcelas)}.${iofResumoTexto}`;
    avisoEl.classList.remove("hidden");
  }

  const tbody = document.getElementById("installments-tbody");
  const tfoot = document.getElementById("installments-tfoot");
  const sorted = [...op.parcelas].sort((a, b) => a.numero_parcela - b.numero_parcela);

  let sumNominalAbertas = 0;
  let sumValorPago = 0;
  let sumValorHoje = 0;

  tbody.innerHTML = sorted.map(p => {
    const todayInfo = m.todayBreakdownMap ? m.todayBreakdownMap[p.id] : null;
    const isOverdue = !p.paga && todayInfo && todayInfo.isOverdue;

    if (p.paga) {
      sumValorPago += Number(p.valor_pago != null ? p.valor_pago : p.valor_parcela);
    } else {
      sumNominalAbertas += Number(p.valor_parcela || 0);
      if (todayInfo) {
        sumValorHoje += todayInfo.valorHoje;
      }
    }

    const statusHtml = p.paga
      ? `<span class="status-badge status-quitada">Paga</span>`
      : isOverdue
        ? `<span class="status-badge status-atrasada">Vencida</span>`
        : `<span class="status-badge status-ativa">Em Aberto</span>`;

    let todayCellHtml = `<span style="color:#9ca3af;">Quitada</span>`;
    if (!p.paga && todayInfo) {
      let subHtml = "";
      if (todayInfo.delta < -0.005) {
        subHtml = `<span class="today-pay-sub sub-discount">Desc. antecip.: -${formatCurrency(Math.abs(todayInfo.delta))}</span>`;
      } else if (todayInfo.delta > 0.005) {
        subHtml = `<span class="today-pay-sub sub-interest">Juros atraso (${todayInfo.daysDiff}d): +${formatCurrency(todayInfo.delta)}</span>`;
      } else {
        subHtml = `<span class="today-pay-sub" style="color:#6b7280;">Vence hoje</span>`;
      }

      todayCellHtml = `
        <div class="today-pay-cell">
          <span class="today-pay-main">${formatCurrency(todayInfo.valorHoje)}</span>
          ${subHtml}
        </div>
      `;
    }

    const editColHtml = canEdit
      ? `<td class="text-center">
           <button type="button" class="icon-edit-btn" data-inst-id="${p.id}" title="Editar parcela ${p.numero_parcela}">
             ✏️
           </button>
         </td>`
      : "";

    return `
      <tr>
        <td class="text-center"><strong>${p.numero_parcela}</strong></td>
        <td>${formatDateBR(p.data_vencimento)}</td>
        <td class="text-right">${formatCurrency(p.valor_parcela)}</td>
        <td class="text-right">${p.valor_pago != null ? formatCurrency(p.valor_pago) : "-"}</td>
        <td>${p.data_pagamento ? formatDateBR(p.data_pagamento) : "-"}</td>
        <td class="text-center">${statusHtml}</td>
        <td class="text-right">${todayCellHtml}</td>
        ${editColHtml}
      </tr>
    `;
  }).join("");

  tfoot.innerHTML = `
    <tr>
      <td colspan="2">Total Pendente / Pago</td>
      <td class="text-right" title="Saldo Devedor Final (Fluxo Normal)">${formatCurrency(sumNominalAbertas)}</td>
      <td class="text-right">${formatCurrency(sumValorPago)}</td>
      <td colspan="2"></td>
      <td class="text-right text-gold" title="Igual ao Saldo Devedor Atual (Antecipação)">${formatCurrency(sumValorHoje)}</td>
      ${canEdit ? "<td></td>" : ""}
    </tr>
  `;

  if (canEdit) {
    tbody.querySelectorAll(".icon-edit-btn").forEach(btn => {
      btn.addEventListener("click", () => openEditInstallmentModal(btn.dataset.instId));
    });
  }

  modalDetails.classList.remove("hidden");
}

function generateOperationPDF() {
  const op = state.operations.find(o => o.id === state.currentOpId);
  if (!op) {
    showToast("Nenhuma operação selecionada para gerar PDF.");
    return;
  }

  const m = op.metrics;
  const sorted = [...op.parcelas].sort((a, b) => a.numero_parcela - b.numero_parcela);

  const now = new Date();
  const dataEmissao = `${formatDateBR(toISODate(now))} às ${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
  const safeFileName = (op.nome_operacao.replace(/[^a-zA-Z0-9À-ÿ _-]/g, "").trim() || "Operacao").replace(/\s+/g, "_");

  let sumNominalAbertas = 0;
  let sumValorPago = 0;
  let sumValorHoje = 0;

  const rowsHtml = sorted.map(p => {
    const todayInfo = m.todayBreakdownMap ? m.todayBreakdownMap[p.id] : null;
    const isOverdue = !p.paga && todayInfo && todayInfo.isOverdue;

    if (p.paga) {
      sumValorPago += Number(p.valor_pago != null ? p.valor_pago : p.valor_parcela);
    } else {
      sumNominalAbertas += Number(p.valor_parcela || 0);
      if (todayInfo) sumValorHoje += todayInfo.valorHoje;
    }

    const statusText = p.paga ? "Paga" : isOverdue ? "Vencida" : "Em Aberto";
    const statusColor = p.paga ? "#065f46" : isOverdue ? "#dc2626" : "#1e40af";
    let todayText = "Quitada";
    if (!p.paga && todayInfo) {
      if (todayInfo.delta < -0.005) {
        todayText = `${formatCurrency(todayInfo.valorHoje)} <br><small style="color:#059669;">(Desc: -${formatCurrency(Math.abs(todayInfo.delta))})</small>`;
      } else if (todayInfo.delta > 0.005) {
        todayText = `${formatCurrency(todayInfo.valorHoje)} <br><small style="color:#dc2626;">(Juros ${todayInfo.daysDiff}d: +${formatCurrency(todayInfo.delta)})</small>`;
      } else {
        todayText = formatCurrency(todayInfo.valorHoje);
      }
    }

    return `
      <tr>
        <td style="text-align:center;"><strong>${p.numero_parcela}</strong></td>
        <td>${formatDateBR(p.data_vencimento)}</td>
        <td style="text-align:right;">${formatCurrency(p.valor_parcela)}</td>
        <td style="text-align:right;">${p.valor_pago != null ? formatCurrency(p.valor_pago) : "-"}</td>
        <td>${p.data_pagamento ? formatDateBR(p.data_pagamento) : "-"}</td>
        <td style="text-align:center;color:${statusColor};font-weight:600;">${statusText}</td>
        <td style="text-align:right;"><strong>${todayText}</strong></td>
      </tr>
    `;
  }).join("");

  const iofInfo = op.cobrar_iof && Number(op.valor_iof) > 0
    ? ` | IOF Oficial Cobrado (Financiado): ${formatCurrency(op.valor_iof)}`
    : " | Sem cobrança de IOF";

  const obsTexto = op.tipo_taxa !== "PREFIXADO"
    ? `Operação pós-fixada (${formatIndexerLabel(op)}): valores futuros e liquidação antecipada calculados com base nos fechamentos e projeções oficiais do Banco Central (${state.indices.fonte}).${iofInfo}`
    : `Operação pré-fixada (${formatIndexerLabel(op)}): valores contratuais fixos e desconto a valor presente pela taxa efetiva contratada.${iofInfo}`;

  const reportHtml = `
    <!DOCTYPE html>
    <html lang="pt-BR">
    <head>
      <meta charset="UTF-8" />
      <title>Boonus_Credito_${safeFileName}</title>
      <style>
        * { box-sizing: border-box; font-family: Arial, Helvetica, sans-serif; }
        body { margin: 18px; color: #111827; background: #ffffff; }
        .no-print-bar {
          background: #f1f5f9; border: 1px solid #cbd5e1; padding: 10px 14px;
          border-radius: 8px; margin-bottom: 16px; display: flex;
          justify-content: space-between; align-items: center;
        }
        .btn-print {
          background: #0b192c; color: #ffffff; border: none; padding: 8px 16px;
          border-radius: 6px; font-weight: bold; cursor: pointer; font-size: 13px;
        }
        .header {
          display: flex; justify-content: space-between; align-items: center;
          background: #0b192c; color: #ffffff; padding: 16px 20px;
          border-radius: 8px; border-bottom: 3px solid #d4af37; margin-bottom: 14px;
          -webkit-print-color-adjust: exact; print-color-adjust: exact;
        }
        .badge {
          display: inline-block; color: #d4af37; font-weight: bold; font-size: 11px;
          letter-spacing: 1.5px; border: 1px solid #d4af37; padding: 2px 8px;
          border-radius: 4px; margin-bottom: 6px;
        }
        .header h1 { font-size: 18px; margin: 0; }
        .meta { text-align: right; font-size: 12px; color: #e2e8f0; line-height: 1.5; }
        .kpis { display: grid; grid-template-columns: repeat(4, 1fr); gap: 10px; margin-bottom: 12px; }
        .kpi {
          border: 1px solid #cbd5e1; background: #f8fafc; padding: 10px 12px; border-radius: 6px;
          -webkit-print-color-adjust: exact; print-color-adjust: exact;
        }
        .kpi span { display: block; font-size: 10px; text-transform: uppercase; color: #4b5563; margin-bottom: 3px; }
        .kpi strong { font-size: 13px; color: #0b192c; }
        .note {
          background: #eff6ff; border: 1px solid #bfdbfe; color: #1e3a8a;
          padding: 9px 12px; border-radius: 6px; font-size: 11px; margin-bottom: 14px; line-height: 1.4;
          -webkit-print-color-adjust: exact; print-color-adjust: exact;
        }
        table { width: 100%; border-collapse: collapse; font-size: 11px; }
        th {
          background: #0b192c; color: #ffffff; padding: 8px; text-align: left;
          -webkit-print-color-adjust: exact; print-color-adjust: exact;
        }
        td { padding: 6px 8px; border-bottom: 1px solid #e5e7eb; }
        tr:nth-child(even) td { background: #f9fafb; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
        tfoot td {
          background: #f1f5f9; border-top: 2px solid #0b192c; font-weight: bold; padding: 8px;
          -webkit-print-color-adjust: exact; print-color-adjust: exact;
        }
        .footer {
          margin-top: 16px; font-size: 10px; color: #6b7280; text-align: center;
          border-top: 1px solid #e5e7eb; padding-top: 8px;
        }
        @media print {
          .no-print-bar { display: none !important; }
          body { margin: 0; }
        }
      </style>
    </head>
    <body>
      <div class="no-print-bar">
        <span>Extrato pronto. Se a janela de impressão não abrir automaticamente, clique ao lado:</span>
        <button class="btn-print" onclick="window.print()">Salvar como PDF / Imprimir</button>
      </div>

      <div class="header">
        <div>
          <div class="badge">BOONUS CRÉDITO</div>
          <h1>Extrato de Operação: ${escapeHTML(op.nome_operacao)}</h1>
        </div>
        <div class="meta">
          <div><strong>Data Início:</strong> ${formatDateBR(op.data_inicio)}</div>
          <div><strong>Indexador:</strong> ${formatIndexerLabel(op)}</div>
          <div><strong>Emissão:</strong> ${dataEmissao}</div>
        </div>
      </div>

      <div class="kpis">
        <div class="kpi">
          <span>Principal Liberado</span>
          <strong>${formatCurrency(op.valor_principal)}</strong>
        </div>
        <div class="kpi">
          <span>Parcelas Pagas / Total</span>
          <strong>${m.pagasCount} / ${m.totalParcelas} (${m.status})</strong>
        </div>
        <div class="kpi">
          <span>Saldo Devedor Atual (Antecipação)</span>
          <strong style="color:#a17f1a;">${formatCurrency(m.saldoDevedorAtual)}</strong>
        </div>
        <div class="kpi">
          <span>Saldo Devedor Final (Normal)</span>
          <strong>${formatCurrency(m.saldoDevedorFinal)}</strong>
        </div>
      </div>

      <div class="note">${obsTexto}</div>

      <table>
        <thead>
          <tr>
            <th style="text-align:center;">Nº</th>
            <th>Vencimento</th>
            <th style="text-align:right;">Valor Parcela</th>
            <th style="text-align:right;">Valor Pago</th>
            <th>Data Pgto</th>
            <th style="text-align:center;">Status</th>
            <th style="text-align:right;">Valor p/ Pgto Hoje</th>
          </tr>
        </thead>
        <tbody>${rowsHtml}</tbody>
        <tfoot>
          <tr>
            <td colspan="2">Total Pendente / Pago</td>
            <td style="text-align:right;">${formatCurrency(sumNominalAbertas)}</td>
            <td style="text-align:right;">${formatCurrency(sumValorPago)}</td>
            <td colspan="2"></td>
            <td style="text-align:right;color:#a17f1a;">${formatCurrency(sumValorHoje)}</td>
          </tr>
        </tfoot>
      </table>

      <div class="footer">
        Documento gerado eletronicamente pela plataforma Boonus Crédito (boonus.app.br/credito) em ${dataEmissao}.
      </div>

      <script>
        window.onload = function() {
          setTimeout(function() { window.print(); }, 250);
        };
      </script>
    </body>
    </html>
  `;

  const printWin = window.open("", "_blank");
  if (printWin) {
    printWin.document.open();
    printWin.document.write(reportHtml);
    printWin.document.close();
  } else {
    showToast("Pop-up bloqueado pelo navegador. Autorize pop-ups para gerar o PDF.");
    const printArea = document.getElementById("print-report-area");
    printArea.innerHTML = reportHtml;
    window.print();
  }
}

// ============================================================================
// EDIÇÃO DE PARCELA INDIVIDUAL E RECÁLCULO FUTURO
// ============================================================================

const chkPaga = document.getElementById("edit-inst-paga");
const paidFields = document.getElementById("paid-fields");
const selectRecalcMode = document.getElementById("edit-inst-recalc-mode");
const recalcModeHint = document.getElementById("recalc-mode-hint");
const paymentDiffStatus = document.getElementById("payment-diff-status");

function updatePaymentDifferenceFeedback() {
  if (!chkPaga.checked) {
    paymentDiffStatus.textContent = "";
    return;
  }
  const valorParcela = parseBRLInput(document.getElementById("edit-inst-valor").value);
  const valorPago = parseBRLInput(document.getElementById("edit-inst-valor-pago").value);
  const diff = valorPago - valorParcela;

  if (Math.abs(diff) < 0.01) {
    paymentDiffStatus.textContent = "Pagamento integral (sem diferença em relação ao previsto).";
    paymentDiffStatus.style.color = "#059669";
  } else if (diff < 0) {
    paymentDiffStatus.textContent = `Pagamento a menor de ${formatCurrency(Math.abs(diff))}. Escolha abaixo como tratar a diferença nas parcelas futuras:`;
    paymentDiffStatus.style.color = "#d97706";
  } else {
    paymentDiffStatus.textContent = `Amortização extra de ${formatCurrency(diff)}. Escolha abaixo como abater nas parcelas futuras:`;
    paymentDiffStatus.style.color = "#1e40af";
  }
}

selectRecalcMode.addEventListener("change", () => {
  const mode = selectRecalcMode.value;
  if (mode === "RECALC_PARCELA") {
    recalcModeHint.textContent =
      "Redistribui o saldo remanescente na data do pagamento entre as parcelas futuras pela Tabela Price, mantendo o prazo final.";
  } else if (mode === "ABATER_PRAZO") {
    recalcModeHint.textContent =
      "Mantém o valor atual das próximas prestações e abate/ajusta a diferença nas últimas parcelas do contrato.";
  } else {
    recalcModeHint.textContent =
      "Salva apenas o pagamento desta parcela sem alterar o valor das demais parcelas em aberto.";
  }
});

chkPaga.addEventListener("change", () => {
  paidFields.classList.toggle("hidden", !chkPaga.checked);
  if (chkPaga.checked) {
    if (!document.getElementById("edit-inst-data-pgto").value) {
      document.getElementById("edit-inst-data-pgto").value = formatDateBR(toISODate(new Date()));
    }
    if (!document.getElementById("edit-inst-valor-pago").value) {
      document.getElementById("edit-inst-valor-pago").value = document.getElementById("edit-inst-valor").value;
    }
  }
  updatePaymentDifferenceFeedback();
});

document.getElementById("edit-inst-valor").addEventListener("input", updatePaymentDifferenceFeedback);
document.getElementById("edit-inst-valor-pago").addEventListener("input", updatePaymentDifferenceFeedback);

function openEditInstallmentModal(instId) {
  const op = state.operations.find(o => o.id === state.currentOpId);
  if (!op) return;
  const inst = op.parcelas.find(p => p.id === instId);
  if (!inst) return;

  document.getElementById("edit-inst-id").value = inst.id;
  document.getElementById("edit-inst-title").textContent = `Editar Parcela #${inst.numero_parcela} (${op.nome_operacao})`;
  document.getElementById("edit-inst-vencto").value = formatDateBR(inst.data_vencimento);
  document.getElementById("edit-inst-valor").value = Number(inst.valor_parcela).toLocaleString("pt-BR", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  });

  chkPaga.checked = Boolean(inst.paga);
  paidFields.classList.toggle("hidden", !inst.paga);
  document.getElementById("edit-inst-data-pgto").value = inst.data_pagamento
    ? formatDateBR(inst.data_pagamento)
    : formatDateBR(toISODate(new Date()));
  document.getElementById("edit-inst-valor-pago").value =
    inst.valor_pago != null
      ? Number(inst.valor_pago).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })
      : Number(inst.valor_parcela).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

  selectRecalcMode.value = "RECALC_PARCELA";
  updatePaymentDifferenceFeedback();
  modalEditInst.classList.remove("hidden");
}

async function applyFutureInstallmentsRecalculation(op, updatedInstallmentsList, paymentDateISO, mode) {
  const openInstallments = updatedInstallmentsList
    .filter(p => !p.paga)
    .sort((a, b) => a.numero_parcela - b.numero_parcela);

  if (openInstallments.length === 0 || mode === "NAO_RECALCULAR") return;

  const paymentDateObj = parseLocalDate(paymentDateISO);
  const effectiveRatePercent = getEffectiveMonthlyRatePercent(op.tipo_taxa, op.taxa_mensal);
  const iMensal = effectiveRatePercent / 100;

  const remainingBalance = evolveBalanceToDate(op, updatedInstallmentsList, paymentDateObj);

  if (mode === "RECALC_PARCELA") {
    const firstOpenDueDate = parseLocalDate(openInstallments[0].data_vencimento);
    const daysToFirstOpen = Math.max(0, diffDaysBetween(paymentDateObj, firstOpenDueDate));
    const gracePeriods = daysToFirstOpen / 30;
    const nOpen = openInstallments.length;

    let newPmt = 0;
    if (remainingBalance <= 0.01) {
      newPmt = 0;
    } else if (iMensal === 0) {
      newPmt = remainingBalance / nOpen;
    } else {
      let sumDiscount = 0;
      for (let k = 1; k <= nOpen; k++) {
        sumDiscount += Math.pow(1 + iMensal, -(gracePeriods + (k - 1)));
      }
      newPmt = remainingBalance / sumDiscount;
    }

    let saldo = remainingBalance;
    for (let idx = 0; idx < nOpen; idx++) {
      const inst = openInstallments[idx];
      const exp = idx === 0 ? gracePeriods : 1;
      const juros = saldo * (Math.pow(1 + iMensal, exp) - 1);
      let amort = newPmt - juros;
      let valParc = newPmt;

      if (idx === nOpen - 1) {
        amort = saldo;
        valParc = amort + juros;
      }
      saldo = Math.max(0, saldo - amort);

      await supabaseClient
        .from("CRED_parcelas")
        .update({
          valor_parcela: Number(Math.max(0, valParc).toFixed(2)),
          valor_amortizacao: Number(Math.max(0, amort).toFixed(2)),
          valor_juros: Number(Math.max(0, juros).toFixed(2)),
          editada_manualmente: true,
          atualizado_em: new Date().toISOString()
        })
        .eq("id", inst.id);
    }
    return;
  }

  if (mode === "ABATER_PRAZO") {
    const standardPmt = Number(openInstallments[0].valor_parcela || 0);
    let saldo = remainingBalance;
    let cursorDate = paymentDateObj;
    const toDeleteIds = [];

    for (let idx = 0; idx < openInstallments.length; idx++) {
      const inst = openInstallments[idx];
      const dueDate = parseLocalDate(inst.data_vencimento);
      const days = Math.max(0, diffDaysBetween(cursorDate, dueDate));
      const juros = iMensal > 0 ? saldo * (Math.pow(1 + iMensal, days / 30) - 1) : 0;
      const saldoComJuros = saldo + juros;

      if (saldoComJuros <= 0.01) {
        toDeleteIds.push(inst.id);
        continue;
      }

      if (idx < openInstallments.length - 1) {
        if (saldoComJuros <= standardPmt + 0.01) {
          const amort = saldo;
          await supabaseClient
            .from("CRED_parcelas")
            .update({
              valor_parcela: Number(saldoComJuros.toFixed(2)),
              valor_amortizacao: Number(amort.toFixed(2)),
              valor_juros: Number(juros.toFixed(2)),
              editada_manualmente: true,
              atualizado_em: new Date().toISOString()
            })
            .eq("id", inst.id);
          saldo = 0;
        } else {
          const amort = standardPmt - juros;
          saldo = Math.max(0, saldoComJuros - standardPmt);
          await supabaseClient
            .from("CRED_parcelas")
            .update({
              valor_parcela: Number(standardPmt.toFixed(2)),
              valor_amortizacao: Number(amort.toFixed(2)),
              valor_juros: Number(juros.toFixed(2)),
              editada_manualmente: true,
              atualizado_em: new Date().toISOString()
            })
            .eq("id", inst.id);
        }
      } else {
        await supabaseClient
          .from("CRED_parcelas")
          .update({
            valor_parcela: Number(saldoComJuros.toFixed(2)),
            valor_amortizacao: Number(saldo.toFixed(2)),
            valor_juros: Number(juros.toFixed(2)),
            editada_manualmente: true,
            atualizado_em: new Date().toISOString()
          })
          .eq("id", inst.id);
        saldo = 0;
      }

      cursorDate = dueDate;
    }

    if (toDeleteIds.length > 0) {
      await supabaseClient
        .from("CRED_parcelas")
        .delete()
        .in("id", toDeleteIds);
    }
  }
}

document.getElementById("form-edit-installment").addEventListener("submit", async (e) => {
  e.preventDefault();

  const instId = document.getElementById("edit-inst-id").value;
  const venctoISO = brDateToISO(document.getElementById("edit-inst-vencto").value);
  const valorParcela = parseBRLInput(document.getElementById("edit-inst-valor").value);
  const paga = chkPaga.checked;
  const dataPgtoStr = document.getElementById("edit-inst-data-pgto").value;
  const dataPgtoISO = paga ? brDateToISO(dataPgtoStr) : null;
  const valorPago = paga ? parseBRLInput(document.getElementById("edit-inst-valor-pago").value) : null;
  const recalcMode = selectRecalcMode.value;

  if (!venctoISO || (paga && !dataPgtoISO)) {
    showToast("Informe datas válidas no formato dd/mm/aaaa.");
    return;
  }

  const btn = document.getElementById("btn-save-inst");
  btn.disabled = true;
  btn.textContent = "Salvando...";

  try {
    const { error } = await supabaseClient
      .from("CRED_parcelas")
      .update({
        data_vencimento: venctoISO,
        valor_parcela: valorParcela,
        paga,
        data_pagamento: dataPgtoISO,
        valor_pago: valorPago,
        editada_manualmente: true,
        atualizado_em: new Date().toISOString()
      })
      .eq("id", instId);

    if (error) throw error;

    const op = state.operations.find(o => o.id === state.currentOpId);
    if (op && paga && Math.abs((valorPago || 0) - valorParcela) >= 0.01 && recalcMode !== "NAO_RECALCULAR") {
      const updatedList = op.parcelas.map(p =>
        p.id === instId
          ? { ...p, data_vencimento: venctoISO, valor_parcela: valorParcela, paga: true, data_pagamento: dataPgtoISO, valor_pago: valorPago }
          : p
      );
      await applyFutureInstallmentsRecalculation(op, updatedList, dataPgtoISO, recalcMode);
    }

    modalEditInst.classList.add("hidden");
    showToast("Parcela salva e cronograma atualizado com sucesso!");
    await loadOperations();
    openOperationDetails(state.currentOpId);
  } catch (err) {
    showToast("Erro ao atualizar parcela: " + err.message);
  } finally {
    btn.disabled = false;
    btn.textContent = "Salvar Parcela";
  }
});

document.getElementById("btn-delete-op").addEventListener("click", async () => {
  const op = state.operations.find(o => o.id === state.currentOpId);
  if (!op || !op.isOwner) return;
  if (!confirm(`Deseja realmente excluir a operação "${op.nome_operacao}" e todas as suas parcelas?`)) return;

  const { error } = await supabaseClient
    .from("CRED_operacoes")
    .delete()
    .eq("id", op.id);

  if (error) {
    showToast("Erro ao excluir operação: " + error.message);
    return;
  }

  modalDetails.classList.add("hidden");
  showToast("Operação excluída.");
  await loadOperations();
});

document.querySelectorAll("[data-close]").forEach(btn => {
  btn.addEventListener("click", () => {
    document.getElementById(btn.dataset.close).classList.add("hidden");
  });
});

// ============================================================================
// 9. INICIALIZAÇÃO, DETECÇÃO DE CONVITE (?convite=) E RECUPERAÇÃO DE SENHA
// ============================================================================

supabaseClient.auth.onAuthStateChange(async (event, session) => {
  if (event === "PASSWORD_RECOVERY") {
    state.isRecoveryMode = true;
    document.getElementById("app-view").classList.add("hidden");
    document.getElementById("auth-view").classList.remove("hidden");
    document.getElementById("auth-tabs").classList.add("hidden");
    document.getElementById("form-login").classList.add("hidden");
    document.getElementById("form-signup").classList.add("hidden");
    document.getElementById("form-reset-password").classList.remove("hidden");
    return;
  }

  if (session && session.user && !state.isRecoveryMode) {
    const { data: statusData } = await supabaseClient.rpc("cred_verificar_bloqueio", {
      p_email: session.user.email
    });

    if (statusData && statusData.bloqueado) {
      await supabaseClient.auth.signOut();
      return;
    }

    await enterApp(session.user);
  }
});

(async function init() {
  const params = new URLSearchParams(window.location.search);
  const invitedEmail = params.get("convite");

  if (invitedEmail) {
    switchAuthTab("signup");
    const signupEmailInput = document.getElementById("signup-email");
    signupEmailInput.value = invitedEmail.trim().toLowerCase();
    signupEmailInput.readOnly = true;
    document.getElementById("invite-welcome-banner").classList.remove("hidden");
  }

  const hash = window.location.hash || "";
  if (hash.includes("type=recovery")) {
    state.isRecoveryMode = true;
    document.getElementById("auth-tabs").classList.add("hidden");
    document.getElementById("form-login").classList.add("hidden");
    document.getElementById("form-signup").classList.add("hidden");
    document.getElementById("form-reset-password").classList.remove("hidden");
    return;
  }

  const { data } = await supabaseClient.auth.getSession();
  if (data.session && data.session.user) {
    await enterApp(data.session.user);
  }
})();
