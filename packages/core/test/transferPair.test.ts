import { describe, expect, test } from "bun:test";
import { openBunDb } from "../src/drivers/bun";
import { migrate } from "../src/schema";
import { createAccount, createTransaction, getRow, listRows } from "../src/repo";
import {
  accountForNumber, approvePending, last4, learnAccountNumber, pairTransferLeg, pairTransferLegs, readBankRef, refsPair,
  SYNTH_SOURCE, separateTransfer, transferOrigin, undoSeparate, updateTransfer, writeBankRef,
} from "../src/transferPair";

function seed() {
  const db = openBunDb(); migrate(db);
  const usd = createAccount(db, { name: "PKO USD", currency: "USD" });
  const pln = createAccount(db, { name: "PKO PLN", currency: "PLN" });
  return { db, usd, pln };
}

function leg(db: ReturnType<typeof openBunDb>, account_id: string, amount_minor: number, ref: { own?: string; other?: string; balance?: number; fx?: { minor: number; currency: string } }, date = "2026-10-05T10:00:00+02:00", payee = "OLEKSANDR K") {
  return createTransaction(db, { account_id, date, amount_minor, payee, pending: 1, source: "shortcut", bank_ref: writeBankRef(ref), notes: "PRZELEW IKO NA NUMER RACHUNKU", tag_ids: '["trip"]', category_id: null });
}

describe("bank refs", () => {
  test("last four digits of whatever the bank masks with", () => {
    expect(last4("27..5837")).toBe("5837");
    expect(last4("••5837")).toBe("5837");
    expect(last4("12")).toBeNull();
    expect(readBankRef(writeBankRef({ own: "84..3203", other: "27..5837", balance: 300000 }))).toEqual({ own: "3203", other: "5837", balance: 300000 });
    expect(writeBankRef({})).toBeNull();
    expect(readBankRef("not json")).toBeNull();
  });

  test("two notifications pair only when every number both print agrees", () => {
    expect(refsPair({ own: "3203", other: "5837" }, { own: "5837", other: "3203" })).toBe(true);
    expect(refsPair({ own: "3203", other: "5837" }, { own: "5837" })).toBe(true);
    expect(refsPair({ own: "3203", other: "5837" }, { own: "5837", other: "9999" })).toBe(false);
    expect(refsPair({ own: "3203" }, { own: "5837" })).toBe(false);
    expect(refsPair({ other: "5837" }, { other: "3203" })).toBe(false);
  });
});

