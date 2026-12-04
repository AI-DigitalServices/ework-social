-- AppSumo redemption codes. Only the SHA-256 hash of each code is stored.
CREATE TABLE "RedemptionCode" (
  "id" TEXT NOT NULL,
  "codeHash" TEXT NOT NULL,
  "source" TEXT NOT NULL DEFAULT 'appsumo',
  "plan" "Plan" NOT NULL DEFAULT 'GROWTH',
  "redeemedAt" TIMESTAMP(3),
  "redeemedByUserId" TEXT,
  "redeemedWorkspaceId" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "RedemptionCode_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "RedemptionCode_codeHash_key" ON "RedemptionCode"("codeHash");
CREATE INDEX "RedemptionCode_redeemedWorkspaceId_idx" ON "RedemptionCode"("redeemedWorkspaceId");

-- Same as every other public table: RLS on, the API connects as postgres and bypasses it.
ALTER TABLE "RedemptionCode" ENABLE ROW LEVEL SECURITY;
