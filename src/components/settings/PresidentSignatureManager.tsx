"use client";

import {
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
  type PointerEvent,
} from "react";
import {
  CheckCircle2,
  Eraser,
  Loader2,
  PenTool,
  Trash2,
  Upload,
} from "lucide-react";
import { toast } from "sonner";
import {
  removePresidentSignatureAction,
  updatePresidentSignatureAction,
} from "@/actions/org.actions";
import { usePreferences } from "@/components/providers/PreferencesProvider";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { formatDateIst } from "@/lib/dates";
import { cn } from "@/lib/utils";

interface PresidentSignatureManagerProps {
  initialSignatureDataUrl: string | null;
  initialSignatoryName: string | null;
  initialSignatoryTitle: string;
  initialUpdatedAt: string | null;
  defaultName: string;
}

const MAX_UPLOAD_INPUT_BYTES = 5 * 1024 * 1024; // 5 MB raw file before client normalization
const ALLOWED_UPLOAD_TYPES = new Set([
  "image/png",
  "image/webp",
  "image/jpeg",
]);

/**
 * Normalizes any uploaded PNG/WebP/JPEG signature image onto a clean, crisp
 * transparent PNG (max 640×220px, <= 300 KB) so receipts & PDFs look sharp.
 */
async function normalizeUploadedSignatureToPng(file: File): Promise<string> {
  if (!ALLOWED_UPLOAD_TYPES.has(file.type)) {
    throw new Error("Please select a PNG, WebP, or JPEG image file.");
  }
  if (file.size > MAX_UPLOAD_INPUT_BYTES) {
    throw new Error("File is too large. Please upload an image under 5 MB.");
  }

  const bitmapUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error("Unable to read image file."));
      el.src = bitmapUrl;
    });

    const maxW = 640;
    const maxH = 220;
    const scale = Math.min(1, maxW / img.width, maxH / img.height);
    const targetW = Math.max(1, Math.round(img.width * scale));
    const targetH = Math.max(1, Math.round(img.height * scale));

    const canvas = document.createElement("canvas");
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      throw new Error("Canvas context unavailable in this browser.");
    }
    ctx.clearRect(0, 0, targetW, targetH);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(img, 0, 0, targetW, targetH);

    let dataUrl = canvas.toDataURL("image/png");
    if (dataUrl.length > 390_000) {
      dataUrl = canvas.toDataURL("image/webp", 0.85);
    }
    if (dataUrl.length > 410_000) {
      throw new Error(
        "Normalized signature still exceeds 300 KB. Please crop tightly around the signature.",
      );
    }
    return dataUrl;
  } finally {
    URL.revokeObjectURL(bitmapUrl);
  }
}