describe("pairing the two notifications of one transfer", () => {
  test("debit first, credit later, across currencies: one pending transfer, both ids kept", () => {
    const { db, usd, pln } = seed();
    const out = leg(db, usd.id, -50000, { own: "3203", other: "5837", balance: 300000 });
    expect(pairTransferLeg(db, out.id)).toBeNull();
    const inn = leg(db, pln.id, 188275, { own: "5837", other: "3203", balance: 206391 }, "2026-10-05T10:03:00+02:00");
    const r = pairTransferLeg(db, inn.id);
    expect(r?.kind).toBe("paired");
    const a = getRow(db, "transactions", out.id)!, b = getRow(db, "transactions", inn.id)!;
    expect(a.transfer_id).toBe(b.transfer_id);
    expect(a.transfer_id).not.toBeNull();
    expect([a.pending, b.pending]).toEqual([1, 1]);
    expect(a.amount_minor).toBe(-50000);
    expect(b.amount_minor).toBe(188275);
    expect(a.entered_amount_minor).toBe(188275);
    expect(a.entered_currency).toBe("PLN");
    expect(a.exchange_rate).toBeCloseTo(3.7655, 4);
    expect(b.entered_currency).toBe("USD");
    expect(b.exchange_rate).toBeCloseTo(1 / 3.7655, 6);
    expect(a.tag_ids).toBe("[]");
    expect(a.category_id).toBeNull();
    expect(a.payee).toBe("OLEKSANDR K");
    expect(listRows(db, "transactions", "deleted=0")).toHaveLength(2);
  });

  test("credit first, debit later pairs the same way", () => {
    const { db, usd, pln } = seed();
    const inn = leg(db, pln.id, 188275, { own: "5837", other: "3203" });
    expect(pairTransferLeg(db, inn.id)).toBeNull();
    const out = leg(db, usd.id, -50000, { own: "3203", other: "5837" }, "2026-10-05T10:01:00+02:00");
    expect(pairTransferLeg(db, out.id)?.kind).toBe("paired");
    expect(getRow(db, "transactions", inn.id)!.transfer_id).toBe(getRow(db, "transactions", out.id)!.transfer_id);
  });

  test("the sweep pairs legs written while the app was closed, and writes nothing twice", () => {
    const { db, usd, pln } = seed();
    leg(db, usd.id, -50000, { own: "3203", other: "5837" });
    leg(db, pln.id, 188275, { own: "5837", other: "3203" }, "2026-10-05T10:02:00+02:00");
    const now = new Date("2026-10-05T12:00:00+02:00");
    expect(pairTransferLegs(db, now)).toBe(1);
    expect(pairTransferLegs(db, now)).toBe(0);
    expect(new Set(listRows(db, "transactions", "deleted=0").map((r) => r.transfer_id)).size).toBe(1);
  });

  test("same currency, same amount", () => {
    const db = openBunDb(); migrate(db);
    const a = createAccount(db, { name: "A", currency: "PLN" }), b = createAccount(db, { name: "B", currency: "PLN" });
    const out = leg(db, a.id, -10000, { own: "1111", other: "2222" });
    const inn = leg(db, b.id, 10000, { own: "2222", other: "1111" });
    expect(pairTransferLeg(db, inn.id)?.kind).toBe("paired");
    const x = getRow(db, "transactions", out.id)!;
    expect(x.entered_amount_minor).toBeNull();
    expect(x.exchange_rate).toBeNull();
  });

  test("a third party paying you stays income", () => {
    const { db, usd, pln } = seed();
    leg(db, usd.id, -50000, { own: "3203", other: "5837" });
    const salary = leg(db, pln.id, 900000, { own: "5837", other: "7777" }, "2026-10-05T10:02:00+02:00", "EMPLOYER SP Z O O");
    expect(pairTransferLeg(db, salary.id)).toBeNull();
    expect(getRow(db, "transactions", salary.id)!.transfer_id).toBeNull();
  });

  test("legs hours apart are two things that happened", () => {
    const { db, usd, pln } = seed();
    leg(db, usd.id, -50000, { own: "3203", other: "5837" }, "2026-10-05T08:00:00+02:00");
    const inn = leg(db, pln.id, 188275, { own: "5837", other: "3203" }, "2026-10-05T13:00:00+02:00");
    expect(pairTransferLeg(db, inn.id)).toBeNull();
  });

  test("same direction never pairs, nor two rows on one account", () => {
    const { db, usd, pln } = seed();
    leg(db, usd.id, -50000, { own: "3203", other: "5837" });
    const alsoOut = leg(db, pln.id, -1000, { own: "5837", other: "3203" });
    expect(pairTransferLeg(db, alsoOut.id)).toBeNull();
    const same = leg(db, usd.id, 50000, { own: "5837", other: "3203" });
    expect(pairTransferLeg(db, same.id)).toBeNull();
  });

  test("two transfers close together pair each with its own (equal amount first)", () => {
    const db = openBunDb(); migrate(db);
    const a = createAccount(db, { name: "A", currency: "PLN" }), b = createAccount(db, { name: "B", currency: "PLN" });
    const o1 = leg(db, a.id, -10000, { own: "1111", other: "2222" }, "2026-10-05T10:00:00+02:00");
    const o2 = leg(db, a.id, -25000, { own: "1111", other: "2222" }, "2026-10-05T10:01:00+02:00");
    const i2 = leg(db, b.id, 25000, { own: "2222", other: "1111" }, "2026-10-05T10:02:00+02:00");
    const i1 = leg(db, b.id, 10000, { own: "2222", other: "1111" }, "2026-10-05T10:03:00+02:00");
    pairTransferLeg(db, i2.id);
    pairTransferLeg(db, i1.id);
    expect(getRow(db, "transactions", o2.id)!.transfer_id).toBe(getRow(db, "transactions", i2.id)!.transfer_id);
    expect(getRow(db, "transactions", o1.id)!.transfer_id).toBe(getRow(db, "transactions", i1.id)!.transfer_id);
  });

  test("an approved leg is still found, and the pair goes back to pending for a look", () => {
    const { db, usd, pln } = seed();
    const out = leg(db, usd.id, -50000, { own: "3203", other: "5837" });
    approvePending(db, [out.id]);
    expect(getRow(db, "transactions", out.id)!.pending).toBe(0);
    const inn = leg(db, pln.id, 188275, { own: "5837", other: "3203" });
    expect(pairTransferLeg(db, inn.id)?.kind).toBe("paired");
    expect(getRow(db, "transactions", out.id)!.pending).toBe(1);
    expect(pairTransferLeg(db, out.id)).toBeNull();
  });

  test("a row without numbers, a deleted row and a hand-entered row are left alone", () => {
    const { db, usd, pln } = seed();
    const plain = createTransaction(db, { account_id: usd.id, date: "2026-10-05T10:00:00+02:00", amount_minor: -500, pending: 1 });
    expect(pairTransferLeg(db, plain.id)).toBeNull();
    expect(pairTransferLeg(db, "nope")).toBeNull();
    const zero = leg(db, pln.id, 0, { own: "5837", other: "3203" });
    expect(pairTransferLeg(db, zero.id)).toBeNull();
  });
});

