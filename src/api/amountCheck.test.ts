import assert from "node:assert/strict";
import { test } from "node:test";
import { checkExpenseAgainstInvoice, netSpentCent } from "./amountCheck.ts";

test("支出和发票相等，通过", () => {
  assert.deepEqual(checkExpenseAgainstInvoice(10000, 10000), { level: "ok", diffCent: 0 });
});

test("差额正好 10 分，通过并提示微小差额", () => {
  assert.deepEqual(checkExpenseAgainstInvoice(10000, 9990), { level: "ok-note", diffCent: 10 });
  assert.deepEqual(checkExpenseAgainstInvoice(9990, 10000), { level: "ok-note", diffCent: 10 });
});

test("支出比发票少 11 分，红项", () => {
  assert.deepEqual(checkExpenseAgainstInvoice(10000, 9989), { level: "error", diffCent: 11 });
});

test("支出比发票多 11 分，黄项", () => {
  assert.deepEqual(checkExpenseAgainstInvoice(10000, 10011), { level: "warning", diffCent: 11 });
});

test("发票金额还是 0，先不比对", () => {
  assert.deepEqual(checkExpenseAgainstInvoice(0, 5000), { level: "skip", diffCent: 0 });
  assert.deepEqual(checkExpenseAgainstInvoice(-1, 5000), { level: "skip", diffCent: 0 });
});

test("退款不进入发票比对；净支出另算", () => {
  const invoice = 10000;
  const expense = 10000;
  const refund = 2000;
  assert.equal(checkExpenseAgainstInvoice(invoice, expense).level, "ok");
  assert.equal(netSpentCent(expense, refund), 8000);
  // 若误把净支出拿去对发票，100 元发票对 80 元净额会变成红项
  assert.equal(checkExpenseAgainstInvoice(invoice, netSpentCent(expense, refund)).level, "error");
});
