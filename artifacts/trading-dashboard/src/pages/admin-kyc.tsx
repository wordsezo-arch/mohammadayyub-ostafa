import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "wouter";
import {
  ShieldCheck, Clock, CheckCircle, XCircle,
  ChevronLeft, Eye, FileText, User, CreditCard, Car,
  Loader2, ChevronDown, ChevronUp
} from "lucide-react";
import { useToast } from "@/hooks/use-toast";

interface KycEntry {
  id: number;
  userId: string;
  userEmail: string;
  userName: string | null;
  status: "unverified" | "pending" | "approved" | "rejected";
  docType: string | null;
  frontUrl: string | null;
  backUrl: string | null;
  selfieUrl: string | null;
  adminNote: string | null;
  submittedAt: string | null;
  reviewedAt: string | null;
}

const STATUS_CONFIG = {
  pending:    { label: "Pending Review", cls: "bg-yellow-500/10 text-yellow-400 border-yellow-500/30",   icon: Clock        },
  approved:   { label: "Approved",       cls: "bg-emerald-500/10 text-emerald-400 border-emerald-500/30", icon: CheckCircle  },
  rejected:   { label: "Rejected",       cls: "bg-red-500/10 text-red-400 border-red-500/30",             icon: XCircle      },
  unverified: { label: "Unverified",     cls: "bg-muted/50 text-muted-foreground border-border",          icon: User         },
};

const DOC_ICONS: Record<string, React.ElementType> = {
  passport:         FileText,
  national_id:      CreditCard,
  drivers_license:  Car,
};

const DOC_LABELS: Record<string, string> = {
  passport:         "Passport",
  national_id:      "National ID",
  drivers_license:  "Driver's License",
};

function StatusBadge({ status }: { status: string }) {
  const cfg = STATUS_CONFIG[status as keyof typeof STATUS_CONFIG] ?? STATUS_CONFIG.unverified;
  const Icon = cfg.icon;
  return (
    <span className={`inline-flex items-center gap-1.5 text-xs px-2.5 py-1 rounded-full border font-medium ${cfg.cls}`}>
      <Icon className="h-3 w-3" />{cfg.label}
    </span>
  );
}

function ImageLightbox({ url, onClose }: { url: string; onClose: () => void }) {
  return (
    <div className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4" onClick={onClose}>
      <div className="relative max-w-2xl max-h-[90vh]" onClick={e => e.stopPropagation()}>
        <img src={url} alt="Document" className="max-w-full max-h-[85vh] object-contain rounded-lg shadow-2xl" />
        <button onClick={onClose} className="absolute top-2 right-2 h-8 w-8 rounded-full bg-black/60 hover:bg-black/80 flex items-center justify-center text-white transition-colors">
          <XCircle className="h-5 w-5" />
        </button>
      </div>
    </div>
  );
}