describe("one leg only", () => {
  test("the other side becomes a transfer when its number is one of yours, written by the app", () => {
    const db = openBunDb(); migrate(db);
    const a = createAccount(db, { name: "A", currency: "PLN", numbers: '["1111"]' }), b = createAccount(db, { name: "B", currency: "PLN", numbers: '["2222"]' });
    const out = leg(db, a.id, -10000, { own: "1111", other: "2222" });
    const r = pairTransferLeg(db, out.id);
    expect(r?.kind).toBe("inferred");
    const legs = listRows(db, "transactions", "deleted=0 AND transfer_id=?", [getRow(db, "transactions", out.id)!.transfer_id!]);
    expect(legs).toHaveLength(2);
    const synth = legs.find((l) => l.id !== out.id)!;
    expect(synth.account_id).toBe(b.id);
    expect(synth.amount_minor).toBe(10000);
    expect(synth.source).toBe(SYNTH_SOURCE);
    expect(synth.pending).toBe(1);
  });

  test("across currencies without a known rate the inferred side is 0, never invented", () => {
    const { db, usd, pln } = seed();
    learnAccountNumber(db, pln.id, "5837");
    const out = leg(db, usd.id, -50000, { own: "3203", other: "5837" });
    expect(pairTransferLeg(db, out.id)?.kind).toBe("inferred");
    const synth = listRows(db, "transactions", "deleted=0 AND source=?", [SYNTH_SOURCE])[0]!;
    expect(synth.amount_minor).toBe(0);
    expect(getRow(db, "transactions", out.id)!.exchange_rate).toBeNull();
  });

  test("with a cached rate it is converted", () => {
    const { db, usd, pln } = seed();
    learnAccountNumber(db, pln.id, "5837");
    db.run(`INSERT INTO exchange_rates(base, quote, day, rate, fetched_at) VALUES ('USD','PLN','2026-10-05',3.7,0)`);
    const out = leg(db, usd.id, -50000, { own: "3203", other: "5837" });
    pairTransferLeg(db, out.id);
    expect(listRows(db, "transactions", "deleted=0 AND source=?", [SYNTH_SOURCE])[0]!.amount_minor).toBe(185000);
  });

  test("the real other leg arriving later replaces the inferred one", () => {
    const { db, usd, pln } = seed();
    learnAccountNumber(db, pln.id, "5837");
    const out = leg(db, usd.id, -50000, { own: "3203", other: "5837" });
    pairTransferLeg(db, out.id);
    const tid = getRow(db, "transactions", out.id)!.transfer_id!;
    const inn = leg(db, pln.id, 188275, { own: "5837", other: "3203" }, "2026-10-05T10:04:00+02:00");
    expect(pairTransferLeg(db, inn.id)?.kind).toBe("replaced");
    const legs = listRows(db, "transactions", "deleted=0 AND transfer_id=?", [tid]);
    expect(legs.map((l) => l.id).sort()).toEqual([out.id, inn.id].sort());
    expect(listRows(db, "transactions", "deleted=1 AND source=?", [SYNTH_SOURCE])).toHaveLength(1);
  });

  test("a number two accounts claim names neither", () => {
    const db = openBunDb(); migrate(db);
    createAccount(db, { name: "A", currency: "PLN", numbers: '["1111"]' });
    createAccount(db, { name: "B", currency: "PLN", numbers: '["1111"]' });
    expect(accountForNumber(db, "1111")).toBeNull();
  });
});

