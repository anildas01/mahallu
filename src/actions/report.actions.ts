"use server";

import { prisma } from "@/lib/prisma";
import { PaymentStatus } from "@prisma/client";

export interface MonthlyReportItem {
    memberId: number;
    name: string;
    houseName: string | null;
    status: PaymentStatus;
    amountDue: number;
    amountPaid: number;
    pendingAmount: number;
    isGpay: boolean;
    receiptNo?: number | null;
}

export interface MonthlyReportSummary {
    month: number;
    year: number;
    expectedAmount: number;
    paidAmount: number;
    pendingAmount: number;
    details: MonthlyReportItem[];
}

export interface YearlyReportItem {
    month: number;
    monthName: string;
    expectedAmount: number;
    paidAmount: number;
    pendingAmount: number;
}

export async function getMonthlyReport(month: number, year: number): Promise<MonthlyReportSummary> {
    // Get all active members
    const members = await prisma.member.findMany({
        where: { status: "ACTIVE" },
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

    let expectedAmount = 0;
    let paidAmount = 0;
    let pendingAmount = 0;
    const details: MonthlyReportItem[] = [];

    for (const member of members) {
        const payment = member.payments[0];
        const memberPaid = payment?.amountPaid || 0;
        const memberPending = member.monthlyAmount - memberPaid;

        // Determine status for this specific month report
        let status: PaymentStatus = PaymentStatus.PENDING;
        if (memberPaid >= member.monthlyAmount) {
            status = PaymentStatus.PAID;
        } else if (memberPaid > 0) {
            status = PaymentStatus.PARTIAL;
        }

        expectedAmount += member.monthlyAmount;
        paidAmount += memberPaid;

        // Only pending if not fully paid
        if (memberPending > 0) {
            pendingAmount += memberPending;
        }

        details.push({
            memberId: member.id,
            name: member.name,
            houseName: member.houseName,
            status,
            amountDue: member.monthlyAmount,
            amountPaid: memberPaid,
            pendingAmount: Math.max(0, memberPending),
            isGpay: payment?.isGpay || false,
            receiptNo: payment?.receiptNo,
        });
    }

    return {
        month,
        year,
        expectedAmount,
        paidAmount,
        pendingAmount,
        details,
    };
}

export async function getYearlyReport(year: number): Promise<YearlyReportItem[]> {
    const members = await prisma.member.findMany({
        orderBy: { name: "asc" },
        include: {
            payments: {
                where: {
                    year,
                },
            },
        },
    });

    const report: YearlyReportItem[] = [];

    for (let month = 1; month <= 12; month++) {
        let expected = 0;
        let paid = 0;

        for (const member of members) {
            const memberCreated = new Date(member.createdAt);
            const creationCutoff = new Date(year, month - 1 + 1, 0); // Last day of current month
            const p = member.payments.find(pm => pm.month === month);

            if (p) {
                expected += p.amountDue;
                paid += (p.amountPaid || 0);
            } else if (memberCreated <= creationCutoff && member.status === 'ACTIVE') {
                expected += member.monthlyAmount;
            }
        }

        report.push({
            month,
            monthName: new Date(year, month - 1).toLocaleString('default', { month: 'long' }),
            expectedAmount: expected,
            paidAmount: paid,
            pendingAmount: Math.max(0, expected - paid)
        });
    }

    return report;
}
