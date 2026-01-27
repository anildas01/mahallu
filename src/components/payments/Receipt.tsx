"use client";

import React from 'react';
import { format } from 'date-fns';

interface ReceiptProps {
    memberId: number;
    memberName: string;
    amount: number;
    month: number;
    year: number;
    date: Date;
    id: string; // Receipt ID or Payment ID
}

export const Receipt = React.forwardRef<HTMLDivElement, ReceiptProps>((props, ref) => {
    return (
        <div ref={ref} className="p-8 bg-white text-black w-[400px] mx-auto border border-gray-200">
            <div className="text-center mb-6">
                <h1 className="text-2xl font-bold uppercase tracking-wide">Mahallu Fund</h1>
                <p className="text-sm text-gray-500">Official Receipt</p>
            </div>

            <div className="space-y-4 mb-8">
                <div className="flex justify-between border-b pb-2">
                    <span className="text-gray-600">Receipt No:</span>
                    <span className="font-mono font-bold">#{props.id}</span>
                </div>
                <div className="flex justify-between border-b pb-2">
                    <span className="text-gray-600">Date:</span>
                    <span className="font-medium">{format(props.date, 'dd/MM/yyyy')}</span>
                </div>
                <div className="flex justify-between border-b pb-2">
                    <span className="text-gray-600">Member:</span>
                    <span className="font-medium">{props.memberName}</span>
                </div>
                <div className="flex justify-between border-b pb-2">
                    <span className="text-gray-600">Period:</span>
                    <span className="font-medium">{format(new Date(props.year, props.month - 1), 'MMMM yyyy')}</span>
                </div>
            </div>

            <div className="bg-gray-100 p-4 rounded-lg mb-6 text-center">
                <p className="text-sm text-gray-500 mb-1">Total Amount Paid</p>
                <p className="text-3xl font-bold">₹{props.amount.toLocaleString()}</p>
            </div>

            <div className="text-center text-xs text-gray-400 mt-8">
                <p>Thank you for your contribution.</p>
                <p>Generated via Mahallu Fund App</p>
            </div>
        </div>
    );
});

Receipt.displayName = "Receipt";