describe("a currency exchange", () => {
  const fx = { minor: 60000, currency: "USD" };

  test("the bank's figure for the other side is used, not a cached rate", () => {
    const { db, usd, pln } = seed();
    learnAccountNumber(db, usd.id, "0010");
    db.run(`INSERT INTO exchange_rates(base, quote, day, rate, fetched_at) VALUES ('PLN','USD','2026-10-05',0.2455,0)`);
    const inn = leg(db, pln.id, 243606, { own: "5837", other: "0010", fx });
    expect(pairTransferLeg(db, inn.id)?.kind).toBe("inferred");
    const synth = listRows(db, "transactions", "deleted=0 AND source=?", [SYNTH_SOURCE])[0]!;
    expect(synth.account_id).toBe(usd.id);
    expect(synth.amount_minor).toBe(-60000);
    expect(getRow(db, "transactions", inn.id)!.exchange_rate).toBeCloseTo(600 / 2436.06, 6);
  });

  test("with the other number unknown, the one account in that currency is the other side", () => {
    const { db, usd, pln } = seed();
    const inn = leg(db, pln.id, 243606, { own: "5837", other: "0010", fx });
    expect(pairTransferLeg(db, inn.id)?.kind).toBe("inferred");
    const synth = listRows(db, "transactions", "deleted=0 AND source=?", [SYNTH_SOURCE])[0]!;
    expect(synth.account_id).toBe(usd.id);
    expect(synth.amount_minor).toBe(-60000);
  });

  test("two accounts in that currency, or a number that is someone else's, name neither", () => {
    const { db, pln } = seed();
    createAccount(db, { name: "Revolut USD", currency: "USD" });
    const inn = leg(db, pln.id, 243606, { own: "5837", other: "0010", fx });
    expect(pairTransferLeg(db, inn.id)).toBeNull();
    const { db: db2, pln: pln2 } = seed();
    const plain = leg(db2, pln2.id, 243606, { own: "5837", other: "0010" });
    expect(pairTransferLeg(db2, plain.id)).toBeNull();
  });

  test("the exchange figure travels in the bank ref", () => {
    expect(readBankRef(writeBankRef({ own: "5837", fx: { minor: -60000, currency: "USD" } }))).toEqual({ own: "5837", fx: { minor: 60000, currency: "USD" } });
    expect(readBankRef(writeBankRef({ own: "5837", fx: { minor: null, currency: "USD" } }))).toEqual({ own: "5837" });
  });
});

