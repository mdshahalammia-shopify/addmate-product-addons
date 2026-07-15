-- CreateTable
CREATE TABLE "AddonCondition" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "shop" TEXT NOT NULL,
    "triggerOptionId" TEXT NOT NULL,
    "targetGroupId" TEXT NOT NULL,
    "action" TEXT NOT NULL DEFAULT 'SHOW',
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "priority" INTEGER NOT NULL DEFAULT 0,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "AddonCondition_triggerOptionId_fkey" FOREIGN KEY ("triggerOptionId") REFERENCES "AddonOption" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "AddonCondition_targetGroupId_fkey" FOREIGN KEY ("targetGroupId") REFERENCES "AddonGroup" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateIndex
CREATE INDEX "AddonCondition_shop_idx" ON "AddonCondition"("shop");

-- CreateIndex
CREATE INDEX "AddonCondition_triggerOptionId_idx" ON "AddonCondition"("triggerOptionId");

-- CreateIndex
CREATE INDEX "AddonCondition_targetGroupId_idx" ON "AddonCondition"("targetGroupId");

-- CreateIndex
CREATE UNIQUE INDEX "AddonCondition_triggerOptionId_targetGroupId_key" ON "AddonCondition"("triggerOptionId", "targetGroupId");
