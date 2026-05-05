import { Router }     from "express";
import { db, kycTable } from "@workspace/db";
import { eq }           from "drizzle-orm";

const router = Router();

// GET /api/kyc/status
router.get("/kyc/status", async (req, res) => {
  if (!req.isAuthenticated()) { res.status(401).json({ error: "Unauthorized" }); return; }
  try {
    const [kyc] = await db.select().from(kycTable).where(eq(kycTable.userId, req.user.id));
    if (!kyc) {
      res.json({ status: "unverified", docType: null, adminNote: null, submittedAt: null, reviewedAt: null });
      return;
    }
    res.json({
      status:      kyc.status,
      docType:     kyc.docType,
      adminNote:   kyc.adminNote,
      submittedAt: kyc.submittedAt,
      reviewedAt:  kyc.reviewedAt,
    });
  } catch (err) {
    req.log.error({ err }, "KYC: error getting status");
    res.status(500).json({ error: "Internal server error" });
  }
});

// POST /api/kyc/submit
router.post("/kyc/submit", async (req, res) => {
  if (!req.isAuthenticated()) { res.status(401).json({ error: "Unauthorized" }); return; }

  const { docType, frontUrl, backUrl, selfieUrl } = req.body as Record<string, unknown>;

  const VALID_DOC_TYPES = ["passport", "national_id", "drivers_license"] as const;
  if (!docType || typeof docType !== "string" || !VALID_DOC_TYPES.includes(docType as typeof VALID_DOC_TYPES[number])) {
    res.status(400).json({ error: "Invalid document type." }); return;
  }
  if (!frontUrl || typeof frontUrl !== "string" || !frontUrl.startsWith("data:image/")) {
    res.status(400).json({ error: "Front document image is required." }); return;
  }
  if (docType !== "passport" && (!backUrl || typeof backUrl !== "string" || !backUrl.startsWith("data:image/"))) {
    res.status(400).json({ error: "Back document image is required for this document type." }); return;
  }
  if (!selfieUrl || typeof selfieUrl !== "string" || !selfieUrl.startsWith("data:image/")) {
    res.status(400).json({ error: "Selfie photo is required." }); return;
  }

  try {
    const [existing] = await db.select({ id: kycTable.id, status: kycTable.status })
      .from(kycTable).where(eq(kycTable.userId, req.user.id));

    if (existing?.status === "approved") {
      res.status(400).json({ error: "Your KYC has already been approved." }); return;
    }
    if (existing?.status === "pending") {
      res.status(400).json({ error: "Your KYC is currently under review. Please wait for admin approval." }); return;
    }

    const now = new Date();
    if (existing) {
      await db.update(kycTable).set({
        status:     "pending",
        docType,
        frontUrl:   frontUrl as string,
        backUrl:    docType !== "passport" ? (backUrl as string) : null,
        selfieUrl:  selfieUrl as string,
        adminNote:  null,
        submittedAt: now,
        reviewedAt:  null,
      }).where(eq(kycTable.userId, req.user.id));
    } else {
      await db.insert(kycTable).values({
        userId:     req.user.id,
        status:     "pending",
        docType,
        frontUrl:   frontUrl as string,
        backUrl:    docType !== "passport" ? (backUrl as string) : null,
        selfieUrl:  selfieUrl as string,
        submittedAt: now,
      });
    }

    req.log.info({ userId: req.user.id, docType }, "KYC submitted for review");
    res.status(201).json({ status: "pending" });
  } catch (err) {
    req.log.error({ err }, "KYC: error submitting");
    res.status(500).json({ error: "Internal server error" });
  }
});

export default router;
