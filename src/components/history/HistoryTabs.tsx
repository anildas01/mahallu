"use client";

import { useState, useEffect } from "react";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import HistoricalCollections from "./HistoricalCollections";
import HistoricalExpenses from "./HistoricalExpenses";

export default function HistoryTabs({ initialPayments, initialExpenses, members }: any) {
    const [mounted, setMounted] = useState(false);

    useEffect(() => {
        setMounted(true);
    }, []);

    if (!mounted) {
        return null;
    }
    return (
        <Tabs defaultValue="collections" className="space-y-4">
            <TabsList>
                <TabsTrigger value="collections">Past Collections</TabsTrigger>
                <TabsTrigger value="expenses">Past Expenses</TabsTrigger>
            </TabsList>
            <TabsContent value="collections" className="space-y-4">
                <HistoricalCollections initialPayments={initialPayments} members={members} />
            </TabsContent>
            <TabsContent value="expenses" className="space-y-4">
                <HistoricalExpenses initialExpenses={initialExpenses} />
            </TabsContent>
        </Tabs>
    );
}