describe("the same notification twice", () => {
  test("a repeat with the same closing balance is dropped once its pair is a transfer", () => {
    const { db, usd, pln } = seed();
    const out = leg(db, usd.id, -50000, { own: "3203", other: "5837", balance: 300000 });
    const inn = leg(db, pln.id, 188275, { own: "5837", other: "3203", balance: 206391 });
    pairTransferLeg(db, inn.id);
    const again = leg(db, usd.id, -50000, { own: "3203", other: "5837", balance: 300000 }, "2026-10-05T10:05:00+02:00");
    expect(pairTransferLeg(db, again.id)?.kind).toBe("duplicate");
    expect(getRow(db, "transactions", again.id)!.deleted).toBe(1);
    expect(getRow(db, "transactions", out.id)!.deleted).toBe(0);
  });

  test("an identical second transfer (another balance) is kept", () => {
    const { db, usd, pln } = seed();
    leg(db, usd.id, -50000, { own: "3203", other: "5837", balance: 300000 });
    const inn = leg(db, pln.id, 188275, { own: "5837", other: "3203", balance: 206391 });
    pairTransferLeg(db, inn.id);
    const second = leg(db, usd.id, -50000, { own: "3203", other: "5837", balance: 250000 }, "2026-10-05T10:05:00+02:00");
    expect(pairTransferLeg(db, second.id)).toBeNull();
    expect(getRow(db, "transactions", second.id)!.deleted).toBe(0);
  });
});

describe("approving teaches the accounts their numbers", () => {
  test("both legs of a transfer approve together, and each account learns its digits", () => {
    const { db, usd, pln } = seed();
    const out = leg(db, usd.id, -50000, { own: "3203", other: "5837" });
    const inn = leg(db, pln.id, 188275, { own: "5837", other: "3203" });
    pairTransferLeg(db, inn.id);
    expect(approvePending(db, [out.id])).toBe(2);
    expect(getRow(db, "transactions", inn.id)!.pending).toBe(0);
    expect(accountForNumber(db, "3203")?.id).toBe(usd.id);
    expect(accountForNumber(db, "5837")?.id).toBe(pln.id);
  });

  test("a number already claimed by another account is not taken, and nothing unchanged is written", () => {
    const { db, usd, pln } = seed();
    expect(learnAccountNumber(db, usd.id, "3203")).toBe(true);
    const stamp = getRow(db, "accounts", usd.id)!.updated_at;
    expect(learnAccountNumber(db, usd.id, "3203")).toBe(false);
    expect(getRow(db, "accounts", usd.id)!.updated_at).toBe(stamp);
    expect(learnAccountNumber(db, pln.id, "3203")).toBe(false);
  });
});

describe("a leg on the wrong account", () => {
  test("goes back to the account its number names, at the bank's own figure, and pairs: two rows, not three", () => {
    const { db, usd, pln } = seed();
    learnAccountNumber(db, usd.id, "3203");
    learnAccountNumber(db, pln.id, "5837");
    const out = createTransaction(db, { account_id: pln.id, date: "2026-10-15T14:31:00+02:00", amount_minor: -2121908, pending: 1, source: "shortcut",
      bank_ref: writeBankRef({ own: "3203", other: "5837" }), entered_amount_minor: -548155, entered_currency: "USD", exchange_rate: 3.871, category_id: null });
    expect(pairTransferLeg(db, out.id)?.kind).toBe("inferred");
    const moved = getRow(db, "transactions", out.id)!;
    expect([moved.account_id, moved.amount_minor, moved.entered_currency]).toEqual([usd.id, -548155, null]);
    const inn = leg(db, pln.id, 2050703, { own: "5837", other: "3203" }, "2026-10-15T14:31:30+02:00");
    expect(pairTransferLeg(db, inn.id)?.kind).toBe("replaced");
    const live = listRows(db, "transactions", "deleted=0");
    expect(live.map((r) => r.id).sort()).toEqual([out.id, inn.id].sort());
    expect(getRow(db, "transactions", out.id)!.transfer_id).toBe(getRow(db, "transactions", inn.id)!.transfer_id);
  });

  test("stays put when the bank's figure for the other account is not known", () => {
    const { db, usd, pln } = seed();
    learnAccountNumber(db, usd.id, "3203");
    const row = createTransaction(db, { account_id: pln.id, date: "2026-10-15T14:31:00+02:00", amount_minor: -2121908, pending: 1, source: "shortcut",
      bank_ref: writeBankRef({ own: "3203" }), category_id: null });
    pairTransferLeg(db, row.id);
    expect(getRow(db, "transactions", row.id)!.account_id).toBe(pln.id);
  });
});

