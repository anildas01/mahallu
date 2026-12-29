"use client";

import type { PaymentMethod } from "@/db/schema";
import { formatDateIst } from "@/lib/dates";
import { formatRupeesIn } from "@/lib/i18n";
import type { ReceiptExportData } from "@/lib/reporting-engine";

export type ReceiptImageLang = "en" | "ml" | "bilingual";

const MODE_LABELS: Record<PaymentMethod, { en: string; ml: string }> = {
  CASH: { en: "Cash", ml: "ക്യാഷ്" },
  UPI: { en: "UPI / GPay", ml: "യുപിഐ" },
  BANK_TRANSFER: { en: "Bank Transfer", ml: "ബാങ്ക് ട്രാൻസ്ഫർ" },
  CHEQUE: { en: "Cheque", ml: "ചെക്ക്" },
};

function label(en: string, ml: string, lang: ReceiptImageLang): string {
  if (lang === "ml") return ml;
  if (lang === "bilingual") return `${en} / ${ml}`;
  return en;
}

function wrapTextLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  if (words.length === 0) return [""];
  const lines: string[] = [];
  let current = words[0] ?? "";
  for (let i = 1; i < words.length; i++) {
    const candidate = `${current} ${words[i]}`;
    if (ctx.measureText(candidate).width <= maxWidth) {
      current = candidate;
    } else {
      lines.push(current);
      current = words[i] ?? "";
    }
  }
  lines.push(current);
  return lines;
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

async function loadImageFromDataUrl(
  dataUrl: string,
): Promise<HTMLImageElement | null> {
  if (!/^data:image\/(png|webp);base64,[A-Za-z0-9+/=]+$/.test(dataUrl.trim())) {
    return null;
  }
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = dataUrl.trim();
  });
}

export interface GeneratedReceiptPng {
  blob: Blob;
  file: File;
  filename: string;
}

/**
 * Generates a crisp, high-DPI (`2x` = 1280px wide) PNG image of an Official
 * Mahallu Fund Receipt using the browser's loaded `Plus Jakarta Sans` and
 * `Noto Sans Malayalam` fonts plus the President's digital signature.
 */
