import { Metadata } from "next";
import HistoryTabs from "@/components/history/HistoryTabs";
import { getHistoricalPayments } from "@/actions/payment.actions";
import { getExpenses } from "@/actions/expense.actions";
import { getMembers } from "@/actions/member.actions";

export const metadata: Metadata = {
    title: "History - Mahallu Fund",
    description: "Manage historical collections and expenses.",
};

export default async function HistoryPage() {
    const payments = await getHistoricalPayments(500);
    const expenses = await getExpenses(); 
    const members = await getMembers();

    return (
        <div className="flex-1 space-y-6 p-4 sm:p-8 pt-6">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between space-y-2 sm:space-y-0">
                <h2 className="text-3xl font-bold tracking-tight">Historical Data</h2>
            </div>
            
            <HistoryTabs 
                initialPayments={payments} 
                initialExpenses={expenses} 
                members={members} 
            />
        </div>
    );
}
