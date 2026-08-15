"use server";

import { prisma } from "@/lib/prisma";
import { revalidatePath } from "next/cache";
import { PaymentStatus } from "@prisma/client";

export interface CollectionStatus {
  memberId: number;
  name: string;
  houseName: string | null;
  phone: string | null;
  monthlyAmount: number;
  paidAmount: number;
  status: PaymentStatus;
  paymentId?: number;
}

export interface CollectionPendingMember {
  memberId: number;
  name: string;
  houseName: string | null;
  phone: string | null;
  totalPendingAmount: number;
  pendingMonths: { month: number; year: number; amount: number }[];
}

export interface MemberHistory {
  memberId: number;
  totalPaid: number;
  totalPending: number;
  history: {
    month: number;
    year: number;
    status: PaymentStatus;
    amountDue: number;
    amountPaid: number;
    paidAt: Date | null;
    receiptNo?: number | null;
    isGpay?: boolean;
    paymentId?: number;
  }[];
}

export async function getCollectionStatus(month: number, year: number, query?: string): Promise<CollectionStatus[]> {
  // Get all active members
  const members = await prisma.member.findMany({
    where: {
      status: "ACTIVE",
      ...(query ? {
        OR: [
          { name: { contains: query, mode: "insensitive" } },
          { houseName: { contains: query, mode: "insensitive" } },
          { phone: { contains: query, mode: "insensitive" } },
        ]
      } : {})
    },
    orderBy: { name: "asc" },
    include: {
      payments: {
        where: {
          month,
          year,
        },
      },
    },
  });

  // Map to a status object
  return members.map((member) => {
    const payment = member.payments[0];
    return {
      memberId: member.id,
      name: member.name,
      houseName: member.houseName,
      phone: member.phone,
      monthlyAmount: member.monthlyAmount,
      paidAmount: payment?.amountPaid || 0,
      status: payment?.status || PaymentStatus.PENDING,
      paymentId: payment?.id,
    };
  });
}

export async function getPendingCollections(query?: string, filterMonth?: number, filterYear?: number): Promise<CollectionPendingMember[]> {
  // 1. Fetch all ACTIVE members
  const members = await prisma.member.findMany({
    where: {
      status: "ACTIVE",
      ...(query ? {
        OR: [
          { name: { contains: query, mode: "insensitive" } },
          { houseName: { contains: query, mode: "insensitive" } },
          { phone: { contains: query, mode: "insensitive" } },
        ]
      } : {})
    },
    include: {
      payments: true, // Fetch all payments to calculate history
    },
    orderBy: { name: "asc" },
  });

  const currentDate = new Date();
  const currentMonth = currentDate.getMonth() + 1; // 1-12
  const currentYear = currentDate.getFullYear();

  const pendingMembers: CollectionPendingMember[] = [];

  for (const member of members) {
    const joinedDate = new Date(member.createdAt);
    let iterMonth = joinedDate.getMonth() + 1;
    let iterYear = joinedDate.getFullYear();

    for (const p of member.payments) {
      if (p.year < iterYear || (p.year === iterYear && p.month < iterMonth)) {
        iterYear = p.year;
        iterMonth = p.month;
      }
    }

    const pendingMonths: { month: number; year: number; amount: number }[] = [];
    let totalPendingAmount = 0;

    // Iterate from joined date to current date
    while (iterYear < currentYear || (iterYear === currentYear && iterMonth <= currentMonth)) {
      // Find payment for this period
      const payment = member.payments.find(p => p.month === iterMonth && p.year === iterYear);

      const paid = payment?.amountPaid || 0;
      const due = member.monthlyAmount; // Assuming fixed monthly amount for now

      if (paid < due) {
        const pending = due - paid;

        // If filters are applied, only include matching months
        if (
          (!filterMonth || iterMonth === filterMonth) &&
          (!filterYear || iterYear === filterYear)
        ) {
          pendingMonths.push({
            month: iterMonth,
            year: iterYear,
            amount: pending
          });
          totalPendingAmount += pending;
        } else if (!filterMonth && !filterYear) {
          // No filters, include all
          pendingMonths.push({
            month: iterMonth,
            year: iterYear,
            amount: pending
          });
          totalPendingAmount += pending;
        }
      }

      // Increment month
      iterMonth++;
      if (iterMonth > 12) {
        iterMonth = 1;
        iterYear++;
      }
    }

    if (totalPendingAmount > 0) {
      pendingMembers.push({
        memberId: member.id,
        name: member.name,
        houseName: member.houseName,
        phone: member.phone,
        totalPendingAmount,
        pendingMonths
      });
    }
  }

  return pendingMembers;
}

