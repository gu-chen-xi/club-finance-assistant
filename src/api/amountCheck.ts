// 金额规则只放这里。Flow.vue 负责取数和展示。
// 单位一律是分。

/** 发票合计与支出凭证合计允许的差额。10 分 = 0.1 元。 */
export const TOLERANCE_CENT = 10;

export type AmountLevel = "skip" | "ok" | "ok-note" | "error" | "warning";

export interface AmountCheck {
  level: AmountLevel;
  /** |发票合计 − 支出凭证合计|，单位分。发票金额还没填（≤0）时为 0，level 为 skip。 */
  diffCent: number;
}

/**
 * 发票合计 vs 支出凭证合计。
 * 支出凭证合计不要把退款减进去。退款另走 netSpentCent，只用于展示和归档。
 * 发票合计 ≤ 0：还没填金额，先不比对。
 * 差额 ≤ 10 分：通过；差额不为 0 时 level 为 ok-note。
 * 支出 < 发票且差额 > 10 分：error。支出 > 发票且差额 > 10 分：warning。
 */
export function checkExpenseAgainstInvoice(invoiceCent: number, expenseCent: number): AmountCheck {
  if (invoiceCent <= 0) return { level: "skip", diffCent: 0 };
  const diff = invoiceCent - expenseCent;
  const diffCent = Math.abs(diff);
  if (diffCent <= TOLERANCE_CENT) {
    return { level: diff === 0 ? "ok" : "ok-note", diffCent };
  }
  if (diff > TOLERANCE_CENT) return { level: "error", diffCent };
  return { level: "warning", diffCent };
}

/** 归档进总账的实际支出（分）= 支出凭证合计 − 退款凭证合计。不参与体检红黄项。 */
export function netSpentCent(expenseCent: number, refundCent: number): number {
  return expenseCent - refundCent;
}