export function PresidentSignatureManager({
  initialSignatureDataUrl,
  initialSignatoryName,
  initialSignatoryTitle,
  initialUpdatedAt,
  defaultName,
}: PresidentSignatureManagerProps) {
  const { locale } = usePreferences();
  const isMl = locale === "ml";

  const [mode, setMode] = useState<"upload" | "draw">("upload");
  const [savedSignature, setSavedSignature] = useState<string | null>(
    initialSignatureDataUrl,
  );
  const [draftSignature, setDraftSignature] = useState<string | null>(
    initialSignatureDataUrl,
  );
  const [signatoryName, setSignatoryName] = useState<string>(
    initialSignatoryName?.trim() || defaultName,
  );
  const [signatoryTitle, setSignatoryTitle] = useState<string>(
    initialSignatoryTitle?.trim() || "President",
  );
  const [updatedAt, setUpdatedAt] = useState<string | null>(initialUpdatedAt);
  const [saving, setSaving] = useState(false);
  const [removing, setRemoving] = useState(false);

  // Draw canvas state
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const drawingRef = useRef(false);
  const [hasDrawnStroke, setHasDrawnStroke] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (mode !== "draw") return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.strokeStyle = "#0F172A";
    ctx.lineWidth = 3;
  }, [mode]);

  function getCanvasCoords(event: PointerEvent<HTMLCanvasElement>) {
    const canvas = canvasRef.current!;
    const rect = canvas.getBoundingClientRect();
    const scaleX = canvas.width / rect.width;
    const scaleY = canvas.height / rect.height;
    return {
      x: (event.clientX - rect.left) * scaleX,
      y: (event.clientY - rect.top) * scaleY,
    };
  }

  function handlePointerDown(event: PointerEvent<HTMLCanvasElement>) {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    canvas.setPointerCapture(event.pointerId);
    drawingRef.current = true;
    const { x, y } = getCanvasCoords(event);
    ctx.strokeStyle = "#0F172A";
    ctx.lineWidth = 3.2;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.beginPath();
    ctx.moveTo(x, y);
  }

  function handlePointerMove(event: PointerEvent<HTMLCanvasElement>) {
    if (!drawingRef.current) return;
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    const { x, y } = getCanvasCoords(event);
    ctx.lineTo(x, y);
    ctx.stroke();
    setHasDrawnStroke(true);
  }

  function handlePointerUp() {
    if (!drawingRef.current) return;
    drawingRef.current = false;
    const canvas = canvasRef.current;
    if (canvas && hasDrawnStroke) {
      setDraftSignature(canvas.toDataURL("image/png"));
    }
  }

  function handleClearCanvas() {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (canvas && ctx) {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
    }
    setHasDrawnStroke(false);
    setDraftSignature(savedSignature);
  }

  async function handleFileChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;
    try {
      const normalized = await normalizeUploadedSignatureToPng(file);
      setDraftSignature(normalized);
      toast.success(
        isMl
          ? "ഒപ്പ് തയ്യാറാണ് — സേവ് ചെയ്യാൻ താഴെ ക്ലിക്ക് ചെയ്യുക."
          : "Signature image ready. Click Save Signature to apply.",
      );
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Invalid signature image.",
      );
    } finally {
      event.target.value = "";
    }
  }

  async function handleSave() {
    let payloadDataUrl = draftSignature;
    if (mode === "draw" && hasDrawnStroke && canvasRef.current) {
      payloadDataUrl = canvasRef.current.toDataURL("image/png");
    }

    if (!payloadDataUrl) {
      toast.error(
        isMl
          ? "ദയവായി ഒപ്പ് അപ്‌ലോഡ് ചെയ്യുകയോ വരയ്ക്കുകയോ ചെയ്യുക."
          : "Please upload or draw a signature first.",
      );
      return;
    }

    setSaving(true);
    try {
      const res = await updatePresidentSignatureAction({
        presidentSignatureDataUrl: payloadDataUrl,
        presidentSignatoryName: signatoryName.trim(),
        presidentSignatoryTitle: signatoryTitle.trim() || "President",
      });

      if (!res.ok) {
        toast.error(res.error.message);
        return;
      }

      setSavedSignature(res.data.presidentSignatureDataUrl);
      setDraftSignature(res.data.presidentSignatureDataUrl);
      setSignatoryName(res.data.presidentSignatoryName ?? defaultName);
      setSignatoryTitle(res.data.presidentSignatoryTitle ?? "President");
      setUpdatedAt(res.data.presidentSignatureUpdatedAt);
      toast.success(
        isMl
          ? "പ്രസിഡന്റിന്റെ ഡിജിറ്റൽ ഒപ്പ് സേവ് ചെയ്തു."
          : "President's digital signature saved.",
      );
    } catch {
      toast.error(
        isMl
          ? "ഒപ്പ് സേവ് ചെയ്യാനായില്ല."
          : "Unable to save digital signature.",
      );
    } finally {
      setSaving(false);
    }
  }

  async function handleRemove() {
    setRemoving(true);
    try {
      const res = await removePresidentSignatureAction();
      if (!res.ok) {
        toast.error(res.error.message);
        return;
      }
      setSavedSignature(null);
      setDraftSignature(null);
      setHasDrawnStroke(false);
      setUpdatedAt(res.data.presidentSignatureUpdatedAt);
      const canvas = canvasRef.current;
      canvas?.getContext("2d")?.clearRect(0, 0, canvas.width, canvas.height);
      toast.success(
        isMl ? "ഡിജിറ്റൽ ഒപ്പ് നീക്കം ചെയ്തു." : "Digital signature removed.",
      );
    } catch {
      toast.error(
        isMl
          ? "ഒപ്പ് നീക്കം ചെയ്യാനായില്ല."
          : "Unable to remove digital signature.",
      );
    } finally {
      setRemoving(false);
    }
  }

  return (
    <Card id="president-signature" className="max-w-2xl">
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <PenTool className="size-4 text-primary" aria-hidden="true" />
          <span>
            {isMl
              ? "പ്രസിഡന്റിന്റെ ഡിജിറ്റൽ ഒപ്പ്"
              : "President's Digital Signature"}
          </span>
        </CardTitle>
        <CardDescription>
          {isMl
            ? "ഔദ്യോഗിക രസീതുകളിലും PDF റിപ്പോർട്ടുകളിലും സ്വയമേവ പതിയും."
            : "Automatically stamped on official receipts, WhatsApp receipt images, and committee PDF reports."}
        </CardDescription>
      </CardHeader>

      <CardContent className="space-y-5">
        {/* Mode Switcher */}
        <div
          role="tablist"
          aria-label="Signature input mode"
          className="inline-flex rounded-lg border border-border bg-muted/60 p-1"
        >
          <button
            type="button"
            role="tab"
            aria-selected={mode === "upload"}
            onClick={() => setMode("upload")}
            className={cn(
              "inline-flex min-h-9 cursor-pointer items-center gap-1.5 rounded-md px-3 text-xs font-semibold transition-colors",
              mode === "upload"
                ? "bg-primary text-primary-foreground shadow-2xs"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            <Upload className="size-3.5" aria-hidden="true" />
            <span>{isMl ? "ചിത്രം അപ്‌ലോഡ്" : "Upload Image"}</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === "draw"}
            onClick={() => setMode("draw")}
            className={cn(
              "inline-flex min-h-9 cursor-pointer items-center gap-1.5 rounded-md px-3 text-xs font-semibold transition-colors",
              mode === "draw"
                ? "bg-primary text-primary-foreground shadow-2xs"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            <PenTool className="size-3.5" aria-hidden="true" />
            <span>{isMl ? "ഒപ്പ് വരയ്ക്കുക" : "Draw Signature"}</span>
          </button>
        </div>

        {/* Upload Mode */}
        {mode === "upload" ? (
          <div className="space-y-3">
            <input
              ref={fileInputRef}
              type="file"
              accept="image/png,image/webp,image/jpeg"
              onChange={handleFileChange}
              className="hidden"
              aria-label="Upload signature image"
            />
            <div className="flex flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-border bg-white p-5 text-center">
              {draftSignature ? (
                /* eslint-disable-next-line @next/next/no-img-element */
                <img
                  src={draftSignature}
                  alt="President signature preview"
                  className="max-h-24 w-auto object-contain"
                />
              ) : (
                <p className="text-xs text-slate-500">
                  {isMl
                    ? "PNG, WebP അല്ലെങ്കിൽ JPEG ഒപ്പ് ചിത്രം തിരഞ്ഞെടുക്കുക (പരമാവധി 300 KB)."
                    : "Upload a clean PNG, WebP, or JPEG signature image (transparent or white background)."}
                </p>
              )}
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => fileInputRef.current?.click()}
              >
                <Upload className="size-4" aria-hidden="true" />
                <span>
                  {draftSignature
                    ? isMl
                      ? "മറ്റൊരു ചിത്രം തിരഞ്ഞെടുക്കുക"
                      : "Replace Signature Image"
                    : isMl
                      ? "ചിത്രം തിരഞ്ഞെടുക്കുക"
                      : "Choose Signature Image"}
                </span>
              </Button>
            </div>
          </div>
        ) : (
          <div className="space-y-2">
            <div className="overflow-hidden rounded-xl border border-border bg-white">
              <canvas
                ref={canvasRef}
                width={640}
                height={200}
                onPointerDown={handlePointerDown}
                onPointerMove={handlePointerMove}
                onPointerUp={handlePointerUp}
                onPointerLeave={handlePointerUp}
                className="h-44 w-full touch-none cursor-crosshair bg-white"
              />
            </div>
            <div className="flex items-center justify-between text-xs text-muted-foreground">
              <span>
                {isMl
                  ? "മുകളിലെ വെളുത്ത ബോക്സിൽ ഒപ്പ് വരയ്ക്കുക."
                  : "Sign inside the white box above using mouse or touch."}
              </span>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={handleClearCanvas}
              >
                <Eraser className="size-3.5" aria-hidden="true" />
                <span>{isMl ? "മായ്ക്കുക" : "Clear"}</span>
              </Button>
            </div>
          </div>
        )}

        {/* Signatory Name & Title */}
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="president-signatory-name">
              {isMl ? "ഒപ്പിടുന്നയാളുടെ പേര്" : "Signatory Name"}
            </Label>
            <Input
              id="president-signatory-name"
              value={signatoryName}
              onChange={(e) => setSignatoryName(e.target.value)}
              placeholder="e.g. Abdul Rahman Haji"
              maxLength={100}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="president-signatory-title">
              {isMl ? "പദവി" : "Title"}
            </Label>
            <Input
              id="president-signatory-title"
              value={signatoryTitle}
              onChange={(e) => setSignatoryTitle(e.target.value)}
              placeholder="President"
              maxLength={60}
            />
          </div>
        </div>

        {/* Status + Actions */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-4">
          <div className="text-xs text-muted-foreground">
            {savedSignature ? (
              <span className="inline-flex items-center gap-1.5 font-medium text-emerald-700 dark:text-emerald-400">
                <CheckCircle2 className="size-4" aria-hidden="true" />
                <span>
                  {isMl ? "സജീവമാണ്" : "Active on receipts & PDFs"}
                  {updatedAt
                    ? ` · ${formatDateIst(updatedAt, isMl ? "ml" : "en")}`
                    : ""}
                </span>
              </span>
            ) : (
              <span>
                {isMl
                  ? "ഒപ്പ് ഇതുവരെ ചേർത്തിട്ടില്ല."
                  : "No digital signature uploaded yet."}
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {savedSignature && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={removing || saving}
                onClick={handleRemove}
              >
                {removing ? (
                  <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                ) : (
                  <Trash2 className="size-4" aria-hidden="true" />
                )}
                <span>{isMl ? "നീക്കം ചെയ്യുക" : "Remove Signature"}</span>
              </Button>
            )}
            <Button
              type="button"
              size="sm"
              disabled={saving || removing}
              onClick={handleSave}
            >
              {saving ? (
                <Loader2 className="size-4 animate-spin" aria-hidden="true" />
              ) : (
                <CheckCircle2 className="size-4" aria-hidden="true" />
              )}
              <span>{isMl ? "ഒപ്പ് സേവ് ചെയ്യുക" : "Save Signature"}</span>
            </Button>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
