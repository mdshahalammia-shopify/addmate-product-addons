import { data } from "react-router";
import { authenticate } from "../shopify.server";
import db from "../db.server";

const jsonHeaders = {
  "Content-Type": "application/json; charset=utf-8",
  "Cache-Control": "no-store",
};

function cleanString(value) {
  return typeof value === "string" ? value.trim() : "";
}

function normalizeHandle(value) {
  return cleanString(value).toLowerCase();
}

function formatOption(option) {
  return {
    id: option.id,
    productId: option.productId,
    productTitle: option.productTitle,
    productHandle: option.productHandle || "",
    variantId: option.variantId || "",
    variantTitle: option.variantTitle || "",
    imageUrl: option.imageUrl || "",
    price: option.price || "0",
    defaultSelected: Boolean(option.defaultSelected),
    sortOrder: option.sortOrder,
  };
}

function formatCondition(condition) {
  return {
    id: condition.id,
    triggerOptionId: condition.triggerOptionId,
    targetGroupId: condition.targetGroupId,
    action:
      condition.action === "HIDE"
        ? "HIDE"
        : "SHOW",
    enabled: Boolean(condition.enabled),
    priority: condition.priority,
  };
}

export async function loader({ request }) {
  try {
    await authenticate.public.appProxy(request);

    const url = new URL(request.url);

    const shop = cleanString(
      url.searchParams.get("shop"),
    );

    const productHandle = normalizeHandle(
      url.searchParams.get("handle"),
    );

    if (!shop) {
      return data(
        {
          success: false,
          message: "Shop domain is missing.",
          productHandle: "",
          groups: [],
          conditions: [],
        },
        {
          status: 400,
          headers: jsonHeaders,
        },
      );
    }

    if (!productHandle) {
      return data(
        {
          success: false,
          message: "Product handle is missing.",
          productHandle: "",
          groups: [],
          conditions: [],
        },
        {
          status: 400,
          headers: jsonHeaders,
        },
      );
    }

    const groups = await db.addonGroup.findMany({
      where: {
        shop,
        status: "ACTIVE",
        targetProductHandle: productHandle,
      },

      orderBy: [
        {
          priority: "asc",
        },
        {
          createdAt: "asc",
        },
      ],

      select: {
        id: true,
        title: true,
        description: true,
        displayType: true,
        required: true,
        priority: true,
        targetProductId: true,
        targetProductHandle: true,

        options: {
          orderBy: [
            {
              sortOrder: "asc",
            },
            {
              createdAt: "asc",
            },
          ],

          select: {
            id: true,
            productId: true,
            productTitle: true,
            productHandle: true,
            variantId: true,
            variantTitle: true,
            imageUrl: true,
            price: true,
            defaultSelected: true,
            sortOrder: true,
          },
        },

        conditionsAsTarget: {
          where: {
            shop,
            enabled: true,
          },

          orderBy: [
            {
              priority: "asc",
            },
            {
              createdAt: "asc",
            },
          ],

          select: {
            id: true,
            triggerOptionId: true,
            targetGroupId: true,
            action: true,
            enabled: true,
            priority: true,
          },
        },
      },
    });

    const formattedGroups = groups
      .map((group) => {
        const targetHandle = normalizeHandle(
          group.targetProductHandle,
        );

        const seenProductIds = new Set();
        const seenVariantIds = new Set();

        const filteredOptions = group.options.filter(
          (option) => {
            const optionHandle = normalizeHandle(
              option.productHandle,
            );

            const isTargetProductByHandle =
              Boolean(targetHandle) &&
              Boolean(optionHandle) &&
              optionHandle === targetHandle;

            const isTargetProductById =
              Boolean(group.targetProductId) &&
              option.productId ===
                group.targetProductId;

            if (
              isTargetProductByHandle ||
              isTargetProductById
            ) {
              return false;
            }

            const productKey = cleanString(
              option.productId,
            );

            const variantKey = cleanString(
              option.variantId,
            );

            if (
              variantKey &&
              seenVariantIds.has(variantKey)
            ) {
              return false;
            }

            if (
              !variantKey &&
              productKey &&
              seenProductIds.has(productKey)
            ) {
              return false;
            }

            if (variantKey) {
              seenVariantIds.add(variantKey);
            }

            if (productKey) {
              seenProductIds.add(productKey);
            }

            return true;
          },
        );

        return {
          id: group.id,
          title: group.title,
          description: group.description || "",
          displayType:
            group.displayType || "CHECKBOX",
          required: Boolean(group.required),
          priority: group.priority,

          options: filteredOptions.map(
            formatOption,
          ),

          conditions:
            group.conditionsAsTarget.map(
              formatCondition,
            ),
        };
      })
      .filter((group) => group.options.length > 0);

    const visibleGroupIds = new Set(
      formattedGroups.map((group) => group.id),
    );

    const visibleOptionIds = new Set(
      formattedGroups.flatMap((group) =>
        group.options.map((option) => option.id),
      ),
    );

    /**
     * Only expose conditions whose target group and
     * trigger option both exist in the current payload.
     */
    const formattedConditions = formattedGroups
      .flatMap((group) => group.conditions)
      .filter((condition) => {
        return (
          visibleGroupIds.has(
            condition.targetGroupId,
          ) &&
          visibleOptionIds.has(
            condition.triggerOptionId,
          )
        );
      });

    /**
     * Keep each group's condition list consistent with
     * the final validated top-level condition list.
     */
    const validConditionIds = new Set(
      formattedConditions.map(
        (condition) => condition.id,
      ),
    );

    const finalGroups = formattedGroups.map(
      (group) => ({
        ...group,

        conditions: group.conditions.filter(
          (condition) =>
            validConditionIds.has(condition.id),
        ),
      }),
    );

    return data(
      {
        success: true,
        productHandle,
        groups: finalGroups,
        conditions: formattedConditions,
      },
      {
        status: 200,
        headers: jsonHeaders,
      },
    );
  } catch (error) {
    console.error("AddMate proxy error:", error);

    return data(
      {
        success: false,
        message:
          "Unable to load product add-ons.",
        productHandle: "",
        groups: [],
        conditions: [],
      },
      {
        status: 500,
        headers: jsonHeaders,
      },
    );
  }
}