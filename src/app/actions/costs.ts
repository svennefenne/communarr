"use server";

import { revalidatePath } from "next/cache";
import { act } from "@/lib/act";
import {
  addPeople,
  createSplit,
  deleteSplit,
  markPaid,
  publishSplit,
  removeExpense,
  removePerson,
  saveExpense,
  sendOut,
  splitGroupOf,
  undoPayment,
  updatePerson,
  updateSplit,
  setCalcPublic,
  setSplitMessage,
  setSplitPicture,
  setViewers,
  pageOf,
  type ExpenseInput,
} from "@/lib/costs";
import { db } from "@/lib/db";
import { groupRow } from "@/lib/groups";

/** the pages a split is on, after it changes: the polls page, its own, its group's tab and section (the open page also hears it live) */
function again(groupId: number | undefined) {
  const g = groupId ? groupRow(groupId) : null;
  revalidatePath("/polls");
  revalidatePath("/costs", "layout");
  if (g) revalidatePath(`/groups/${g.slug}`, "layout");
  if (g?.section) revalidatePath(`/${g.section}`, "layout");
}
const splitOfPerson = (personId: number) => (db().prepare("select split_id from split_people where id = ?").get(personId) as { split_id: number } | undefined)?.split_id ?? 0;
const splitOfExpense = (id: number) => (db().prepare("select split_id from split_expenses where id = ?").get(id) as { split_id: number } | undefined)?.split_id ?? 0;
const splitOfPayment = (id: number) => (db().prepare("select split_id from split_payments where id = ?").get(id) as { split_id: number } | undefined)?.split_id ?? 0;

/** a new split (in a group, or of its own: groupId null); its page */
export async function createSplitAction(groupId: number | null, input: { title: string; firstDay: string | null; lastDay: string | null; userIds: number[]; names: string[]; viewers?: number[]; draft: boolean }) {
  return act((u) => {
    const id = createSplit(u, groupId, input);
    again(groupId ?? undefined);
    return pageOf(groupId ? groupRow(groupId) : null, id);
  });
}

export async function setViewersAction(splitId: number, userIds: number[]) {
  return act((u) => {
    setViewers(u, splitId, userIds);
    again(undefined);
    return true;
  });
}

export async function updateSplitAction(splitId: number, input: { title: string; firstDay: string | null; lastDay: string | null; message: string }) {
  return act((u) => {
    updateSplit(u, splitId, input);
    again(splitGroupOf(splitId)?.id);
    return true;
  });
}

export async function setSplitPictureAction(splitId: number, picture: string | null, opacity: number) {
  return act((u) => {
    setSplitPicture(u, splitId, picture, opacity);
    again(splitGroupOf(splitId)?.id);
    return true;
  });
}

export async function setSplitMessageAction(splitId: number, message: string) {
  return act((u) => {
    setSplitMessage(u, splitId, message);
    again(splitGroupOf(splitId)?.id);
    return true;
  });
}

export async function setCalcPublicAction(splitId: number, on: boolean) {
  return act((u) => {
    setCalcPublic(u, splitId, on);
    again(splitGroupOf(splitId)?.id);
    return true;
  });
}

export async function deleteSplitAction(splitId: number) {
  return act((u) => {
    const g = deleteSplit(u, splitId);
    again(g?.id);
    return true;
  });
}

export async function addPeopleAction(splitId: number, input: { userIds: number[]; names: string[] }) {
  return act((u) => {
    addPeople(u, splitId, input);
    again(splitGroupOf(splitId)?.id);
    return true;
  });
}

export async function updatePersonAction(personId: number, input: { name?: string; phone?: string; days?: string[] | null; exempt?: boolean; note?: string; email?: string }) {
  return act((u) => {
    const splitId = splitOfPerson(personId);
    updatePerson(u, personId, input);
    again(splitGroupOf(splitId)?.id);
    return true;
  });
}

export async function removePersonAction(personId: number) {
  return act((u) => {
    const splitId = splitOfPerson(personId);
    removePerson(u, personId);
    again(splitGroupOf(splitId)?.id);
    return true;
  });
}

export async function saveExpenseAction(splitId: number, expenseId: number | null, input: ExpenseInput) {
  return act((u) => {
    const id = saveExpense(u, splitId, expenseId, input);
    again(splitGroupOf(splitId)?.id);
    return id;
  });
}

export async function removeExpenseAction(expenseId: number) {
  return act((u) => {
    const splitId = splitOfExpense(expenseId);
    removeExpense(u, expenseId);
    again(splitGroupOf(splitId)?.id);
    return true;
  });
}

export async function markPaidAction(splitId: number, input: { from: number; to: number; amount: number }) {
  return act((u) => {
    markPaid(u, splitId, input);
    again(splitGroupOf(splitId)?.id);
    return true;
  });
}

export async function undoPaymentAction(paymentId: number) {
  return act((u) => {
    const splitId = splitOfPayment(paymentId);
    undoPayment(u, paymentId);
    again(splitGroupOf(splitId)?.id);
    return true;
  });
}

export async function sendOutAction(splitId: number, only: number[] | null) {
  return act(async (u) => {
    const r = await sendOut(u, splitId, only);
    again(splitGroupOf(splitId)?.id);
    return r;
  });
}

export async function publishSplitAction(splitId: number, input: { send: boolean; only: number[] | null }) {
  return act(async (u) => {
    const r = await publishSplit(u, splitId, input);
    again(splitGroupOf(splitId)?.id);
    return r;
  });
}
