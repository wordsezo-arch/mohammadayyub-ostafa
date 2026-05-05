import { useState, useRef, useEffect } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useLocation } from "wouter";
import {
  CheckCircle, Clock, XCircle, Upload, FileText,
  CreditCard, Car, User, ChevronRight, ShieldCheck, Camera, Loader2, AlertCircle, ArrowLeft, X
} from "lucide-react";
import { useToast } from "@/hooks/use-toast";

interface KycStatus {
  status: "unverified" | "pending" | "approved" | "rejected";
  docType: string | null;
  adminNote: string | null;
  submittedAt: string | null;
  reviewedAt: string | null;
}

const DOC_TYPES = [
  { id: "passport",          label: "Passport",          icon: FileText,   desc: "International passport — front page only" },
  { id: "national_id",       label: "National ID",        icon: CreditCard, desc: "Government-issued national identity card" },
  { id: "drivers_license",   label: "Driver's License",   icon: Car,        desc: "Valid driving license (front & back)" },
];

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload  = () => resolve(reader.result as string);
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

function UploadBox({
  label, sublabel, value, onChange, required = true,
}: {
  label: string; sublabel?: string;
  value: string | null; onChange: (v: string) => void; required?: boolean;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);

  const handleFile = async (file: File) => {
    if (!file.type.startsWith("image/")) return;
    const b64 = await fileToBase64(file);
    onChange(b64);
  };

  return (
    <div>
      <label className="text-xs font-semibold text-muted-foreground uppercase tracking-wider flex items-center gap-1.5 mb-1.5">
        {label}{required && <span className="text-red-400 normal-case font-normal">(required)</span>}
      </label>
      {value ? (
        <div className="relative rounded-lg overflow-hidden border border-emerald-500/40 group">
          <img src={value} alt={label} className="w-full h-36 object-cover" />
          <div className="absolute inset-0 bg-black/50 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center">
            <button
              onClick={() => onChange("")}
              className="text-xs text-white bg-destructive/80 hover:bg-destructive px-3 py-1.5 rounded-md transition-colors"
            >
              Replace
            </button>
          </div>
          <div className="absolute top-2 right-2 bg-emerald-500/90 rounded-full p-0.5">
            <CheckCircle className="h-4 w-4 text-white" />
          </div>
        </div>
      ) : (
        <button
          type="button"
          onClick={() => inputRef.current?.click()}
          onDragOver={e => { e.preventDefault(); setDragging(true); }}
          onDragLeave={() => setDragging(false)}
          onDrop={e => { e.preventDefault(); setDragging(false); const f = e.dataTransfer.files[0]; if (f) handleFile(f); }}
          className={`w-full h-32 rounded-lg border-2 border-dashed flex flex-col items-center justify-center gap-2 transition-colors ${
            dragging ? "border-primary bg-primary/5" : "border-border hover:border-primary/50 hover:bg-muted/30"
          }`}
        >
          <Upload className="h-6 w-6 text-muted-foreground" />
          <div className="text-xs text-center">
            <span className="text-primary font-medium">Click to upload</span>
            <span className="text-muted-foreground"> or drag & drop</span>
            {sublabel && <p className="text-muted-foreground mt-0.5">{sublabel}</p>}
          </div>
        </button>
      )}
      <input
        ref={inputRef} type="file" accept="image/*" className="hidden"
        onChange={e => { const f = e.target.files?.[0]; if (f) handleFile(f); e.target.value = ""; }}
      />
    </div>
  );
}