describe("a number learned from the wrong account", () => {
  test("a converted payment teaches its account nothing", () => {
    const { db, usd, pln } = seed();
    const row = createTransaction(db, { account_id: pln.id, date: "2026-10-07T12:00:00+02:00", amount_minor: 2896108, pending: 1, source: "shortcut",
      bank_ref: writeBankRef({ own: "3203", other: "3010" }), entered_amount_minor: 748155, entered_currency: "USD", exchange_rate: 3.871 });
    approvePending(db, [row.id]);
    expect(accountForNumber(db, "3203")).toBeNull();
  });

  test("a payment in the account's own currency takes the number back from an account in another one", () => {
    const { db, usd, pln } = seed();
    learnAccountNumber(db, pln.id, "3203");
    learnAccountNumber(db, pln.id, "5837");
    const row = leg(db, usd.id, 748155, { own: "3203", other: "3010" });
    approvePending(db, [row.id]);
    expect(accountForNumber(db, "3203")?.id).toBe(usd.id);
    expect(accountForNumber(db, "5837")?.id).toBe(pln.id);
  });

  test("an account in the same currency keeps its claim", () => {
    const { db, usd } = seed();
    const usd2 = createAccount(db, { name: "Revolut USD", currency: "USD" });
    learnAccountNumber(db, usd2.id, "3203");
    approvePending(db, [leg(db, usd.id, 748155, { own: "3203" }).id]);
    expect(accountForNumber(db, "3203")?.id).toBe(usd2.id);
  });
});

describe("editing a transfer in place", () => {
  test("keeps both ids, payees and numbers, and saving approves", () => {
    const { db, usd, pln } = seed();
    const out = leg(db, usd.id, -50000, { own: "3203", other: "5837" });
    const inn = leg(db, pln.id, 188275, { own: "5837", other: "3203" });
    const tid = (pairTransferLeg(db, inn.id) as { transfer_id: string }).transfer_id;
    const r = updateTransfer(db, tid, { from_account_id: usd.id, to_account_id: pln.id, date: out.date, from_amount_minor: 50000, to_amount_minor: 190000, from_currency: "USD", to_currency: "PLN", notes: "savings" })!;
    expect(r.out.id).toBe(out.id);
    expect(r.in.id).toBe(inn.id);
    expect(r.in.amount_minor).toBe(190000);
    expect(r.out.entered_amount_minor).toBe(190000);
    expect(r.out.pending).toBe(0);
    expect(r.out.bank_ref).toBe(out.bank_ref);
    expect(r.in.payee).toBe("OLEKSANDR K");
    expect(accountForNumber(db, "5837")?.id).toBe(pln.id);
  });

  test("refuses the same account on both sides", () => {
    const { db, usd, pln } = seed();
    leg(db, usd.id, -50000, { own: "3203", other: "5837" });
    const inn = leg(db, pln.id, 188275, { own: "5837", other: "3203" });
    const tid = (pairTransferLeg(db, inn.id) as { transfer_id: string }).transfer_id;
    expect(updateTransfer(db, tid, { from_account_id: usd.id, to_account_id: usd.id, date: inn.date, from_amount_minor: 1, to_amount_minor: 1, from_currency: "USD", to_currency: "USD" })).toBeNull();
  });
});