function KycRow({ entry, onRefresh }: { entry: KycEntry; onRefresh: () => void }) {
  const [expanded,    setExpanded]    = useState(false);
  const [lightboxUrl, setLightboxUrl] = useState<string | null>(null);
  const [rejectNote,  setRejectNote]  = useState("");
  const [rejecting,   setRejecting]   = useState(false);
  const [processing,  setProcessing]  = useState<"approve" | "reject" | null>(null);
  const { toast } = useToast();

  const DocIcon = DOC_ICONS[entry.docType ?? ""] ?? FileText;
  const submittedDate = entry.submittedAt ? new Date(entry.submittedAt).toLocaleDateString() : "—";

  const handleApprove = async () => {
    setProcessing("approve");
    try {
      const res = await fetch(`/api/admin/kyc/${entry.id}/approve`, { method: "POST", credentials: "include" });
      if (!res.ok) throw new Error("Failed to approve");
      toast({ title: "KYC Approved", description: `${entry.userEmail} has been verified.` });
      onRefresh();
    } catch {
      toast({ title: "Error", description: "Failed to approve KYC.", variant: "destructive" });
    } finally { setProcessing(null); }
  };

  const handleReject = async () => {
    setProcessing("reject");
    try {
      const res = await fetch(`/api/admin/kyc/${entry.id}/reject`, {
        method: "POST", credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ note: rejectNote.trim() || undefined }),
      });
      if (!res.ok) throw new Error("Failed to reject");
      toast({ title: "KYC Rejected", description: `${entry.userEmail} has been notified.` });
      setRejecting(false); setRejectNote("");
      onRefresh();
    } catch {
      toast({ title: "Error", description: "Failed to reject KYC.", variant: "destructive" });
    } finally { setProcessing(null); }
  };

  return (
    <>
      {lightboxUrl && <ImageLightbox url={lightboxUrl} onClose={() => setLightboxUrl(null)} />}

      {/* Main row */}
      <div className={`border border-border rounded-xl overflow-hidden bg-card transition-all ${entry.status === "pending" ? "border-yellow-500/20" : ""}`}>
        <div className="flex items-center gap-3 p-4">
          <div className="h-9 w-9 rounded-full bg-muted flex items-center justify-center shrink-0">
            <User className="h-4 w-4 text-muted-foreground" />
          </div>
          <div className="flex-1 min-w-0">
            <p className="text-sm font-semibold truncate">{entry.userName ?? entry.userEmail}</p>
            <p className="text-xs text-muted-foreground truncate">{entry.userEmail}</p>
          </div>
          <div className="hidden sm:flex items-center gap-2 shrink-0">
            <DocIcon className="h-4 w-4 text-muted-foreground" />
            <span className="text-xs text-muted-foreground">{DOC_LABELS[entry.docType ?? ""] ?? "—"}</span>
          </div>
          <div className="hidden sm:block shrink-0">
            <p className="text-xs text-muted-foreground">{submittedDate}</p>
          </div>
          <StatusBadge status={entry.status} />
          <button
            onClick={() => setExpanded(v => !v)}
            className="p-2 rounded-md hover:bg-muted/50 transition-colors shrink-0"
          >
            {expanded ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
          </button>
        </div>

        {/* Expanded section */}
        {expanded && (
          <div className="border-t border-border p-4 space-y-4 bg-background/50">
            {/* Document images */}
            <div>
              <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wider mb-2">Submitted Documents</p>
              <div className="flex gap-3 flex-wrap">
                {entry.frontUrl && (
                  <div className="space-y-1">
                    <p className="text-xs text-muted-foreground">Front</p>
                    <button onClick={() => setLightboxUrl(entry.frontUrl!)} className="block relative group">
                      <img src={entry.frontUrl} alt="Front" className="h-24 w-36 object-cover rounded-lg border border-border group-hover:border-primary transition-colors" />
                      <div className="absolute inset-0 flex items-center justify-center bg-black/40 opacity-0 group-hover:opacity-100 rounded-lg transition-opacity">
                        <Eye className="h-5 w-5 text-white" />
                      </div>
                    </button>
                  </div>
                )}
                {entry.backUrl && (
                  <div className="space-y-1">
                    <p className="text-xs text-muted-foreground">Back</p>
                    <button onClick={() => setLightboxUrl(entry.backUrl!)} className="block relative group">
                      <img src={entry.backUrl} alt="Back" className="h-24 w-36 object-cover rounded-lg border border-border group-hover:border-primary transition-colors" />
                      <div className="absolute inset-0 flex items-center justify-center bg-black/40 opacity-0 group-hover:opacity-100 rounded-lg transition-opacity">
                        <Eye className="h-5 w-5 text-white" />
                      </div>
                    </button>
                  </div>
                )}
                {entry.selfieUrl && (
                  <div className="space-y-1">
                    <p className="text-xs text-muted-foreground">Selfie</p>
                    <button onClick={() => setLightboxUrl(entry.selfieUrl!)} className="block relative group">
                      <img src={entry.selfieUrl} alt="Selfie" className="h-24 w-36 object-cover rounded-lg border border-border group-hover:border-primary transition-colors" />
                      <div className="absolute inset-0 flex items-center justify-center bg-black/40 opacity-0 group-hover:opacity-100 rounded-lg transition-opacity">
                        <Eye className="h-5 w-5 text-white" />
                      </div>
                    </button>
                  </div>
                )}
              </div>
            </div>

            {/* Admin note (if rejected before) */}
            {entry.adminNote && (
              <div className="rounded-md bg-red-500/5 border border-red-500/20 p-3 text-xs">
                <span className="font-semibold text-red-400">Previous rejection reason: </span>
                <span className="text-muted-foreground">{entry.adminNote}</span>
              </div>
            )}

            {/* Action buttons for pending */}
            {entry.status === "pending" && (
              <div className="space-y-3">
                {rejecting ? (
                  <div className="space-y-2">
                    <label className="text-xs font-semibold text-muted-foreground">Rejection reason (optional)</label>
                    <textarea
                      value={rejectNote} onChange={e => setRejectNote(e.target.value)}
                      placeholder="e.g. Document expired, photo blurry, name mismatch…"
                      className="w-full h-20 rounded-md border border-border bg-muted/50 px-3 py-2 text-sm resize-none focus:outline-none focus:border-destructive"
                    />
                    <div className="flex gap-2">
                      <button onClick={() => { setRejecting(false); setRejectNote(""); }} className="h-9 px-4 rounded-md border border-border text-sm hover:bg-muted/50 transition-colors">Cancel</button>
                      <button onClick={handleReject} disabled={!!processing}
                        className="flex-1 h-9 rounded-md bg-destructive text-destructive-foreground text-sm font-semibold hover:bg-destructive/90 disabled:opacity-50 transition-colors flex items-center justify-center gap-2">
                        {processing === "reject" ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <XCircle className="h-3.5 w-3.5" />}
                        Confirm Reject
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="flex gap-2">
                    <button onClick={() => setRejecting(true)} disabled={!!processing}
                      className="h-10 px-5 rounded-md border border-destructive/40 text-destructive text-sm font-semibold hover:bg-destructive/10 disabled:opacity-50 transition-colors flex items-center gap-1.5">
                      <XCircle className="h-4 w-4" />Reject
                    </button>
                    <button onClick={handleApprove} disabled={!!processing}
                      className="flex-1 h-10 rounded-md bg-emerald-600 text-white text-sm font-semibold hover:bg-emerald-500 disabled:opacity-50 transition-colors flex items-center justify-center gap-1.5">
                      {processing === "approve" ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle className="h-4 w-4" />}
                      Approve Identity
                    </button>
                  </div>
                )}
              </div>
            )}

            {/* Already reviewed */}
            {(entry.status === "approved" || entry.status === "rejected") && entry.reviewedAt && (
              <p className="text-xs text-muted-foreground">
                Reviewed: {new Date(entry.reviewedAt).toLocaleString()}
              </p>
            )}
          </div>
        )}
      </div>
    </>
  );
}