export default function KycPage() {
  const { toast } = useToast();
  const qc = useQueryClient();
  const [, navigate] = useLocation();
  const [step,       setStep]      = useState(1); // 1=docType 2=docs 3=selfie 4=review
  const [docType,    setDocType]   = useState<string | null>(null);
  const [frontUrl,   setFrontUrl]  = useState<string | null>(null);
  const [backUrl,    setBackUrl]   = useState<string | null>(null);
  const [selfieUrl,  setSelfieUrl] = useState<string | null>(null);
  const [submitting, setSubmitting]= useState(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") navigate("/");
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [navigate]);

  const { data: kycStatus, isLoading } = useQuery<KycStatus>({
    queryKey: ["kyc-status"],
    queryFn: () => fetch("/api/kyc/status", { credentials: "include" }).then(r => r.json()),
  });

  const handleSubmit = async () => {
    if (!docType || !frontUrl || !selfieUrl) return;
    if (docType !== "passport" && !backUrl) {
      toast({ title: "Back image required", description: "Please upload the back of your document.", variant: "destructive" }); return;
    }
    setSubmitting(true);
    try {
      const res = await fetch("/api/kyc/submit", {
        method: "POST", credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ docType, frontUrl, backUrl, selfieUrl }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Submission failed");
      qc.invalidateQueries({ queryKey: ["kyc-status"] });
      toast({ title: "KYC Submitted", description: "Your verification is under review. You'll be notified within 24–48 hours." });
    } catch (e: unknown) {
      toast({ title: "Error", description: (e as Error).message, variant: "destructive" });
    } finally { setSubmitting(false); }
  };

  if (isLoading) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center">
        <div className="h-8 w-8 border-2 border-primary border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }

  // ── Already approved ──────────────────────────────────────────────────────
  if (kycStatus?.status === "approved") {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center p-4">
        <div className="max-w-sm w-full rounded-2xl border border-emerald-500/30 bg-card p-8 text-center space-y-4">
          <div className="h-16 w-16 rounded-full bg-emerald-500/10 border-2 border-emerald-500/40 flex items-center justify-center mx-auto">
            <ShieldCheck className="h-8 w-8 text-emerald-400" />
          </div>
          <div>
            <h2 className="text-xl font-bold text-foreground">Verified ✓</h2>
            <p className="text-sm text-muted-foreground mt-1">Your identity has been verified. You have full access to all trading features.</p>
          </div>
          <div className="rounded-lg bg-emerald-500/5 border border-emerald-500/20 p-3 text-xs text-emerald-400">
            Account Status: <strong>Fully Verified</strong>
          </div>
          <Link href="/" className="block w-full py-2.5 rounded-md bg-primary text-primary-foreground text-sm font-semibold hover:bg-primary/90 transition-colors">
            Go to Terminal
          </Link>
        </div>
      </div>
    );
  }

  // ── Pending review ────────────────────────────────────────────────────────
  if (kycStatus?.status === "pending") {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center p-4">
        <div className="max-w-sm w-full rounded-2xl border border-yellow-500/30 bg-card p-8 text-center space-y-4">
          <div className="h-16 w-16 rounded-full bg-yellow-500/10 border-2 border-yellow-500/40 flex items-center justify-center mx-auto">
            <Clock className="h-8 w-8 text-yellow-400 animate-pulse" />
          </div>
          <div>
            <h2 className="text-xl font-bold text-foreground">Under Review</h2>
            <p className="text-sm text-muted-foreground mt-1">Your KYC documents have been submitted and are currently being reviewed by our compliance team.</p>
          </div>
          <div className="rounded-lg bg-yellow-500/5 border border-yellow-500/20 p-3 text-xs text-yellow-400 space-y-1 text-left">
            <p>• Review time: <strong>24–48 hours</strong></p>
            <p>• You'll receive a notification when approved</p>
            <p>• Do not submit again unless requested</p>
          </div>
          {kycStatus.submittedAt && (
            <p className="text-xs text-muted-foreground">
              Submitted: {new Date(kycStatus.submittedAt).toLocaleString()}
            </p>
          )}
        </div>
      </div>
    );
  }

  // ── Multi-step verification form ──────────────────────────────────────────
  const selectedDoc = DOC_TYPES.find(d => d.id === docType);

  return (
    <div className="min-h-screen bg-background">
      {/* Page header */}
      <div className="border-b border-border bg-card px-5 py-4">
        <div className="max-w-xl mx-auto">
          <div className="flex items-start justify-between gap-2 mb-1">
            <div className="flex items-center gap-2">
              <ShieldCheck className="h-5 w-5 text-primary" />
              <h1 className="text-lg font-bold">Identity Verification (KYC)</h1>
            </div>
            <Link
              href="/"
              className="flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium text-muted-foreground hover:text-foreground hover:bg-muted/50 transition-colors shrink-0 border border-border"
              title="Close and return to trading terminal (Esc)"
            >
              <X className="h-3.5 w-3.5" />
              Back to Terminal
            </Link>
          </div>
          <p className="text-sm text-muted-foreground">Required to unlock full trading access and withdrawals.</p>

          {/* Rejection notice */}
          {kycStatus?.status === "rejected" && (
            <div className="mt-3 flex items-start gap-2 rounded-md bg-destructive/10 border border-destructive/30 p-3 text-sm">
              <XCircle className="h-4 w-4 shrink-0 text-destructive mt-0.5" />
              <div>
                <p className="font-semibold text-destructive">Previous submission rejected</p>
                {kycStatus.adminNote && <p className="text-xs text-muted-foreground mt-0.5">Reason: {kycStatus.adminNote}</p>}
                <p className="text-xs text-muted-foreground mt-0.5">Please re-submit with valid documents.</p>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Step indicator */}
      <div className="border-b border-border bg-card/50">
        <div className="max-w-xl mx-auto px-5 py-3 flex items-center gap-2">
          {[
            { n: 1, label: "Document Type" },
            { n: 2, label: "Upload Docs" },
            { n: 3, label: "Selfie" },
            { n: 4, label: "Review" },
          ].map(({ n, label }, i, arr) => (
            <div key={n} className="flex items-center gap-2 flex-1 min-w-0">
              <div className={`h-6 w-6 rounded-full flex items-center justify-center text-xs font-bold shrink-0 transition-colors ${
                step > n ? "bg-emerald-500 text-white" : step === n ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground"
              }`}>
                {step > n ? <CheckCircle className="h-3.5 w-3.5" /> : n}
              </div>
              <span className={`text-xs hidden sm:inline truncate transition-colors ${step === n ? "text-foreground font-medium" : "text-muted-foreground"}`}>{label}</span>
              {i < arr.length - 1 && <div className="flex-1 h-px bg-border min-w-2" />}
            </div>
          ))}
        </div>
      </div>

      <div className="max-w-xl mx-auto px-5 py-7 space-y-6">

        {/* ── Step 1: Document Type ── */}
        {step === 1 && (
          <div className="space-y-4">
            <div>
              <h2 className="text-base font-semibold mb-1">Choose Document Type</h2>
              <p className="text-sm text-muted-foreground">Select the official government-issued document you'll use for verification.</p>
            </div>
            <div className="space-y-3">
              {DOC_TYPES.map(doc => {
                const Icon = doc.icon;
                const selected = docType === doc.id;
                return (
                  <button
                    key={doc.id}
                    onClick={() => setDocType(doc.id)}
                    className={`w-full flex items-center gap-4 p-4 rounded-xl border text-left transition-all ${
                      selected ? "border-primary bg-primary/5 shadow-sm" : "border-border hover:border-primary/50 hover:bg-muted/30"
                    }`}
                  >
                    <div className={`h-10 w-10 rounded-lg flex items-center justify-center shrink-0 ${selected ? "bg-primary/10" : "bg-muted"}`}>
                      <Icon className={`h-5 w-5 ${selected ? "text-primary" : "text-muted-foreground"}`} />
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className={`font-medium text-sm ${selected ? "text-primary" : "text-foreground"}`}>{doc.label}</p>
                      <p className="text-xs text-muted-foreground mt-0.5">{doc.desc}</p>
                    </div>
                    {selected && <CheckCircle className="h-5 w-5 text-primary shrink-0" />}
                  </button>
                );
              })}
            </div>
            <button
              onClick={() => setStep(2)}
              disabled={!docType}
              className="w-full h-11 rounded-md bg-primary text-primary-foreground font-semibold text-sm disabled:opacity-40 hover:bg-primary/90 transition-colors flex items-center justify-center gap-2"
            >
              Continue <ChevronRight className="h-4 w-4" />
            </button>
          </div>
        )}

        {/* ── Step 2: Upload Documents ── */}
        {step === 2 && selectedDoc && (
          <div className="space-y-5">
            <div>
              <h2 className="text-base font-semibold mb-1">Upload {selectedDoc.label}</h2>
              <p className="text-sm text-muted-foreground">
                Make sure the document is clear, fully visible, and not expired.
                {docType !== "passport" ? " Both front and back are required." : " Front page only."}
              </p>
            </div>

            <div className="rounded-md bg-muted/30 border border-border p-3 text-xs text-muted-foreground space-y-1">
              <p className="font-medium text-foreground">📋 Requirements:</p>
              <p>• High quality image (min. 500KB, max. 8MB)</p>
              <p>• All four corners visible, no glare or blur</p>
              <p>• Accepted formats: JPG, PNG, HEIC</p>
              <p>• Must not be expired</p>
            </div>

            <UploadBox label={`${selectedDoc.label} — Front`} sublabel="Clear photo of the front side" value={frontUrl} onChange={setFrontUrl} />
            {docType !== "passport" && (
              <UploadBox label={`${selectedDoc.label} — Back`} sublabel="Clear photo of the back side" value={backUrl} onChange={setBackUrl} />
            )}

            <div className="flex gap-3">
              <button onClick={() => setStep(1)} className="h-11 px-5 rounded-md border border-border text-sm font-medium hover:bg-muted/50 transition-colors">Back</button>
              <button
                onClick={() => setStep(3)}
                disabled={!frontUrl || (docType !== "passport" && !backUrl)}
                className="flex-1 h-11 rounded-md bg-primary text-primary-foreground font-semibold text-sm disabled:opacity-40 hover:bg-primary/90 transition-colors flex items-center justify-center gap-2"
              >
                Continue <ChevronRight className="h-4 w-4" />
              </button>
            </div>
          </div>
        )}

        {/* ── Step 3: Selfie ── */}
        {step === 3 && (
          <div className="space-y-5">
            <div>
              <h2 className="text-base font-semibold mb-1 flex items-center gap-2">
                <Camera className="h-5 w-5 text-primary" />Selfie with Document
              </h2>
              <p className="text-sm text-muted-foreground">Take a selfie holding your document next to your face.</p>
            </div>

            <div className="rounded-md bg-muted/30 border border-border p-3 text-xs text-muted-foreground space-y-1">
              <p className="font-medium text-foreground">📸 Selfie requirements:</p>
              <p>• Face clearly visible — no sunglasses or face coverings</p>
              <p>• Document held next to your face, text clearly readable</p>
              <p>• Good lighting, neutral background preferred</p>
              <p>• Photo taken today (not a screenshot of an old photo)</p>
            </div>

            <UploadBox label="Selfie Holding Document" sublabel="Face + document visible together" value={selfieUrl} onChange={setSelfieUrl} />

            <div className="flex gap-3">
              <button onClick={() => setStep(2)} className="h-11 px-5 rounded-md border border-border text-sm font-medium hover:bg-muted/50 transition-colors">Back</button>
              <button
                onClick={() => setStep(4)}
                disabled={!selfieUrl}
                className="flex-1 h-11 rounded-md bg-primary text-primary-foreground font-semibold text-sm disabled:opacity-40 hover:bg-primary/90 transition-colors flex items-center justify-center gap-2"
              >
                Review &amp; Submit <ChevronRight className="h-4 w-4" />
              </button>
            </div>
          </div>
        )}

        {/* ── Step 4: Review ── */}
        {step === 4 && selectedDoc && (
          <div className="space-y-5">
            <div>
              <h2 className="text-base font-semibold mb-1">Review &amp; Submit</h2>
              <p className="text-sm text-muted-foreground">Verify everything looks correct before submitting for review.</p>
            </div>

            {/* Document type badge */}
            <div className="flex items-center gap-3 p-3 rounded-lg border border-border bg-muted/30">
              <selectedDoc.icon className="h-5 w-5 text-primary shrink-0" />
              <div>
                <p className="text-xs text-muted-foreground">Document type</p>
                <p className="text-sm font-semibold">{selectedDoc.label}</p>
              </div>
            </div>

            {/* Uploaded images */}
            <div className="grid grid-cols-2 gap-3">
              {frontUrl && (
                <div className="space-y-1">
                  <p className="text-xs text-muted-foreground">Front</p>
                  <img src={frontUrl} alt="Front" className="w-full h-28 object-cover rounded-lg border border-border" />
                </div>
              )}
              {backUrl && (
                <div className="space-y-1">
                  <p className="text-xs text-muted-foreground">Back</p>
                  <img src={backUrl} alt="Back" className="w-full h-28 object-cover rounded-lg border border-border" />
                </div>
              )}
              {selfieUrl && (
                <div className="space-y-1 col-span-2 sm:col-span-1">
                  <p className="text-xs text-muted-foreground">Selfie</p>
                  <img src={selfieUrl} alt="Selfie" className="w-full h-28 object-cover rounded-lg border border-border" />
                </div>
              )}
            </div>

            {/* Privacy note */}
            <div className="flex items-start gap-2 rounded-md bg-muted/30 border border-border p-3 text-xs text-muted-foreground">
              <AlertCircle className="h-3.5 w-3.5 shrink-0 mt-0.5 text-primary" />
              <span>Your documents are encrypted and securely stored. They are only reviewed by our compliance team and are never shared with third parties. See our <Link href="/privacy" className="text-primary hover:underline">Privacy Policy</Link>.</span>
            </div>

            <div className="flex gap-3">
              <button onClick={() => setStep(3)} className="h-11 px-5 rounded-md border border-border text-sm font-medium hover:bg-muted/50 transition-colors">Back</button>
              <button
                onClick={handleSubmit}
                disabled={submitting}
                className="flex-1 h-11 rounded-md bg-primary text-primary-foreground font-semibold text-sm disabled:opacity-40 hover:bg-primary/90 transition-colors flex items-center justify-center gap-2"
              >
                {submitting ? <><Loader2 className="h-4 w-4 animate-spin" />Submitting…</> : <><ShieldCheck className="h-4 w-4" />Submit for Verification</>}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
