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

export async function loader({ request }) {
  try {
    await authenticate.public.appProxy(request);

    const url = new URL(request.url);

    const shop = cleanString(url.searchParams.get("shop"));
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
      },
    });

    const formattedGroups = groups
      .map((group) => {
        const targetHandle = normalizeHandle(
          group.targetProductHandle,
        );

        const seenProductIds = new Set();
        const seenVariantIds = new Set();

        const filteredOptions = group.options.filter((option) => {
          const optionHandle = normalizeHandle(
            option.productHandle,
          );

          const isTargetProductByHandle =
            targetHandle &&
            optionHandle &&
            optionHandle === targetHandle;

          const isTargetProductById =
            group.targetProductId &&
            option.productId === group.targetProductId;

          if (
            isTargetProductByHandle ||
            isTargetProductById
          ) {
            return false;
          }

          const productKey = cleanString(option.productId);
          const variantKey = cleanString(option.variantId);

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
        });

        return {
          id: group.id,
          title: group.title,
          description: group.description || "",
          displayType: group.displayType || "CHECKBOX",
          required: Boolean(group.required),
          priority: group.priority,
          options: filteredOptions.map(formatOption),
        };
      })
      .filter((group) => group.options.length > 0);

    return data(
      {
        success: true,
        productHandle,
        groups: formattedGroups,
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
        message: "Unable to load product add-ons.",
        productHandle: "",
        groups: [],
      },
      {
        status: 500,
        headers: jsonHeaders,
      },
    );
  }
}