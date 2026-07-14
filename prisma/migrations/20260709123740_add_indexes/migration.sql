-- CreateIndex
CREATE INDEX "AddonGroup_shop_idx" ON "AddonGroup"("shop");

-- CreateIndex
CREATE INDEX "AddonGroup_targetProductId_idx" ON "AddonGroup"("targetProductId");

-- CreateIndex
CREATE INDEX "AddonOption_shop_idx" ON "AddonOption"("shop");

-- CreateIndex
CREATE INDEX "AddonOption_groupId_idx" ON "AddonOption"("groupId");

-- CreateIndex
CREATE INDEX "AddonOption_productId_idx" ON "AddonOption"("productId");

-- CreateIndex
CREATE INDEX "Bundle_shop_idx" ON "Bundle"("shop");

-- CreateIndex
CREATE INDEX "BundleItem_shop_idx" ON "BundleItem"("shop");

-- CreateIndex
CREATE INDEX "BundleItem_bundleId_idx" ON "BundleItem"("bundleId");

-- CreateIndex
CREATE INDEX "BundleItem_productId_idx" ON "BundleItem"("productId");
