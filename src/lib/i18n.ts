export type AppLocale = "en" | "ml";

/**
 * Formats integer paise (`number` or `bigint`) into strict `en-IN` Indian
 * numbering system grouping (e.g., `₹1,25,000` or `₹1,25,000.50`).
 *
 * Uses pure BigInt arithmetic and Indian digit grouping so large treasury
 * balances and negative adjustments are immune to IEEE-754 precision loss.
 */
export function formatRupeesIn(
  paise: number | bigint,
  showDecimals: boolean = false,
): string {
  let amount: bigint;
  if (typeof paise === "bigint") {
    amount = paise;
  } else {
    if (!Number.isFinite(paise)) {
      return showDecimals ? "₹0.00" : "₹0";
    }
    amount = BigInt(Math.trunc(paise));
  }

  const isNegative = amount < 0n;
  const absAmount = isNegative ? -amount : amount;
  const wholeRupees = absAmount / 100n;
  const remainderPaise = absAmount % 100n;

  const digits = wholeRupees.toString();
  let grouped: string;
  if (digits.length <= 3) {
    grouped = digits;
  } else {
    const lastThree = digits.slice(-3);
    const leading = digits.slice(0, -3).replace(/\B(?=(\d{2})+(?!\d))/g, ",");
    grouped = `${leading},${lastThree}`;
  }

  const suffix = showDecimals
    ? `.${remainderPaise.toString().padStart(2, "0")}`
    : "";

  return `${isNegative ? "-" : ""}₹${grouped}${suffix}`;
}

