'use server';

import { prisma } from "@/lib/prisma";
import { revalidatePath } from "next/cache";

export interface ExpenseData {
    title: string;
    amount: number;
    category: string;
    description?: string;
    date: Date;
}

export async function addExpense(data: ExpenseData) {
    try {
        await prisma.expense.create({
            data: {
                title: data.title,
                amount: data.amount,
                category: data.category,
                description: data.description,
                date: data.date,
            }
        });
        revalidatePath('/expenses');
        revalidatePath('/'); // Revalidate dashboard too for balance update
        return { success: true };
    } catch (error) {
        console.error("Error adding expense:", error);
        return { success: false, error: "Failed to add expense" };
    }
}

export async function getExpenses(month?: number, year?: number) {
    // If month/year provided, filter, otherwise get all or limiting?
    // For now, let's just get recent expenses
    return await prisma.expense.findMany({
        orderBy: { date: 'desc' },
        take: 50 // Limit to last 50 for now
    });
}

export async function deleteExpense(id: number) {
    try {
        await prisma.expense.delete({ where: { id } });
        revalidatePath('/expenses');
        revalidatePath('/history');
        revalidatePath('/');
        return { success: true };
    } catch (error) {
        console.error("Error deleting expense:", error);
        return { success: false, error: "Failed to delete expense" };
    }
}

export async function updateExpense(id: number, data: ExpenseData) {
    try {
        await prisma.expense.update({
            where: { id },
            data: {
                title: data.title,
                amount: data.amount,
                category: data.category,
                description: data.description,
                date: data.date,
            }
        });
        revalidatePath('/expenses');
        revalidatePath('/history');
        revalidatePath('/');
        return { success: true };
    } catch (error) {
        console.error("Error updating expense:", error);
        return { success: false, error: "Failed to update expense" };
    }
}