export default function AdminKyc() {
  const qc  = useQueryClient();
  const [filter, setFilter] = useState<"all" | "pending" | "approved" | "rejected">("pending");

  const { data: entries = [], isLoading } = useQuery<KycEntry[]>({
    queryKey: ["admin-kyc"],
    queryFn: () => fetch("/api/admin/kyc", { credentials: "include" }).then(r => r.json()),
    refetchInterval: 15_000,
  });

  const filtered = filter === "all" ? entries : entries.filter(e => e.status === filter);

  const counts = {
    all:      entries.length,
    pending:  entries.filter(e => e.status === "pending").length,
    approved: entries.filter(e => e.status === "approved").length,
    rejected: entries.filter(e => e.status === "rejected").length,
  };

  return (
    <div className="min-h-screen bg-background text-foreground">
      <header className="sticky top-0 z-10 h-14 flex items-center gap-3 px-5 border-b border-border bg-card">
        <Link href="/admin/transactions" className="p-2 rounded-md hover:bg-muted/50 transition-colors text-muted-foreground hover:text-foreground">
          <ChevronLeft className="h-4 w-4" />
        </Link>
        <ShieldCheck className="h-5 w-5 text-primary" />
        <span className="font-bold">KYC Verification</span>
        {counts.pending > 0 && (
          <span className="ml-1 text-xs bg-yellow-500/20 border border-yellow-500/30 text-yellow-400 px-2 py-0.5 rounded-full font-bold">
            {counts.pending} pending
          </span>
        )}
        <div className="ml-auto" />
        <Link href="/admin/transactions" className="text-xs text-muted-foreground hover:text-foreground transition-colors">Transactions</Link>
        <Link href="/admin/users" className="text-xs text-muted-foreground hover:text-foreground transition-colors">Users</Link>
      </header>

      <div className="max-w-3xl mx-auto px-5 py-6 space-y-5">
        {/* Filter tabs */}
        <div className="flex gap-1 p-1 bg-muted rounded-lg w-fit">
          {(["pending", "all", "approved", "rejected"] as const).map(f => (
            <button
              key={f}
              onClick={() => setFilter(f)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors flex items-center gap-1.5 ${
                filter === f ? "bg-card text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground"
              }`}
            >
              {f.charAt(0).toUpperCase() + f.slice(1)}
              <span className={`text-[10px] px-1.5 py-0.5 rounded-full ${
                filter === f ? "bg-muted text-muted-foreground" : "bg-muted/50 text-muted-foreground"
              }`}>
                {counts[f]}
              </span>
            </button>
          ))}
        </div>

        {isLoading ? (
          <div className="flex items-center justify-center py-16">
            <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
          </div>
        ) : filtered.length === 0 ? (
          <div className="text-center py-16 text-muted-foreground space-y-2">
            <ShieldCheck className="h-10 w-10 mx-auto opacity-30" />
            <p className="text-sm">No {filter === "all" ? "" : filter} KYC submissions</p>
          </div>
        ) : (
          <div className="space-y-3">
            {filtered.map(entry => (
              <KycRow key={entry.id} entry={entry} onRefresh={() => qc.invalidateQueries({ queryKey: ["admin-kyc"] })} />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
