"use client";

import React from 'react';
import { format } from 'date-fns';

interface ReceiptProps {
    memberId: number;
    memberName: string;
    amount: number;
    month?: number;
    year?: number;
    months?: { month: number; year: number; amount: number }[];
    date: Date;
    id: string; // Receipt ID or Payment ID
    receiptNo?: number;
    bookNo?: number;
}

export const Receipt = React.forwardRef<HTMLDivElement, ReceiptProps>((props, ref) => {
    
    // Format the period string based on whether we have single or multiple months
    let periodText = "";
    if (props.months && props.months.length > 0) {
        // Sort chronologically
        const sorted = [...props.months].sort((a, b) => {
            if (a.year !== b.year) return a.year - b.year;
            return a.month - b.month;
        });
        
        if (sorted.length === 1) {
            periodText = format(new Date(sorted[0].year, sorted[0].month - 1), 'MMMM yyyy');
        } else if (sorted.length > 3) {
            // Show range if many months
            const first = sorted[0];
            const last = sorted[sorted.length - 1];
            periodText = `${format(new Date(first.year, first.month - 1), 'MMM yyyy')} - ${format(new Date(last.year, last.month - 1), 'MMM yyyy')} (${sorted.length} months)`;
        } else {
            // Just list them
            periodText = sorted.map(m => format(new Date(m.year, m.month - 1), 'MMM yyyy')).join(", ");
        }
    } else if (props.month && props.year) {
        periodText = format(new Date(props.year, props.month - 1), 'MMMM yyyy');
    }

    const calculatedBookNo = props.bookNo || (props.receiptNo ? Math.ceil(props.receiptNo / 50) : undefined);

    return (
        <div ref={ref} className="p-8 bg-[#ffffff] text-[#000000] w-[400px] mx-auto border border-[#e5e7eb]">
            <div className="text-center mb-6">
                <h1 className="text-2xl font-bold uppercase tracking-wide">Mahallu Fund</h1>
                <p className="text-sm text-[#6b7280]">Official Receipt</p>
            </div>

            <div className="space-y-4 mb-8">
                <div className="flex justify-between border-b border-[#e5e7eb] pb-2">
                    <span className="text-[#4b5563]">Book No:</span>
                    <span className="font-mono font-bold">{calculatedBookNo || "-"}</span>
                </div>
                <div className="flex justify-between border-b border-[#e5e7eb] pb-2">
                    <span className="text-[#4b5563]">Receipt No:</span>
                    <span className="font-mono font-bold">{props.receiptNo ? `#${props.receiptNo}` : `#${props.id}`}</span>
                </div>
                <div className="flex justify-between border-b border-[#e5e7eb] pb-2">
                    <span className="text-[#4b5563]">Date:</span>
                    <span className="font-medium">{format(props.date, 'dd/MM/yyyy')}</span>
                </div>
                <div className="flex justify-between border-b border-[#e5e7eb] pb-2">
                    <span className="text-[#4b5563]">Member:</span>
                    <span className="font-medium">{props.memberName}</span>
                </div>
                {periodText && (
                    <div className="flex justify-between border-b border-[#e5e7eb] pb-2">
                        <span className="text-[#4b5563]">Period:</span>
                        <span className="font-medium text-right max-w-[200px]">{periodText}</span>
                    </div>
                )}
            </div>

            <div className="bg-[#f3f4f6] p-4 rounded-lg mb-6 text-center">
                <p className="text-sm text-[#6b7280] mb-1">Total Amount Paid</p>
                <p className="text-3xl font-bold">₹{props.amount.toLocaleString()}</p>
            </div>

            <div className="text-center text-xs text-[#9ca3af] mt-8">
                <p>Thank you for your contribution.</p>
                <p>Generated via Mahallu Fund App</p>
            </div>
        </div>
    );
});

Receipt.displayName = "Receipt";