describe("salary moved to a second USD account, then sold in the exchange office", () => {
  function setup() {
    const db = openBunDb(); migrate(db);
    const main = createAccount(db, { name: "PKO USD", currency: "USD" });
    const iko = createAccount(db, { name: "USD (IKO)", currency: "USD" });
    const pln = createAccount(db, { name: "Account", currency: "PLN" });
    learnAccountNumber(db, main.id, "3203");
    learnAccountNumber(db, pln.id, "5837");
    const move = leg(db, main.id, -543476, { own: "3203", other: "0010", balance: 850000 }, "2026-12-15T14:28:00+01:00", "OLEKSANDR K");
    const sold = leg(db, pln.id, 2124558, { own: "5837", other: "0010", fx: { minor: 513476, currency: "USD" } }, "2026-12-15T14:30:00+01:00", "kantorze - uznanie");
    return { db, main, iko, pln, move, sold };
  }

  test("the exchange comes from the USD account whose numbers are not known yet", () => {
    const { db, iko, sold } = setup();
    expect(pairTransferLeg(db, sold.id)?.kind).toBe("inferred");
    const synth = listRows(db, "transactions", "deleted=0 AND source=?", [SYNTH_SOURCE])[0]!;
    expect(synth.account_id).toBe(iko.id);
    expect(synth.amount_minor).toBe(-513476);
  });

  test("the move arriving first becomes a transfer into that account once the exchange names it", () => {
    const { db, main, iko, move, sold } = setup();
    expect(pairTransferLeg(db, move.id)).toBeNull();
    expect(pairTransferLeg(db, sold.id)?.kind).toBe("inferred");
    expect(pairTransferLegs(db, new Date("2026-12-15T15:00:00+01:00"))).toBe(1);
    const m = getRow(db, "transactions", move.id)!;
    expect(m.transfer_id).not.toBeNull();
    const into = listRows(db, "transactions", "deleted=0 AND transfer_id=? AND id<>?", [m.transfer_id!, m.id])[0]!;
    expect([into.account_id, into.amount_minor, into.pending]).toEqual([iko.id, 543476, 1]);
    expect(m.account_id).toBe(main.id);
    const ikoNow = listRows(db, "transactions", "deleted=0 AND account_id=?", [iko.id]).reduce((a, r) => a + r.amount_minor, 0);
    expect(ikoNow).toBe(30000);
  });

  test("the sweep alone, in arrival order, makes both transfers", () => {
    const { db, move, sold } = setup();
    pairTransferLegs(db, new Date("2026-12-15T15:00:00+01:00"));
    expect(getRow(db, "transactions", move.id)!.transfer_id).not.toBeNull();
    expect(getRow(db, "transactions", sold.id)!.transfer_id).not.toBeNull();
  });

  test("approving teaches the second account its number", () => {
    const { db, iko, move, sold } = setup();
    pairTransferLegs(db, new Date("2026-12-15T15:00:00+01:00"));
    approvePending(db, [move.id, sold.id]);
    expect(accountForNumber(db, "0010")?.id).toBe(iko.id);
  });

  test("kept apart, the two stay separate pending entries and are not paired again", () => {
    const { db, main, move, sold } = setup();
    pairTransferLegs(db, new Date("2026-12-15T15:00:00+01:00"));
    const tid = getRow(db, "transactions", sold.id)!.transfer_id!;
    const undo = separateTransfer(db, tid);
    expect(undo).not.toBeNull();
    const s = getRow(db, "transactions", sold.id)!;
    expect([s.transfer_id, s.pending, s.amount_minor, s.entered_currency]).toEqual([null, 1, 2124558, null]);
    expect(listRows(db, "transactions", "deleted=0 AND transfer_id=?", [tid])).toHaveLength(0);
    pairTransferLegs(db, new Date("2026-12-15T15:00:00+01:00"));
    expect(getRow(db, "transactions", sold.id)!.transfer_id).toBeNull();
    undoSeparate(db, undo!);
    expect(getRow(db, "transactions", sold.id)!.transfer_id).toBe(tid);
    expect(listRows(db, "transactions", "deleted=0 AND transfer_id=?", [tid])).toHaveLength(2);
    expect(getRow(db, "transactions", move.id)!.account_id).toBe(main.id);
  });

  test("two real legs kept apart go back to an expense and an income", () => {
    const { db, usd, pln } = seed();
    const out = leg(db, usd.id, -50000, { own: "3203", other: "5837" });
    const inn = leg(db, pln.id, 188275, { own: "5837", other: "3203" }, "2026-10-05T10:02:00+02:00");
    pairTransferLeg(db, inn.id);
    separateTransfer(db, getRow(db, "transactions", out.id)!.transfer_id!);
    expect([getRow(db, "transactions", out.id)!.transfer_id, getRow(db, "transactions", inn.id)!.transfer_id]).toEqual([null, null]);
    expect([getRow(db, "transactions", out.id)!.amount_minor, getRow(db, "transactions", inn.id)!.amount_minor]).toEqual([-50000, 188275]);
    expect(pairTransferLeg(db, out.id)).toBeNull();
    expect(pairTransferLeg(db, inn.id)).toBeNull();
  });
});