export async function generateReceiptPng(
  receipt: ReceiptExportData,
  lang: ReceiptImageLang = "en",
): Promise<GeneratedReceiptPng> {
  if (typeof document === "undefined") {
    throw new Error("Receipt image generation requires a browser environment.");
  }

  if (document.fonts?.ready) {
    await document.fonts.ready;
  }

  const org = receipt.organization;
  const sigImg = org.presidentSignatureDataUrl
    ? await loadImageFromDataUrl(org.presidentSignatureDataUrl)
    : null;

  const fontSans =
    lang === "ml"
      ? '"Noto Sans Malayalam", "Plus Jakarta Sans", system-ui, sans-serif'
      : '"Plus Jakarta Sans", "Noto Sans Malayalam", system-ui, sans-serif';

  const logicalW = 640;
  const padX = 28;
  const innerW = logicalW - padX * 2;
  const scale = 2; // 1280px crisp 2x retina output

  // Pre-measure dynamic height using scratch canvas
  const measureCanvas = document.createElement("canvas");
  const mctx = measureCanvas.getContext("2d");
  if (!mctx) {
    throw new Error("Canvas 2D context unavailable.");
  }

  const wordsText =
    lang === "ml"
      ? receipt.amountWordsMl
      : lang === "bilingual"
        ? `${receipt.amountWordsEn} (${receipt.amountWordsMl})`
        : receipt.amountWordsEn;
  mctx.font = `600 13px ${fontSans}`;
  const wordsLines = wrapTextLines(mctx, wordsText, innerW - 28);

  const allocCount = Math.max(1, receipt.allocations.length);
  const voidH = receipt.status === "VOIDED" ? 56 : 0;
  const headerH = lang === "bilingual" ? 114 : 98;
  const metaH = 114;
  const tableH = 34 + allocCount * 36 + 38;
  const wordsH = 34 + wordsLines.length * 19;
  const balanceH = 40;
  const footerH = sigImg ? 104 : 84;
  const dpdpH = 34;

  const logicalH =
    24 + // outer top/bottom margin
    headerH +
    16 +
    voidH +
    (voidH > 0 ? 12 : 0) +
    metaH +
    16 +
    tableH +
    14 +
    wordsH +
    12 +
    balanceH +
    14 +
    footerH +
    10 +
    dpdpH +
    20;

  const canvas = document.createElement("canvas");
  canvas.width = logicalW * scale;
  canvas.height = logicalH * scale;

  const ctx = canvas.getContext("2d");
  if (!ctx) {
    throw new Error("Canvas 2D context unavailable.");
  }

  ctx.scale(scale, scale);
  ctx.textBaseline = "top";

  // Page outer canvas (soft alabaster)
  ctx.fillStyle = "#F8FAFC";
  ctx.fillRect(0, 0, logicalW, logicalH);

  // Outer institutional card with crisp border
  const cardX = 12;
  const cardY = 12;
  const cardW = logicalW - 24;
  const cardH = logicalH - 24;

  ctx.save();
  drawRoundedRect(ctx, cardX, cardY, cardW, cardH, 14);
  ctx.fillStyle = "#FFFFFF";
  ctx.fill();
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = "#CBD5E1";
  ctx.stroke();
  ctx.clip();

  // 1. Deep Kerala Emerald Header Gradient
  const grad = ctx.createLinearGradient(cardX, cardY, cardX + cardW, cardY + headerH);
  grad.addColorStop(0, "#064E3B");
  grad.addColorStop(1, "#065F46");
  ctx.fillStyle = grad;
  ctx.fillRect(cardX, cardY, cardW, headerH);

  const receiptDisplay =
    receipt.receiptNo !== null ? `#${receipt.receiptNo}` : `Legacy #${receipt.id}`;
  const isVoided = receipt.status === "VOIDED";

  // Header Left: Mahallu Name & Address
  let hy = cardY + 18;
  const hx = cardX + 20;
  ctx.fillStyle = "#FFFFFF";
  if (lang !== "ml") {
    ctx.font = `700 18px ${fontSans}`;
    ctx.fillText(org.mahalluNameEn, hx, hy, cardW - 205);
    hy += 24;
  }
  if (lang !== "en") {
    ctx.fillStyle = lang === "ml" ? "#FFFFFF" : "#D1FAE5";
    ctx.font = `${lang === "ml" ? "700 17px" : "600 14px"} "Noto Sans Malayalam", sans-serif`;
    ctx.fillText(org.mahalluNameMl, hx, hy, cardW - 205);
    hy += 22;
  }
  ctx.fillStyle = "#D1FAE5";
  ctx.font = `400 11.5px ${fontSans}`;
  const addrLine =
    lang === "ml"
      ? org.addressMl
      : lang === "bilingual"
        ? `${org.addressEn} · ${org.addressMl}`
        : org.addressEn;
  const addrWithReg = org.registrationNo
    ? `${addrLine} · Reg: ${org.registrationNo}`
    : addrLine;
  ctx.fillText(addrWithReg, hx, hy + 2, cardW - 210);

  // Header Right: Official Pill + Receipt # + Book/Page
  const badgeText = isVoided
    ? label("VOIDED", "റദ്ദാക്കിയത്", lang)
    : label("OFFICIAL RECEIPT", "ഔദ്യോഗിക രസീത്", lang);
  ctx.font = `700 10.5px ${fontSans}`;
  const badgeW = Math.min(176, ctx.measureText(badgeText).width + 20);
  const badgeX = cardX + cardW - 20 - badgeW;
  const badgeY = cardY + 16;
  drawRoundedRect(ctx, badgeX, badgeY, badgeW, 22, 11);
  ctx.fillStyle = isVoided ? "#FEE2E2" : "#D1FAE5";
  ctx.fill();
  ctx.fillStyle = isVoided ? "#991B1B" : "#064E3B";
  ctx.textAlign = "center";
  ctx.fillText(badgeText, badgeX + badgeW / 2, badgeY + 5);

  ctx.textAlign = "right";
  ctx.fillStyle = "#FFFFFF";
  ctx.font = `700 18px ${fontSans}`;
  ctx.fillText(receiptDisplay, cardX + cardW - 20, badgeY + 30);

  ctx.fillStyle = "#D1FAE5";
  ctx.font = `500 11px ${fontSans}`;
  ctx.fillText(
    `Book ${receipt.bookNo} · Page ${receipt.pageNo}`,
    cardX + cardW - 20,
    badgeY + 54,
  );
  ctx.textAlign = "left";

  let y = cardY + headerH + 16;
  const contentX = cardX + 20;
  const contentW = cardW - 40;

  // Optional Void Banner
  if (isVoided) {
    drawRoundedRect(ctx, contentX, y, contentW, voidH, 8);
    ctx.fillStyle = "#FEF2F2";
    ctx.fill();
    ctx.lineWidth = 1;
    ctx.strokeStyle = "#FECACA";
    ctx.stroke();

    ctx.fillStyle = "#991B1B";
    ctx.font = `700 12px ${fontSans}`;
    ctx.fillText(
      label("VOIDED RECEIPT", "റദ്ദാക്കിയ രസീത്", lang),
      contentX + 12,
      y + 10,
    );
    ctx.font = `400 11px ${fontSans}`;
    ctx.fillText(
      receipt.voidReason ?? "This receipt has been marked void.",
      contentX + 12,
      y + 29,
      contentW - 24,
    );
    y += voidH + 12;
  }

  // 2. Metadata Grid (2×2)
  drawRoundedRect(ctx, contentX, y, contentW, metaH, 8);
  ctx.fillStyle = "#F8FAFC";
  ctx.fill();
  ctx.lineWidth = 1;
  ctx.strokeStyle = "#E2E8F0";
  ctx.stroke();

  const col1X = contentX + 14;
  const col2X = contentX + contentW / 2 + 8;
  const colMaxW = contentW / 2 - 24;

  // Row 1: Received From | House & Ward
  ctx.fillStyle = "#64748B";
  ctx.font = `700 10px ${fontSans}`;
  ctx.fillText(
    label("RECEIVED FROM", "പേര്", lang),
    col1X,
    y + 11,
  );
  ctx.fillText(
    label("HOUSE & WARD", "വീട്ടുപേര് & വാർഡ്", lang),
    col2X,
    y + 11,
  );

  ctx.fillStyle = "#0F172A";
  ctx.font = `600 13px ${fontSans}`;
  const memberName =
    lang === "ml" && receipt.member.nameMl
      ? receipt.member.nameMl
      : receipt.member.nameEn;
  const houseName =
    lang === "ml" && receipt.member.houseNameMl
      ? receipt.member.houseNameMl
      : receipt.member.houseNameEn;
  ctx.fillText(memberName, col1X, y + 26, colMaxW);
  ctx.fillText(houseName, col2X, y + 26, colMaxW);

  ctx.fillStyle = "#64748B";
  ctx.font = `400 11px ${fontSans}`;
  const memberSub = receipt.member.memberCode
    ? `ID: ${receipt.member.memberCode}`
    : "";
  const houseSub = [
    receipt.member.wardNo ? `Ward ${receipt.member.wardNo}` : null,
    receipt.member.houseNo ? `House #${receipt.member.houseNo}` : null,
  ]
    .filter(Boolean)
    .join(" · ");
  if (memberSub) ctx.fillText(memberSub, col1X, y + 44, colMaxW);
  if (houseSub) ctx.fillText(houseSub, col2X, y + 44, colMaxW);

  // Row 2: Receipt Date | Payment Mode
  ctx.fillStyle = "#64748B";
  ctx.font = `700 10px ${fontSans}`;
  ctx.fillText(label("RECEIPT DATE", "തീയതി", lang), col1X, y + 66);
  ctx.fillText(label("PAYMENT MODE", "പണമടവ് രീതി", lang), col2X, y + 66);

  ctx.fillStyle = "#0F172A";
  ctx.font = `600 12.5px ${fontSans}`;
  ctx.fillText(
    formatDateIst(receipt.paidDate, lang === "ml" ? "ml" : "en"),
    col1X,
    y + 81,
    colMaxW,
  );
  const modeMeta = MODE_LABELS[receipt.paymentMethod];
  const modeStr =
    lang === "ml" ? modeMeta.ml : modeMeta.en;
  ctx.fillText(
    receipt.utrReference ? `${modeStr} · Ref: ${receipt.utrReference}` : modeStr,
    col2X,
    y + 81,
    colMaxW,
  );

  y += metaH + 16;

  // 3. Itemized Fund Breakdown Table
  ctx.save();
  drawRoundedRect(ctx, contentX, y, contentW, tableH, 8);
  ctx.clip();

  // Table Header
  ctx.fillStyle = "#047857";
  ctx.fillRect(contentX, y, contentW, 34);
  ctx.fillStyle = "#FFFFFF";
  ctx.font = `600 11.5px ${fontSans}`;
  ctx.fillText("#", contentX + 12, y + 10);
  ctx.fillText(label("Fund Head", "ഫണ്ട് വിഭാഗം", lang), contentX + 40, y + 10);
  ctx.fillText(label("Period", "കാലയളവ്", lang), contentX + 295, y + 10);
  ctx.textAlign = "right";
  ctx.fillText(label("Amount", "തുക", lang), contentX + contentW - 12, y + 10);
  ctx.textAlign = "left";

  let rowY = y + 34;
  receipt.allocations.forEach((alloc, idx) => {
    ctx.fillStyle = idx % 2 === 0 ? "#FFFFFF" : "#F8FAFC";
    ctx.fillRect(contentX, rowY, contentW, 36);

    ctx.strokeStyle = "#E2E8F0";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(contentX, rowY + 36);
    ctx.lineTo(contentX + contentW, rowY + 36);
    ctx.stroke();

    ctx.fillStyle = "#64748B";
    ctx.font = `500 11.5px ${fontSans}`;
    ctx.fillText(String(idx + 1), contentX + 12, rowY + 11);

    ctx.fillStyle = "#0F172A";
    ctx.font = `600 12.5px ${fontSans}`;
    const fundLabel = lang === "ml" ? alloc.fundNameMl : alloc.fundNameEn;
    ctx.fillText(fundLabel, contentX + 40, rowY + 10, 245);

    ctx.fillStyle = "#475569";
    ctx.font = `500 12px ${fontSans}`;
    const periodLabel = lang === "ml" ? alloc.periodLabelMl : alloc.periodLabelEn;
    ctx.fillText(periodLabel, contentX + 295, rowY + 11, 140);

    ctx.fillStyle = "#0F172A";
    ctx.font = `700 12.5px ${fontSans}`;
    ctx.textAlign = "right";
    ctx.fillText(
      formatRupeesIn(alloc.allocatedPaise, true),
      contentX + contentW - 12,
      rowY + 10,
    );
    ctx.textAlign = "left";

    rowY += 36;
  });

  // Total Footer Row
  ctx.fillStyle = "#ECFDF5";
  ctx.fillRect(contentX, rowY, contentW, 38);
  ctx.fillStyle = "#047857";
  ctx.fillRect(contentX, rowY, contentW, 2);

  ctx.fillStyle = "#064E3B";
  ctx.font = `700 13px ${fontSans}`;
  ctx.fillText(
    label("Total Received", "ആകെ തുക", lang),
    contentX + 12,
    rowY + 12,
  );
  ctx.textAlign = "right";
  ctx.font = `700 15px ${fontSans}`;
  ctx.fillText(
    formatRupeesIn(receipt.totalAmountPaise, true),
    contentX + contentW - 12,
    rowY + 10,
  );
  ctx.textAlign = "left";
  ctx.restore();

  // Table outer stroke
  drawRoundedRect(ctx, contentX, y, contentW, tableH, 8);
  ctx.lineWidth = 1;
  ctx.strokeStyle = "#CBD5E1";
  ctx.stroke();

  y += tableH + 14;

  // 4. Amount in Words Box
  drawRoundedRect(ctx, contentX, y, contentW, wordsH, 8);
  ctx.fillStyle = "#F8FAFC";
  ctx.fill();
  ctx.lineWidth = 1;
  ctx.strokeStyle = "#E2E8F0";
  ctx.stroke();
  // Emerald left accent stripe
  ctx.fillStyle = "#047857";
  ctx.fillRect(contentX, y + 1, 4, wordsH - 2);

  ctx.fillStyle = "#64748B";
  ctx.font = `700 10px ${fontSans}`;
  ctx.fillText(
    label("AMOUNT IN WORDS", "അക്ഷരത്തിൽ", lang),
    contentX + 14,
    y + 9,
  );
  ctx.fillStyle = "#0F172A";
  ctx.font = `600 13px ${fontSans}`;
  wordsLines.forEach((line, i) => {
    ctx.fillText(line, contentX + 14, y + 25 + i * 19);
  });

  y += wordsH + 12;

  // 5. Remaining Vari Balance Bar
  drawRoundedRect(ctx, contentX, y, contentW, balanceH, 8);
  ctx.fillStyle = "#FFFFFF";
  ctx.fill();
  ctx.lineWidth = 1;
  ctx.strokeStyle = "#E2E8F0";
  ctx.stroke();

  ctx.fillStyle = "#475569";
  ctx.font = `600 11.5px ${fontSans}`;
  const balLabel = `${label("Remaining Vari Balance", "ബാക്കി മാസവരി കുടിശ്ശിക", lang)}: `;
  ctx.fillText(balLabel, contentX + 12, y + 13);
  const balLabelW = ctx.measureText(balLabel).width;

  const balValue =
    receipt.remainingVariBalancePaise > 0
      ? formatRupeesIn(receipt.remainingVariBalancePaise, true)
      : lang === "ml"
        ? "₹0.00 (കുടിശ്ശികയില്ല)"
        : "₹0.00 (Up to date)";
  ctx.fillStyle =
    receipt.remainingVariBalancePaise > 0 ? "#B45309" : "#047857";
  ctx.font = `700 12px ${fontSans}`;
  ctx.fillText(balValue, contentX + 12 + balLabelW, y + 12);

  y += balanceH + 14;

  // 6. Collector & President Digital Signature Footer
  ctx.strokeStyle = "#E2E8F0";
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(contentX, y);
  ctx.lineTo(contentX + contentW, y);
  ctx.stroke();

  const footY = y + 12;
  ctx.fillStyle = "#475569";
  ctx.font = `600 11.5px ${fontSans}`;
  ctx.fillText(
    `${label("Collected By", "സ്വീകരിച്ചത്", lang)}: ${receipt.collector.name}${receipt.collector.collectorCode ? ` (${receipt.collector.collectorCode})` : ""}`,
    contentX,
    footY + (sigImg ? 32 : 18),
    contentW - 210,
  );
  ctx.fillStyle = "#64748B";
  ctx.font = `400 10.5px ${fontSans}`;
  ctx.fillText(
    `Immutable Receipt ${receiptDisplay} · Book ${receipt.bookNo} / Page ${receipt.pageNo}`,
    contentX,
    footY + (sigImg ? 50 : 36),
    contentW - 210,
  );

  // Right: President's Digital Signature Block
  const sigRightX = contentX + contentW;
  const sigLineW = 175;
  const sigTitle = org.presidentSignatoryTitle?.trim() || "President";
  const sigName = org.presidentSignatoryName?.trim() || "";

  if (sigImg) {
    const maxSigW = 165;
    const maxSigH = 48;
    const ratio = Math.min(maxSigW / sigImg.width, maxSigH / sigImg.height, 1);
    const drawW = sigImg.width * ratio;
    const drawH = sigImg.height * ratio;
    ctx.drawImage(
      sigImg,
      sigRightX - drawW,
      footY + (maxSigH - drawH),
      drawW,
      drawH,
    );

    const lineY = footY + maxSigH + 5;
    ctx.strokeStyle = "#0F172A";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(sigRightX - sigLineW, lineY);
    ctx.lineTo(sigRightX, lineY);
    ctx.stroke();

    ctx.textAlign = "right";
    ctx.fillStyle = "#0F172A";
    ctx.font = `700 11.5px ${fontSans}`;
    ctx.fillText(sigName || sigTitle, sigRightX, lineY + 5);
    ctx.fillStyle = "#64748B";
    ctx.font = `500 10px ${fontSans}`;
    ctx.fillText(
      sigName
        ? `${sigTitle} · ${label("Authorized Signatory", "അംഗീകൃത ഒപ്പ്", lang)}`
        : label("Authorized Signatory", "അംഗീകൃത ഒപ്പ്", lang),
      sigRightX,
      lineY + 20,
    );
    ctx.textAlign = "left";
  } else {
    const lineY = footY + 38;
    ctx.strokeStyle = "#94A3B8";
    ctx.setLineDash([3, 3]);
    ctx.beginPath();
    ctx.moveTo(sigRightX - sigLineW, lineY);
    ctx.lineTo(sigRightX, lineY);
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.textAlign = "right";
    ctx.fillStyle = "#0F172A";
    ctx.font = `600 11px ${fontSans}`;
    ctx.fillText(sigName || sigTitle, sigRightX, lineY + 5);
    ctx.fillStyle = "#64748B";
    ctx.font = `500 10px ${fontSans}`;
    ctx.fillText(
      label("Authorized Signatory", "അംഗീകൃത ഒപ്പ്", lang),
      sigRightX,
      lineY + 20,
    );
    ctx.textAlign = "left";
  }

  y += footerH + 10;

  // 7. Compact DPDP Footer
  ctx.strokeStyle = "#CBD5E1";
  ctx.setLineDash([3, 3]);
  ctx.beginPath();
  ctx.moveTo(contentX, y);
  ctx.lineTo(contentX + contentW, y);
  ctx.stroke();
  ctx.setLineDash([]);

  ctx.fillStyle = "#64748B";
  ctx.font = `400 9.5px ${fontSans}`;
  ctx.fillText(
    `DPDP Act 2023 (v${org.privacyPolicyVersion}) · Grievance Officer: ${org.grievanceOfficerName} (${org.grievanceOfficerContact})`,
    contentX,
    y + 9,
    contentW,
  );

  ctx.restore();

  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (b) => {
        if (b) resolve(b);
        else reject(new Error("Failed to encode receipt PNG image."));
      },
      "image/png",
      1,
    );
  });

  const cleanNo = receipt.receiptNo ?? receipt.id;
  const filename = `mahallu-receipt-${cleanNo}-${lang}.png`;
  const file = new File([blob], filename, { type: "image/png" });

  return { blob, file, filename };
}
