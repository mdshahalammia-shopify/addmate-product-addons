/*
  Warnings:

  - A unique constraint covering the columns `[groupId,productId]` on the table `AddonOption` will be added. If there are existing duplicate values, this will fail.

*/
-- CreateIndex
CREATE UNIQUE INDEX "AddonOption_groupId_productId_key" ON "AddonOption"("groupId", "productId");