export const TRANSLATIONS = {
  // Brand & Common
  "brand.name": { en: "Mahallu Fund", ml: "മഹല്ല് ഫണ്ട്" },
  "brand.tagline": {
    en: "Community Treasury & Vari Ledger",
    ml: "കമ്മ്യൂണിറ്റി ട്രഷറി & മാസവരി ലെഡ്ജർ",
  },
  "common.skipToContent": {
    en: "Skip to main content",
    ml: "പ്രധാന ഉള്ളടക്കത്തിലേക്ക് കടക്കുക",
  },
  "common.loading": { en: "Loading…", ml: "ലോഡ് ചെയ്യുന്നു…" },
  "common.retry": { en: "Try Again", ml: "വീണ്ടും ശ്രമിക്കുക" },
  "common.goHome": { en: "Go to Dashboard", ml: "ഡാഷ്‌ബോർഡിലേക്ക് പോകുക" },
  "common.home": { en: "Back to Home", ml: "ഹോമിലേക്ക് മടങ്ങുക" },
  "common.cancel": { en: "Cancel", ml: "റദ്ദാക്കുക" },
  "common.done": { en: "Done", ml: "പൂർത്തിയായി" },
  "common.prev": { en: "Prev", ml: "മുമ്പത്തെ" },
  "common.previous": { en: "Previous", ml: "മുമ്പത്തേത്" },
  "common.next": { en: "Next", ml: "അടുത്തത്" },
  "common.close": { en: "Close", ml: "അടയ്ക്കുക" },
  "common.clearFilters": { en: "Clear Filters", ml: "ഫിൽട്ടറുകൾ മായ്ക്കുക" },
  "common.allWards": { en: "All Wards", ml: "എല്ലാ വാർഡുകളും" },
  "common.ward": { en: "Ward", ml: "വാർഡ്" },
  "common.page": { en: "Page", ml: "പേജ്" },
  "common.of": { en: "of", ml: "/" },
  "common.more": { en: "More", ml: "കൂടുതൽ" },
  "common.signOut": { en: "Sign Out", ml: "ലോഗ് ഔട്ട്" },
  "common.notFoundTitle": { en: "Page Not Found", ml: "പേജ് കണ്ടെത്താനായില്ല" },
  "common.notFoundDesc": {
    en: "The page you requested does not exist or has been moved.",
    ml: "നിങ്ങൾ തിരഞ്ഞ പേജ് നിലവിലില്ല അല്ലെങ്കിൽ മാറ്റിയിരിക്കുന്നു.",
  },
  "common.errorTitle": {
    en: "Something went wrong",
    ml: "എന്തോ പിശക് സംഭവിച്ചു",
  },
  "common.errorDesc": {
    en: "We could not load this view right now. Please try again.",
    ml: "ഈ പേജ് ഇപ്പോൾ തുറക്കാനായില്ല. ദയവായി വീണ്ടും ശ്രമിക്കുക.",
  },

  // Theme & Language Controls
  "controls.language": { en: "Language", ml: "ഭാഷ" },
  "controls.switchToEn": {
    en: "Switch to English",
    ml: "ഇംഗ്ലീഷിലേക്ക് മാറുക",
  },
  "controls.switchToMl": {
    en: "Switch to Malayalam",
    ml: "മലയാളത്തിലേക്ക് മാറുക",
  },
  "controls.toggleTheme": { en: "Toggle theme", ml: "തീം മാറ്റുക" },
  "controls.lightMode": { en: "Switch to light mode", ml: "ലൈറ്റ് മോഡ്" },
  "controls.darkMode": { en: "Switch to dark mode", ml: "ഡാർക്ക് മോഡ്" },

  // Navigation
  "nav.group.overview": { en: "Overview", ml: "അവലോകനം" },
  "nav.group.operations": { en: "Operations", ml: "പ്രവർത്തനങ്ങൾ" },
  "nav.group.finance": { en: "Reports & Finance", ml: "റിപ്പോർട്ടുകളും കണക്കും" },
  "nav.group.admin": { en: "Administration", ml: "ഭരണം" },
  "topbar.recordCollection": {
    en: "Record Collection",
    ml: "പിരിവ് ചേർക്കുക",
  },
  "nav.dashboard": { en: "Dashboard", ml: "ഡാഷ്‌ബോർഡ്" },
  "nav.home": { en: "Home", ml: "ഹോം" },
  "nav.collections": { en: "Collections", ml: "പിരിവ്" },
  "nav.collect": { en: "Collect", ml: "പിരിക്കുക" },
  "nav.members": { en: "Members", ml: "അംഗങ്ങൾ" },
  "nav.expenses": { en: "Expenses", ml: "ചെലവുകൾ" },
  "nav.reports": { en: "Reports", ml: "റിപ്പോർട്ടുകൾ" },
  "nav.audit": { en: "Audit Log", ml: "ഓഡിറ്റ് ലോഗ്" },
  "nav.orgSettings": { en: "Org Settings", ml: "സ്ഥാപന ക്രമീകരണം" },
  "nav.importExcel": { en: "Import Excel", ml: "എക്സൽ ഇംപോർട്ട്" },
  "nav.users": { en: "Users", ml: "ഉപയോക്താക്കൾ" },
  "nav.security": { en: "Security", ml: "സുരക്ഷ" },
  "nav.privacy": { en: "Privacy Notice", ml: "സ്വകാര്യതാ അറിയിപ്പ്" },
  "nav.moreMenu": { en: "More Pages", ml: "കൂടുതൽ പേജുകൾ" },
  "nav.committeeNav": {
    en: "Committee navigation",
    ml: "കമ്മിറ്റി നാവിഗേഷൻ",
  },

  // Global Search (Cmd+K)
  "search.trigger": { en: "Search…", ml: "തിരയുക…" },
  "search.placeholder": {
    en: "Search households, members, or receipt #…",
    ml: "വീട്ടുപേര്, അംഗം, അല്ലെങ്കിൽ രസീത് # തിരയുക…",
  },
  "search.title": { en: "Global Search", ml: "ദ്രുത തിരച്ചിൽ" },
  "search.hint": {
    en: "Type a member name, house name, ward, or receipt number.",
    ml: "അംഗത്തിന്റെ പേര്, വീട്ടുപേര്, വാർഡ് അല്ലെങ്കിൽ രസീത് നമ്പർ ടൈപ്പ് ചെയ്യുക.",
  },
  "search.searching": { en: "Searching…", ml: "തിരയുന്നു…" },
  "search.noResults": {
    en: "No matching households, members, or receipts found.",
    ml: "പൊരുത്തപ്പെടുന്ന വീടുകളോ അംഗങ്ങളോ രസീതുകളോ കണ്ടെത്തിയില്ല.",
  },
  "search.households": { en: "Households", ml: "കുടുംബങ്ങൾ" },
  "search.members": { en: "Members", ml: "അംഗങ്ങൾ" },
  "search.receipts": { en: "Receipts", ml: "രസീതുകൾ" },
  "search.receiptPrefix": { en: "Receipt", ml: "രസീത്" },
  "search.error": {
    en: "Search is temporarily unavailable.",
    ml: "തിരച്ചിൽ താൽക്കാലികമായി ലഭ്യമല്ല.",
  },
  "search.escHint": { en: "ESC to close", ml: "അടയ്ക്കാൻ ESC" },

  // Offline Banner
  "offline.banner": {
    en: "You are offline. Live entries require an internet connection.",
    ml: "നിങ്ങൾ ഓഫ്‌ലൈനാണ്. പുതിയ രസീതുകൾ ചേർക്കാൻ ഇന്റർനെറ്റ് കണക്ഷൻ ആവശ്യമാണ്.",
  },
  "offline.reconnected": {
    en: "Back online — connection restored.",
    ml: "വീണ്ടും ഓൺലൈനിലായി — കണക്ഷൻ പുനഃസ്ഥാപിച്ചു.",
  },

  // Payment Modes
  "payment.CASH": { en: "Cash", ml: "ക്യാഷ്" },
  "payment.UPI": { en: "UPI / GPay", ml: "യുപിഐ" },
  "payment.BANK_TRANSFER": { en: "Bank Transfer", ml: "ബാങ്ക്" },
  "payment.CHEQUE": { en: "Cheque", ml: "ചെക്ക്" },

  // Dashboard KPIs & Sections
  "dashboard.collectorTitle": {
    en: "Field Collector Desk",
    ml: "ഫീൽഡ് പിരിവ് ഡെസ്ക്",
  },
  "dashboard.collectorSubtitle": {
    en: "My collections and ward pending dues",
    ml: "എന്റെ പിരിവും വാർഡ് കുടിശ്ശികയും",
  },
  "dashboard.treasurySubtitle": {
    en: "Treasury Dashboard",
    ml: "ട്രഷറി ഡാഷ്‌ബോർഡ്",
  },
  "dashboard.myCollections": { en: "My Collections", ml: "എന്റെ പിരിവ്" },
  "dashboard.myCashHandIn": { en: "My Cash Hand-in", ml: "എന്റെ ക്യാഷ് പിരിവ്" },
  "dashboard.myUpiDigital": {
    en: "My UPI & Digital",
    ml: "യുപിഐ / ഡിജിറ്റൽ",
  },
  "dashboard.variPending": { en: "Vari Pending", ml: "മാസവരി കുടിശ്ശിക" },
  "dashboard.openingBalance": { en: "Opening Balance", ml: "പ്രാരംഭ ബാലൻസ്" },
  "dashboard.monthlyCollected": {
    en: "Monthly Collected",
    ml: "മാസത്തെ പിരിവ്",
  },
  "dashboard.monthlyExpenses": {
    en: "Monthly Expenses",
    ml: "മാസത്തെ ചെലവ്",
  },
  "dashboard.netTreasuryBalance": {
    en: "Net Treasury Balance",
    ml: "ട്രഷറി ബാലൻസ്",
  },
  "dashboard.pendingVari": { en: "Pending Vari", ml: "മാസവരി കുടിശ്ശിക" },
  "dashboard.monthlyInflows": { en: "Monthly Inflows", ml: "മാസത്തെ വരവ്" },
  "dashboard.monthlyOutflows": { en: "Monthly Outflows", ml: "മാസത്തെ ചെലവ്" },
  "dashboard.closingBalance": { en: "Closing Balance", ml: "അന്തിമ ബാലൻസ്" },
  "dashboard.variArrears": { en: "Vari Arrears", ml: "കുടിശ്ശിക" },
  "dashboard.incomeVsExpenses": {
    en: "Monthly Income vs. Expenses",
    ml: "പ്രതിമാസ വരവും ചെലവും",
  },
  "dashboard.modeSplitCollector": {
    en: "My Collection Mode Split",
    ml: "എന്റെ പണമടവ് രീതി വിഭജനം",
  },
  "dashboard.modeSplitTreasury": {
    en: "Payment Mode Split",
    ml: "പണമടവ് രീതി വിഭജനം",
  },
  "dashboard.fundBreakdown": {
    en: "Fund Categories Breakdown",
    ml: "മഹല്ല് ഫണ്ട് വിഭാഗങ്ങൾ",
  },
  "dashboard.streamCollector": {
    en: "Recent Receipts",
    ml: "സമീപകാല രസീതുകൾ",
  },
  "dashboard.streamTreasury": {
    en: "Recent Collections & Activity",
    ml: "സമീപകാല പിരിവുകളും ഇടപാടുകളും",
  },
  "dashboard.fullReports": { en: "Full Reports", ml: "പൂർണ്ണ റിപ്പോർട്ടുകൾ" },
  "dashboard.exportPdf": { en: "Export PDF", ml: "PDF ഡൗൺലോഡ്" },
  "dashboard.mode": { en: "Mode", ml: "രീതി" },
  "dashboard.inflows": { en: "Inflows", ml: "വരവ്" },
  "dashboard.outflows": { en: "Outflows", ml: "ചെലവ്" },
  "dashboard.closing": { en: "Closing", ml: "ബാക്കി" },
  "dashboard.net": { en: "Net", ml: "നെറ്റ്" },
  "dashboard.fundCategory": { en: "Fund Category", ml: "ഫണ്ട് വിഭാഗം" },
  "dashboard.emptyStream": {
    en: "No posted ledger entries recorded for this period.",
    ml: "ഈ കാലയളവിൽ രേഖപ്പെടുത്തിയ കണക്കുകളൊന്നുമില്ല.",
  },

  // Collector Bottom Drawer
  "drawer.receiptRecorded": {
    en: "Receipt Recorded",
    ml: "രസീത് രേഖപ്പെടുത്തി",
  },
  "drawer.allocationsSaved": {
    en: "Allocations Saved",
    ml: "രേഖപ്പെടുത്തിയ വിഹിതങ്ങൾ",
  },
  "drawer.sendWhatsApp": { en: "Share on WhatsApp", ml: "വാട്സ്ആപ്പിൽ പങ്കിടുക" },
  "drawer.viewPrint": {
    en: "View / Print Receipt",
    ml: "രസീത് കാണുക / പ്രിന്റ്",
  },
  "drawer.downloadPdf": {
    en: "Download PDF",
    ml: "PDF ഡൗൺലോഡ്",
  },
  "drawer.downloadImage": {
    en: "Download Image",
    ml: "ചിത്രം ഡൗൺലോഡ്",
  },
  "drawer.paymentMode": { en: "Payment Mode", ml: "പണമടവ് രീതി" },
  "drawer.fundHeads": { en: "Fund Heads", ml: "ഫണ്ട് വിഭാഗങ്ങൾ" },
  "drawer.additionalFunds": {
    en: "Additional Fund Contributions",
    ml: "മറ്റ് ഫണ്ട് സംഭാവനകൾ",
  },
  "drawer.collectionDate": {
    en: "Collection Date",
    ml: "പിരിവ് തീയതി",
  },
  "drawer.remarks": { en: "Remarks (optional)", ml: "കുറിപ്പ് (ഐച്ഛികം)" },
  "drawer.showQr": { en: "Show UPI QR", ml: "UPI QR കാണിക്കുക" },
  "drawer.hideQr": { en: "Hide UPI QR", ml: "UPI QR മറയ്ക്കുക" },
  "drawer.advance": { en: "Advance", ml: "മുൻകൂർ" },
  "drawer.partial": { en: "Partial", ml: "ഭാഗികം" },
  "drawer.due": { en: "Due", ml: "കുടിശ്ശിക" },
  "drawer.total": { en: "Total", ml: "ആകെ" },
  "drawer.confirm": { en: "Confirm", ml: "സ്ഥിരീകരിക്കുക" },
  "drawer.recording": {
    en: "Recording Receipt…",
    ml: "രസീത് സേവ് ചെയ്യുന്നു…",
  },
  "drawer.monthlyRate": { en: "Monthly rate", ml: "മാസവരി നിരക്ക്" },

  // Batch Collection Mode
  "batch.title": {
    en: "Friday / Committee Batch Collection",
    ml: "വെള്ളിയാഴ്ച / കമ്മിറ്റി ബാച്ച് പിരിവ്",
  },
  "batch.subtitle": {
    en: "Record up to 60 household receipts quickly in one batch entry.",
    ml: "ഒറ്റ ബാച്ചിൽ 60 കുടുംബ രസീതുകൾ വരെ വേഗത്തിൽ രേഖപ്പെടുത്താം.",
  },
  "batch.addMember": {
    en: "Add Household / Member",
    ml: "കുടുംബം / അംഗത്തെ ചേർക്കുക",
  },
  "batch.add": { en: "Add", ml: "ചേർക്കുക" },
  "batch.addPending": { en: "Add Pending", ml: "കുടിശ്ശിക ചേർക്കുക" },
  "batch.date": { en: "Batch Date", ml: "ബാച്ച് തീയതി" },
  "batch.cashTotal": { en: "Cash Total", ml: "ക്യാഷ് ആകെ" },
  "batch.upiTotal": { en: "UPI Total", ml: "യുപിഐ ആകെ" },
  "batch.bankCheque": { en: "Bank / Cheque", ml: "ബാങ്ക് / ചെക്ക്" },
  "batch.grandTotal": { en: "Grand Total", ml: "മൊത്തം തുക" },
  "batch.commit": { en: "Commit", ml: "സ്ഥിരീകരിക്കുക" },
  "batch.committing": {
    en: "Committing Batch…",
    ml: "ബാച്ച് സേവ് ചെയ്യുന്നു…",
  },
  "batch.empty": {
    en: "Add households above to start rapid Friday/committee batch entry.",
    ml: "ബാച്ച് പിരിവ് ആരംഭിക്കാൻ മുകളിൽ നിന്ന് കുടുംബങ്ങളെ ചേർക്കുക.",
  },
  "batch.startAnother": {
    en: "Start Another Batch",
    ml: "മറ്റൊരു ബാച്ച് ആരംഭിക്കുക",
  },

  // Collections
  "collections.title": {
    en: "Collections & Receipts",
    ml: "വരി പിരിവും രസീത് രജിസ്റ്ററും",
  },
  "collections.subtitle": {
    en: "Record numbered receipts, Cash or UPI installments, and optional WhatsApp confirmations.",
    ml: "ക്രമനമ്പറുള്ള രസീതുകൾ, ക്യാഷ്/യുപിഐ അടവുകൾ, വാട്സ്ആപ്പ് അറിയിപ്പ് എന്നിവ എളുപ്പത്തിൽ രേഖപ്പെടുത്താം.",
  },
  "collections.batchMode": {
    en: "Friday Batch Mode",
    ml: "വെള്ളിയാഴ്ച ബാച്ച് മോഡ്",
  },
  "collections.tabCollect": { en: "Collect Dues", ml: "വരി പിരിക്കുക" },
  "collections.tabRegister": {
    en: "Receipt Register",
    ml: "രസീത് രജിസ്റ്റർ",
  },
  "collections.pendingOnly": { en: "Pending only", ml: "കുടിശ്ശിക മാത്രം" },
  "collections.searchMembers": {
    en: "Search member, house name, house #, or code...",
    ml: "അംഗം, വീട്ടുപേര്, നമ്പർ, കോഡ് തിരയുക...",
  },
  "collections.searchReceipts": {
    en: "Receipt #, member, UTR...",
    ml: "രസീത് #, അംഗം, UTR...",
  },
  "collections.settled": { en: "Settled", ml: "തീർപ്പാക്കി" },
  "collections.upToDate": { en: "Up to date", ml: "കുടിശ്ശികയില്ല" },
  "collections.reprint": { en: "Reprint", ml: "റീപ്രിന്റ്" },
  "collections.void": { en: "Void", ml: "റദ്ദാക്കുക" },
  "collections.posted": { en: "Posted", ml: "രേഖപ്പെടുത്തി" },
  "collections.voided": { en: "Voided", ml: "റദ്ദാക്കി" },

  // Members Directory
  "members.title": {
    en: "Households & Members Register",
    ml: "കുടുംബങ്ങളും അംഗത്വ രജിസ്റ്ററും",
  },
  "members.searchTitle": {
    en: "Search & Filter Register",
    ml: "രജിസ്റ്ററിൽ തിരയുക",
  },
  "members.searchPlaceholder": {
    en: "Search name (EN/ML), house, code, or phone…",
    ml: "പേര് (EN/ML), വീട്, കോഡ്, ഫോൺ തിരയുക…",
  },
  "members.dpdpMasked": {
    en: "DPDP Phone Masking Active",
    ml: "DPDP ഫോൺ സുരക്ഷ സജീവം",
  },
  "members.allStatuses": { en: "All Statuses", ml: "എല്ലാ നിലകളും" },
  "members.viewLedger": { en: "View Ledger", ml: "ലെഡ്ജർ കാണുക" },
  "members.ledger": { en: "Ledger", ml: "ലെഡ്ജർ" },
  "members.monthlyVari": { en: "Monthly Vari", ml: "മാസവരി" },
  "members.noResults": {
    en: "No matching members found",
    ml: "പൊരുത്തപ്പെടുന്ന അംഗങ്ങളെ കണ്ടെത്തിയില്ല",
  },
  "members.showing": { en: "Showing", ml: "കാണിക്കുന്നത്" },
  "members.members": { en: "members", ml: "അംഗങ്ങൾ" },
  "members.settings": { en: "Mahallu Settings", ml: "മഹല്ല് ക്രമീകരണം" },

  // Reports
  "reports.title": {
    en: "Committee Financial Reports & Exports",
    ml: "കമ്മിറ്റി സാമ്പത്തിക റിപ്പോർട്ടുകളും എക്സ്പോർട്ടും",
  },
  "reports.tabYearly": {
    en: "Yearly Cashbook",
    ml: "വാർഷിക ക്യാഷ്ബുക്ക്",
  },
  "reports.tabMonthly": {
    en: "Monthly Cashbook",
    ml: "പ്രതിമാസ ക്യാഷ്ബുക്ക്",
  },
  "reports.tabDues": { en: "Dues Register", ml: "കുടിശ്ശിക രജിസ്റ്റർ" },
  "reports.exportExcel": { en: "Export Excel (.xlsx)", ml: "എക്സൽ (.xlsx)" },
  "reports.exportPdf": { en: "Export Malayalam PDF", ml: "മലയാളം PDF" },
  "reports.recalculating": {
    en: "Recalculating…",
    ml: "കണക്കാക്കുന്നു…",
  },
  "reports.annualInflows": { en: "Annual Inflows", ml: "വാർഷിക വരവ്" },
  "reports.annualOutflows": { en: "Annual Outflows", ml: "വാർഷിക ചെലവ്" },
  "reports.closingBalance": { en: "Closing Balance", ml: "അന്തിമ ബാലൻസ്" },
  "reports.opening": { en: "Opening", ml: "പ്രാരംഭം" },
  "reports.billedMembers": {
    en: "Billed Members",
    ml: "ബിൽ ചെയ്ത അംഗങ്ങൾ",
  },
  "reports.totalDue": { en: "Total Scheduled Due", ml: "ആകെ മാസവരി" },
  "reports.totalPaid": { en: "Total Monthly Vari Paid", ml: "ആകെ ലഭിച്ചത്" },
  "reports.totalPending": {
    en: "Total Pending (Per-Member Sum)",
    ml: "ആകെ കുടിശ്ശിക",
  },

  // Official Receipt
  "receipt.official": { en: "OFFICIAL RECEIPT", ml: "ഔദ്യോഗിക രസീത്" },
  "receipt.voided": { en: "VOIDED", ml: "റദ്ദാക്കിയത്" },
  "receipt.printA5": { en: "Print / Save PDF", ml: "പ്രിന്റ് / PDF സേവ്" },
  "receipt.printThermal": {
    en: "80mm Thermal",
    ml: "80mm തെർമൽ",
  },
  "receipt.downloadPdf": { en: "Download PDF", ml: "PDF ഡൗൺലോഡ്" },
  "receipt.downloadImage": { en: "Download Image", ml: "ചിത്രം ഡൗൺലോഡ്" },
  "receipt.shareWhatsApp": { en: "Share on WhatsApp", ml: "വാട്സ്ആപ്പിൽ പങ്കിടുക" },
  "receipt.receivedFrom": { en: "Received From", ml: "പേര്" },
  "receipt.houseWard": { en: "House & Ward", ml: "വീട്ടുപേര് & വാർഡ്" },
  "receipt.dateIst": { en: "Receipt Date", ml: "തീയതി" },
  "receipt.paymentMode": { en: "Payment Mode", ml: "പണമടച്ച രീതി" },
  "receipt.fundHead": { en: "Fund Head", ml: "ഫണ്ട് വിഭാഗം" },
  "receipt.period": { en: "Period", ml: "കാലയളവ്" },
  "receipt.amount": { en: "Amount", ml: "തുക" },
  "receipt.totalReceived": { en: "Total Received", ml: "ആകെ തുക" },
  "receipt.amountWords": { en: "Amount in Words", ml: "അക്ഷരത്തിൽ" },
  "receipt.remainingBalance": {
    en: "Remaining Monthly Vari Balance",
    ml: "ബാക്കി മാസവരി കുടിശ്ശിക",
  },
  "receipt.collectedBy": { en: "Collected By", ml: "സ്വീകരിച്ചത്" },
  "receipt.authorizedSignatory": {
    en: "Authorized Signatory",
    ml: "അംഗീകൃത ഒപ്പ്",
  },

  // DPDP Privacy Notice
  "privacy.title": {
    en: "Digital Personal Data Protection Privacy Notice",
    ml: "ഡിജിറ്റൽ വ്യക്തിഗത വിവര സംരക്ഷണ നിയമം (DPDP Act 2023) — സ്വകാര്യതാ അറിയിപ്പ്",
  },
  "privacy.compliant": {
    en: "DPDP Act, 2023 Compliant",
    ml: "DPDP നിയമം 2023 അനുസൃതം",
  },
  "privacy.dataFiduciary": { en: "Data Fiduciary", ml: "മഹല്ല് കമ്മിറ്റി" },
  "privacy.grievanceOfficer": {
    en: "Grievance Officer",
    ml: "പരാതി പരിഹാര ഉദ്യോഗസ്ഥൻ",
  },
  "privacy.committeeSignIn": {
    en: "Committee Sign In",
    ml: "കമ്മിറ്റി ലോഗിൻ",
  },
} as const satisfies Record<string, { en: string; ml: string }>;

export type TranslationKey = keyof typeof TRANSLATIONS;

export function t(locale: AppLocale, key: TranslationKey): string {
  return TRANSLATIONS[key][locale];
}
