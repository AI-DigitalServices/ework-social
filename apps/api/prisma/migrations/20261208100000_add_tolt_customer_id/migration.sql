-- Affiliate tracking (Tolt): the partner-referred customer id, saved right after signup.
ALTER TABLE "User" ADD COLUMN "toltCustomerId" TEXT;