describe("how a transfer came to be", () => {
  test("worked out from one side, paired from two, or made by hand", () => {
    const { db, usd, pln } = seed();
    const inn = leg(db, pln.id, 243606, { own: "5837", other: "0010", fx: { minor: 60000, currency: "USD" } });
    pairTransferLeg(db, inn.id);
    const legs = listRows(db, "transactions", "deleted=0 AND transfer_id=?", [getRow(db, "transactions", inn.id)!.transfer_id!]);
    expect(transferOrigin(legs)).toEqual({ kind: "inferred", bankAccountId: pln.id, workedOutAccountId: usd.id, exchange: true });
    const out = leg(db, usd.id, -50000, { own: "3203", other: "5837" }, "2026-10-06T10:00:00+02:00");
    const back = leg(db, pln.id, 188275, { own: "5837", other: "3203" }, "2026-10-06T10:01:00+02:00");
    pairTransferLeg(db, back.id);
    const two = listRows(db, "transactions", "deleted=0 AND transfer_id=?", [getRow(db, "transactions", out.id)!.transfer_id!]);
    expect(transferOrigin(two)).toEqual({ kind: "paired", numbers: ["3203", "5837"].filter((n) => two.some((l) => readBankRef(l.bank_ref)?.own === n)) });
    expect(transferOrigin([{ ...out, bank_ref: null }])).toBeNull();
  });
});

describe("an exchange before any number was learned", () => {
  test("an account a notification already came from is not the unknown one", () => {
    const db = openBunDb(); migrate(db);
    const main = createAccount(db, { name: "PKO USD", currency: "USD" });
    const iko = createAccount(db, { name: "USD (IKO)", currency: "USD" });
    const pln = createAccount(db, { name: "Account", currency: "PLN" });
    leg(db, main.id, 743476, { own: "3203", other: "3010" }, "2026-12-15T14:05:00+01:00", "BRIGHTGROVE");
    const sold = leg(db, pln.id, 2124558, { own: "5837", other: "0010", fx: { minor: 513476, currency: "USD" } }, "2026-12-15T14:30:00+01:00");
    expect(pairTransferLeg(db, sold.id)?.kind).toBe("inferred");
    const synth = listRows(db, "transactions", "deleted=0 AND source=?", [SYNTH_SOURCE])[0]!;
    expect(synth.account_id).toBe(iko.id);
    expect(main.id).not.toBe(iko.id);
  });

  test("a notification that named that very number does not rule its account out", () => {
    const db = openBunDb(); migrate(db);
    const main = createAccount(db, { name: "PKO USD", currency: "USD" });
    createAccount(db, { name: "USD (IKO)", currency: "USD" });
    const pln = createAccount(db, { name: "Account", currency: "PLN" });
    leg(db, main.id, 10000, { own: "0010" }, "2026-12-10T10:00:00+01:00");
    const sold = leg(db, pln.id, 2124558, { own: "5837", other: "0010", fx: { minor: 513476, currency: "USD" } }, "2026-12-15T14:30:00+01:00");
    expect(pairTransferLeg(db, sold.id)).toBeNull();
  });
});