export async function getMemberHistory(memberId: number): Promise<MemberHistory> {
  const member = await prisma.member.findUnique({
    where: { id: memberId },
    include: { payments: true }
  });

  if (!member) throw new Error("Member not found");

  const currentDate = new Date();
  const currentMonth = currentDate.getMonth() + 1;
  const currentYear = currentDate.getFullYear();

  const history: MemberHistory['history'] = [];
  let totalPaid = 0;
  let totalPending = 0;

  const joinedDate = new Date(member.createdAt);
  let iterMonth = joinedDate.getMonth() + 1;
  let iterYear = joinedDate.getFullYear();

  for (const p of member.payments) {
    if (p.year < iterYear || (p.year === iterYear && p.month < iterMonth)) {
      iterYear = p.year;
      iterMonth = p.month;
    }
  }

  // Iterate up to current month
  while (iterYear < currentYear || (iterYear === currentYear && iterMonth <= currentMonth)) {
    const payment = member.payments.find(p => p.month === iterMonth && p.year === iterYear);
    const due = member.monthlyAmount;
    const paid = payment?.amountPaid || 0;

    let status: PaymentStatus = PaymentStatus.PENDING;
    if (paid >= due) status = PaymentStatus.PAID;
    else if (paid > 0) status = PaymentStatus.PARTIAL;

    history.push({
      month: iterMonth,
      year: iterYear,
      status,
      amountDue: due,
      amountPaid: paid,
      paidAt: payment?.paidAt || null,
      receiptNo: payment?.receiptNo,
      isGpay: payment?.isGpay,
      paymentId: payment?.id
    });

    totalPaid += paid;
    if (paid < due) {
      totalPending += (due - paid);
    }

    iterMonth++;
    if (iterMonth > 12) {
      iterMonth = 1;
      iterYear++;
    }
  }

  // Sort history by date descending
  history.sort((a, b) => {
    if (a.year !== b.year) return b.year - a.year;
    return b.month - a.month;
  });

  return {
    memberId,
    totalPaid,
    totalPending,
    history
  };
}

export interface PendingMonthDetails {
  month: number;
  year: number;
  amountDue: number;
  amountPaid: number;
  balance: number;
  isFuture: boolean;
}

export async function getMemberPendingAndFutureMonths(memberId: number): Promise<PendingMonthDetails[]> {
  const member = await prisma.member.findUnique({
    where: { id: memberId },
    include: { payments: true }
  });

  if (!member) throw new Error("Member not found");

  const currentDate = new Date();
  const currentMonth = currentDate.getMonth() + 1;
  const currentYear = currentDate.getFullYear();

  const joinedDate = new Date(member.createdAt);
  let iterMonth = joinedDate.getMonth() + 1;
  let iterYear = joinedDate.getFullYear();

  for (const p of member.payments) {
    if (p.year < iterYear || (p.year === iterYear && p.month < iterMonth)) {
      iterYear = p.year;
      iterMonth = p.month;
    }
  }

  const pendingAndFuture: PendingMonthDetails[] = [];

  // Iterate up to 12 months into the future
  const futureLimitDate = new Date(currentDate);
  futureLimitDate.setMonth(futureLimitDate.getMonth() + 12);
  const maxYear = futureLimitDate.getFullYear();
  const maxMonth = futureLimitDate.getMonth() + 1;

  while (iterYear < maxYear || (iterYear === maxYear && iterMonth <= maxMonth)) {
    const isFuture = iterYear > currentYear || (iterYear === currentYear && iterMonth > currentMonth);
    
    const payment = member.payments.find(p => p.month === iterMonth && p.year === iterYear);
    const due = member.monthlyAmount;
    const paid = payment?.amountPaid || 0;

    if (paid < due) {
      pendingAndFuture.push({
        month: iterMonth,
        year: iterYear,
        amountDue: due,
        amountPaid: paid,
        balance: due - paid,
        isFuture
      });
    }

    iterMonth++;
    if (iterMonth > 12) {
      iterMonth = 1;
      iterYear++;
    }
  }

  return pendingAndFuture;
}

export async function recordMultiplePayments(
  memberId: number,
  payments: { month: number; year: number; amount: number }[],
  remarks?: string,
  isGpay: boolean = false
) {
  const member = await prisma.member.findUnique({ where: { id: memberId } });
  if (!member) throw new Error("Member not found");

  // Determine the next receipt number globally
  const lastReceipt = await prisma.payment.findFirst({
    where: { receiptNo: { not: null } },
    orderBy: { receiptNo: 'desc' }
  });
  const nextReceiptNo = (lastReceipt?.receiptNo ?? 2987) + 1;

  const amountDue = member.monthlyAmount;

  await prisma.$transaction(async (tx) => {
    for (const p of payments) {
      if (p.amount <= 0) continue;

      const existingPayment = await tx.payment.findFirst({
        where: { memberId, month: p.month, year: p.year }
      });

      if (existingPayment) {
        const newPaid = (existingPayment.amountPaid || 0) + p.amount;
        const status = newPaid >= amountDue ? PaymentStatus.PAID : PaymentStatus.PARTIAL;

        await tx.payment.update({
          where: { id: existingPayment.id },
          data: {
            amountPaid: newPaid,
            status,
            paidAt: new Date(),
            remarks: remarks || existingPayment.remarks,
            isGpay,
            receiptNo: nextReceiptNo
          }
        });
      } else {
        const status = p.amount >= amountDue ? PaymentStatus.PAID : PaymentStatus.PARTIAL;

        await tx.payment.create({
          data: {
            memberId,
            month: p.month,
            year: p.year,
            amountDue,
            amountPaid: p.amount,
            status,
            paidAt: new Date(),
            remarks,
            isGpay,
            receiptNo: nextReceiptNo
          }
        });
      }
    }
  });

  return { success: true, receiptNo: nextReceiptNo };
}

export async function recordPayment(
  memberId: number,
  amount: number,
  month: number,
  year: number,
  remarks?: string
) {
  const member = await prisma.member.findUnique({ where: { id: memberId } });
  if (!member) throw new Error("Member not found");

  const amountDue = member.monthlyAmount;
  let status: PaymentStatus = PaymentStatus.PAID;

  if (amount < amountDue) {
    status = PaymentStatus.PARTIAL;
  }

  // Determine the next receipt number globally
  const lastReceipt = await prisma.payment.findFirst({
    where: { receiptNo: { not: null } },
    orderBy: { receiptNo: 'desc' }
  });
  const nextReceiptNo = (lastReceipt?.receiptNo ?? 2987) + 1;

  // Check if payment exists
  const existingPayment = await prisma.payment.findFirst({
    where: { memberId, month, year }
  });

  if (existingPayment) {
    await prisma.payment.update({
      where: { id: existingPayment.id },
      data: {
        amountPaid: existingPayment.amountPaid ? existingPayment.amountPaid + amount : amount,
        status: (existingPayment.amountPaid || 0) + amount >= amountDue ? PaymentStatus.PAID : PaymentStatus.PARTIAL,
        paidAt: new Date(),
        remarks,
        receiptNo: nextReceiptNo
      }
    });
  } else {
    await prisma.payment.create({
      data: {
        memberId,
        month,
        year,
        amountDue,
        amountPaid: amount,
        status,
        paidAt: new Date(),
        remarks,
        receiptNo: nextReceiptNo
      }
    });
  }

  revalidatePath("/", "layout");
  return { success: true, receiptNo: nextReceiptNo };
}

// History specific actions
export async function addHistoricalPayment(
  memberId: number,
  amount: number,
  month: number,
  year: number,
  paidAt: Date | null,
  remarks?: string,
  isPaid: boolean = true,
  isGpay: boolean = false
) {
  try {
    const member = await prisma.member.findUnique({ where: { id: memberId } });
    if (!member) return { success: false, error: "Member not found" };

    const amountDue = member.monthlyAmount;
    let status: PaymentStatus = PaymentStatus.PAID;
    let finalAmountPaid = amount;
    let finalPaidAt = paidAt;

    if (!isPaid) {
      status = PaymentStatus.PENDING;
      finalAmountPaid = 0;
      finalPaidAt = null;
    } else if (amount < amountDue) {
      status = PaymentStatus.PARTIAL;
    }

    const existingPayment = await prisma.payment.findFirst({
      where: { memberId, month, year }
    });

    if (existingPayment) {
      return { success: false, error: "A payment for this month and year already exists." };
    }

    await prisma.payment.create({
      data: {
        memberId,
        month,
        year,
        amountDue,
        amountPaid: finalAmountPaid,
        status,
        paidAt: finalPaidAt,
        remarks,
        isGpay
      }
    });

    revalidatePath("/", "layout");
    return { success: true };
  } catch (error) {
    console.error("Error adding historical payment:", error);
    return { success: false, error: "Failed to add historical payment" };
  }
}

export async function addBulkHistoricalPayments(
  memberId: number,
  payments: {
    month: number;
    year: number;
    amount: number;
    isPaid: boolean;
    paidAt: Date | null;
  }[],
  isGpay: boolean = false
) {
  try {
    const member = await prisma.member.findUnique({ where: { id: memberId } });
    if (!member) return { success: false, error: "Member not found" };

    const amountDue = member.monthlyAmount;

    await prisma.$transaction(async (tx) => {
      for (const p of payments) {
        let status: PaymentStatus = PaymentStatus.PAID;
        let finalAmountPaid = p.amount;
        let finalPaidAt = p.paidAt;

        if (!p.isPaid) {
          status = PaymentStatus.PENDING;
          finalAmountPaid = 0;
          finalPaidAt = null;
        } else if (p.amount < amountDue) {
          status = PaymentStatus.PARTIAL;
        }

        const existingPayment = await tx.payment.findFirst({
          where: { memberId, month: p.month, year: p.year }
        });

        if (existingPayment) {
          // If it exists, update it rather than fail, since this is a bulk operation
          await tx.payment.update({
            where: { id: existingPayment.id },
            data: {
              amountPaid: finalAmountPaid,
              status,
              paidAt: finalPaidAt,
              isGpay
            }
          });
        } else {
          await tx.payment.create({
            data: {
              memberId,
              month: p.month,
              year: p.year,
              amountDue,
              amountPaid: finalAmountPaid,
              status,
              paidAt: finalPaidAt,
              isGpay
            }
          });
        }
      }
    });

    revalidatePath("/", "layout");
    return { success: true };
  } catch (error) {
    console.error("Error adding bulk historical payments:", error);
    return { success: false, error: "Failed to save historical data" };
  }
}

export async function updatePayment(
  paymentId: number,
  amount: number,
  paidAt?: Date,
  remarks?: string,
  isGpay?: boolean
) {
  try {
    const payment = await prisma.payment.findUnique({ 
      where: { id: paymentId },
      include: { member: true }
    });
    
    if (!payment) return { success: false, error: "Payment not found" };

    const amountDue = payment.amountDue;
    let status: PaymentStatus = PaymentStatus.PAID;

    if (amount < amountDue) {
      status = PaymentStatus.PARTIAL;
    }

    await prisma.payment.update({
      where: { id: paymentId },
      data: {
        amountPaid: amount,
        status,
        paidAt: paidAt || payment.paidAt,
        remarks: remarks !== undefined ? remarks : payment.remarks,
        ...(isGpay !== undefined && { isGpay })
      }
    });

    revalidatePath("/", "layout");
    return { success: true };
  } catch (error) {
    console.error("Error updating payment:", error);
    return { success: false, error: "Failed to update payment" };
  }
}

export async function deletePayment(paymentId: number) {
  try {
    await prisma.payment.delete({ where: { id: paymentId } });
    revalidatePath("/", "layout");
    return { success: true };
  } catch (error) {
    console.error("Delete payment error:", error);
    return { success: false, error: "Failed to delete payment" };
  }
}

export async function getHistoricalPayments(limit = 100) {
  return await prisma.payment.findMany({
    include: {
      member: {
        select: { name: true, houseName: true }
      }
    },
    orderBy: [
      { year: 'desc' },
      { month: 'desc' },
      { paidAt: 'desc' }
    ],
    take: limit
  });
}

export async function revalidateAllData() {
  revalidatePath("/", "layout");
}
