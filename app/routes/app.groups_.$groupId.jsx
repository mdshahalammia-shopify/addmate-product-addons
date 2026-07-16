import {
  Form,
  redirect,
  useFetcher,
  useLoaderData,
  useNavigation,
} from "react-router";
import { useEffect, useMemo, useState } from "react";
import { useAppBridge } from "@shopify/app-bridge-react";
import { boundary } from "@shopify/shopify-app-react-router/server";
import { authenticate } from "../shopify.server";
import db from "../db.server";

/**
 * Safely read a string value from FormData.
 */
function getString(formData, key, fallback = "") {
  const value = formData.get(key);

  if (typeof value !== "string") {
    return fallback;
  }

  return value.trim();
}

/**
 * Get the first variant returned by Shopify Resource Picker.
 */
function getFirstVariant(product) {
  if (!Array.isArray(product?.variants)) {
    return null;
  }

  return product.variants[0] || null;
}

/**
 * Get the first available product image URL.
 */
function getProductImage(product) {
  if (!Array.isArray(product?.images)) {
    return "";
  }

  const image = product.images[0];

  return image?.originalSrc || image?.url || image?.src || "";
}

/**
 * Check whether two groups target the same Shopify product.
 */
function targetsSameProduct(groupA, groupB) {
  if (!groupA || !groupB) {
    return false;
  }

  if (
    groupA.targetProductId &&
    groupB.targetProductId &&
    groupA.targetProductId === groupB.targetProductId
  ) {
    return true;
  }

  if (
    groupA.targetProductHandle &&
    groupB.targetProductHandle &&
    groupA.targetProductHandle === groupB.targetProductHandle
  ) {
    return true;
  }

  return false;
}

/**
 * Load the selected add-on group.
 */
export const loader = async ({ request, params }) => {
  const { session } = await authenticate.admin(request);
  const shop = session.shop;
  const groupId = params.groupId;

  if (!groupId) {
    throw new Response("Group ID is required.", { status: 400 });
  }

  const group = await db.addonGroup.findFirst({
    where: { id: groupId, shop },
    include: {
      options: {
        orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
      },
      conditionsAsTarget: {
        orderBy: [{ priority: "asc" }, { createdAt: "asc" }],
        include: {
          triggerOption: {
            include: {
              group: {
                select: {
                  id: true,
                  title: true,
                  targetProductId: true,
                  targetProductHandle: true,
                },
              },
            },
          },
        },
      },
    },
  });

  if (!group) {
    throw new Response("Group not found.", { status: 404 });
  }

  let availableTriggerOptions = [];

  if (group.targetProductId || group.targetProductHandle) {
    const sameProductFilters = [];

    if (group.targetProductId) {
      sameProductFilters.push({ targetProductId: group.targetProductId });
    }

    if (group.targetProductHandle) {
      sameProductFilters.push({
        targetProductHandle: group.targetProductHandle,
      });
    }

    const candidateGroups = await db.addonGroup.findMany({
      where: {
        shop,
        id: { not: group.id },
        OR: sameProductFilters,
      },
      orderBy: [{ priority: "asc" }, { createdAt: "asc" }],
      select: {
        id: true,
        title: true,
        options: {
          orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
          select: {
            id: true,
            productTitle: true,
            variantTitle: true,
            imageUrl: true,
          },
        },
      },
    });

    availableTriggerOptions = candidateGroups.flatMap((candidateGroup) =>
      candidateGroup.options.map((option) => ({
        ...option,
        groupId: candidateGroup.id,
        groupTitle: candidateGroup.title,
      })),
    );
  }

  return { group, availableTriggerOptions };
};

/**
 * Handle all group and option updates.
 */
export const action = async ({ request, params }) => {
  const { session } = await authenticate.admin(request);
  const shop = session.shop;
  const groupId = params.groupId;

  if (!groupId) {
    throw new Response("Group ID is required.", {
      status: 400,
    });
  }

  const group = await db.addonGroup.findFirst({
    where: {
      id: groupId,
      shop,
    },

    select: {
      id: true,
      displayType: true,
      targetProductId: true,
      targetProductHandle: true,
    },
  });

  if (!group) {
    throw new Response("Group not found.", {
      status: 404,
    });
  }

  const formData = await request.formData();
  const actionType = getString(formData, "_action");

  /**
   * Save target product.
   */
  if (actionType === "target_product") {
    const targetProductId = getString(
      formData,
      "targetProductId",
    );

    const targetProductTitle = getString(
      formData,
      "targetProductTitle",
    );

    const targetProductHandle = getString(
      formData,
      "targetProductHandle",
    );

    if (!targetProductId || !targetProductTitle) {
      return {
        success: false,
        error: "Please select a valid target product.",
      };
    }

    await db.$transaction([
      /**
       * A target-product change invalidates:
       * 1. Rules that control this group.
       * 2. Rules in other groups triggered by this group's options.
       */
      db.addonCondition.deleteMany({
        where: {
          shop,
          OR: [
            {
              targetGroupId: group.id,
            },
            {
              triggerOption: {
                groupId: group.id,
              },
            },
          ],
        },
      }),

      db.addonGroup.update({
        where: { id: group.id },
        data: {
          targetProductId,
          targetProductTitle,
          targetProductHandle,
        },
      }),
    ]);

    return redirect(`/app/groups/${group.id}`);
  }

  /**
   * Add optional products.
   */
  if (actionType === "add_options") {
    const productsJson = getString(
      formData,
      "products",
      "[]",
    );

    let products = [];

    try {
      const parsedProducts = JSON.parse(productsJson);

      products = Array.isArray(parsedProducts)
        ? parsedProducts
        : [];
    } catch {
      return {
        success: false,
        error: "The selected product data is invalid.",
      };
    }

    if (products.length === 0) {
      return {
        success: false,
        error: "Please select at least one product.",
      };
    }

    const lastOption = await db.addonOption.findFirst({
      where: {
        groupId: group.id,
        shop,
      },

      orderBy: {
        sortOrder: "desc",
      },

      select: {
        sortOrder: true,
      },
    });

    let nextSortOrder =
      typeof lastOption?.sortOrder === "number"
        ? lastOption.sortOrder + 1
        : 0;

    for (const product of products) {
      if (!product?.id || !product?.title) {
        continue;
      }

      const existingOption =
        await db.addonOption.findUnique({
          where: {
            groupId_productId: {
              groupId: group.id,
              productId: product.id,
            },
          },

          select: {
            id: true,
          },
        });

      if (existingOption) {
        continue;
      }

      const variant = getFirstVariant(product);

      await db.addonOption.create({
        data: {
          shop,
          groupId: group.id,

          productId: product.id,
          productTitle: product.title,
          productHandle: product.handle || "",

          variantId: variant?.id || "",
          variantTitle:
            variant?.title || "Default Title",

          imageUrl: getProductImage(product),

          price:
            variant?.price !== undefined &&
            variant?.price !== null
              ? String(variant.price)
              : "",

          defaultSelected: false,
          sortOrder: nextSortOrder,
        },
      });

      nextSortOrder += 1;
    }

    return redirect(`/app/groups/${group.id}`);
  }

  /**
   * Remove one option.
   */
  if (actionType === "remove_option") {
    const optionId = getString(formData, "optionId");

    if (!optionId) {
      return {
        success: false,
        error: "Option ID is required.",
      };
    }

    await db.addonOption.deleteMany({
      where: {
        id: optionId,
        groupId: group.id,
        shop,
      },
    });

    return redirect(`/app/groups/${group.id}`);
  }

  /**
   * Toggle default-selected state.
   */
  if (actionType === "toggle_default") {
    const optionId = getString(formData, "optionId");

    const defaultSelected =
      getString(formData, "defaultSelected") === "true";

    if (!optionId) {
      return {
        success: false,
        error: "Option ID is required.",
      };
    }

    const option = await db.addonOption.findFirst({
      where: {
        id: optionId,
        groupId: group.id,
        shop,
      },

      select: {
        id: true,
      },
    });

    if (!option) {
      throw new Response("Add-on option not found.", {
        status: 404,
      });
    }

    /**
     * Radio and Dropdown groups can only have
     * one default-selected option.
     */
    if (
      defaultSelected &&
      ["RADIO", "DROPDOWN"].includes(group.displayType)
    ) {
      await db.$transaction([
        db.addonOption.updateMany({
          where: {
            groupId: group.id,
            shop,
          },

          data: {
            defaultSelected: false,
          },
        }),

        db.addonOption.update({
          where: {
            id: option.id,
          },

          data: {
            defaultSelected: true,
          },
        }),
      ]);
    } else {
      await db.addonOption.update({
        where: {
          id: option.id,
        },

        data: {
          defaultSelected,
        },
      });
    }

    return redirect(`/app/groups/${group.id}`);
  }

  /**
   * Save drag-and-drop order.
   */
  if (actionType === "reorder_options") {
    const optionIdsJson = getString(
      formData,
      "optionIds",
      "[]",
    );

    let submittedOptionIds = [];

    try {
      const parsedIds = JSON.parse(optionIdsJson);

      submittedOptionIds = Array.isArray(parsedIds)
        ? parsedIds.filter(
            (id) => typeof id === "string",
          )
        : [];
    } catch {
      return {
        success: false,
        error: "The submitted option order is invalid.",
      };
    }

    const existingOptions =
      await db.addonOption.findMany({
        where: {
          groupId: group.id,
          shop,
        },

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
        },
      });

    const existingOptionIds = existingOptions.map(
      (option) => option.id,
    );

    const allowedIds = new Set(existingOptionIds);
    const addedIds = new Set();

    const validSubmittedIds =
      submittedOptionIds.filter((id) => {
        if (!allowedIds.has(id)) {
          return false;
        }

        if (addedIds.has(id)) {
          return false;
        }

        addedIds.add(id);

        return true;
      });

    /**
     * Keep any existing options that were missing
     * from the submitted array.
     */
    const missingIds = existingOptionIds.filter(
      (id) => !addedIds.has(id),
    );

    const finalOptionIds = [
      ...validSubmittedIds,
      ...missingIds,
    ];

    await db.$transaction(
      finalOptionIds.map((optionId, index) =>
        db.addonOption.updateMany({
          where: {
            id: optionId,
            groupId: group.id,
            shop,
          },

          data: {
            sortOrder: index,
          },
        }),
      ),
    );

    return redirect(`/app/groups/${group.id}`);
  }

  /**
   * Create or update a conditional rule for this group.
   * The current group is always the target group.
   */
  if (actionType === "save_condition") {
    const triggerOptionId = getString(formData, "triggerOptionId");
    const conditionAction = getString(
      formData,
      "conditionAction",
      "SHOW",
    ).toUpperCase();

    if (!triggerOptionId) {
      return { success: false, error: "Please select a trigger option." };
    }

    if (!["SHOW", "HIDE"].includes(conditionAction)) {
      return { success: false, error: "Please select a valid action." };
    }

    if (!group.targetProductId && !group.targetProductHandle) {
      return {
        success: false,
        error: "Select a target product before creating conditional logic.",
      };
    }

    const triggerOption = await db.addonOption.findFirst({
      where: {
        id: triggerOptionId,
        shop,
        groupId: { not: group.id },
      },
      include: {
        group: {
          select: {
            id: true,
            targetProductId: true,
            targetProductHandle: true,
          },
        },
      },
    });

    if (!triggerOption) {
      return { success: false, error: "The trigger option is invalid." };
    }

    if (!targetsSameProduct(group, triggerOption.group)) {
      return {
        success: false,
        error: "Trigger and target groups must use the same target product.",
      };
    }

    const existing = await db.addonCondition.findUnique({
      where: {
        triggerOptionId_targetGroupId: {
          triggerOptionId,
          targetGroupId: group.id,
        },
      },
      select: { id: true },
    });

    if (existing) {
      await db.addonCondition.update({
        where: { id: existing.id },
        data: { action: conditionAction, enabled: true },
      });
    } else {
      const lastCondition = await db.addonCondition.findFirst({
        where: { targetGroupId: group.id, shop },
        orderBy: { priority: "desc" },
        select: { priority: true },
      });

      await db.addonCondition.create({
        data: {
          shop,
          triggerOptionId,
          targetGroupId: group.id,
          action: conditionAction,
          enabled: true,
          priority:
            typeof lastCondition?.priority === "number"
              ? lastCondition.priority + 1
              : 0,
        },
      });
    }

    return redirect(`/app/groups/${group.id}`);
  }

  if (actionType === "toggle_condition") {
    const conditionId = getString(formData, "conditionId");
    const enabled = getString(formData, "enabled") === "true";

    if (!conditionId) {
      return { success: false, error: "Condition ID is required." };
    }

    const result = await db.addonCondition.updateMany({
      where: { id: conditionId, targetGroupId: group.id, shop },
      data: { enabled },
    });

    if (result.count === 0) {
      throw new Response("Condition not found.", { status: 404 });
    }

    return redirect(`/app/groups/${group.id}`);
  }

  if (actionType === "remove_condition") {
    const conditionId = getString(formData, "conditionId");

    if (!conditionId) {
      return { success: false, error: "Condition ID is required." };
    }

    await db.addonCondition.deleteMany({
      where: { id: conditionId, targetGroupId: group.id, shop },
    });

    return redirect(`/app/groups/${group.id}`);
  }

  /**
   * Save general group information.
   */
  const title = getString(formData, "title");

  if (!title) {
    return {
      success: false,
      error: "Group title is required.",
    };
  }

  const priorityValue = Number(
    getString(formData, "priority", "0"),
  );

  const nextDisplayType = getString(
    formData,
    "displayType",
    "CHECKBOX",
  );

  await db.addonGroup.update({
    where: {
      id: group.id,
    },

    data: {
      title,

      description: getString(
        formData,
        "description",
      ),

      displayType: nextDisplayType,

      status: getString(
        formData,
        "status",
        "ACTIVE",
      ),

      required:
        getString(formData, "required") === "on",

      priority: Number.isFinite(priorityValue)
        ? priorityValue
        : 0,
    },
  });

  /**
   * Radio and Dropdown groups may only keep one
   * default-selected option after changing display type.
   */
  if (["RADIO", "DROPDOWN"].includes(nextDisplayType)) {
    const selectedDefaults = await db.addonOption.findMany({
      where: {
        groupId: group.id,
        shop,
        defaultSelected: true,
      },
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
      },
    });

    if (selectedDefaults.length > 1) {
      await db.addonOption.updateMany({
        where: {
          groupId: group.id,
          shop,
          id: {
            not: selectedDefaults[0].id,
          },
        },
        data: {
          defaultSelected: false,
        },
      });
    }
  }

  return redirect("/app/groups");
};

export default function EditAddonGroupPage() {
  const { group, availableTriggerOptions } = useLoaderData();

  const navigation = useNavigation();
  const fetcher = useFetcher();
  const shopify = useAppBridge();

  const [options, setOptions] = useState(
    group.options,
  );

  const [conditions, setConditions] = useState(
    group.conditionsAsTarget || [],
  );

  const [triggerOptionId, setTriggerOptionId] =
    useState("");

  const [conditionAction, setConditionAction] =
    useState("SHOW");

  const [draggedOptionId, setDraggedOptionId] =
    useState(null);

  const [dragOverOptionId, setDragOverOptionId] =
    useState(null);

  useEffect(() => {
    setOptions(group.options);
  }, [group.options]);

  useEffect(() => {
    setConditions(group.conditionsAsTarget || []);
  }, [group.conditionsAsTarget]);

  const triggerOptionsByGroup = useMemo(() => {
    const grouped = new Map();

    for (const option of availableTriggerOptions) {
      if (!grouped.has(option.groupId)) {
        grouped.set(option.groupId, {
          groupTitle: option.groupTitle,
          options: [],
        });
      }

      grouped.get(option.groupId).options.push(option);
    }

    return Array.from(grouped.entries()).map(([groupId, value]) => ({
      groupId,
      ...value,
    }));
  }, [availableTriggerOptions]);

  const isSaving =
    navigation.state === "submitting";

  const isOptionActionRunning =
    fetcher.state !== "idle";

  const fetcherError =
    fetcher.data &&
    fetcher.data.success === false &&
    typeof fetcher.data.error === "string"
      ? fetcher.data.error
      : "";

  const formatPrice = (price) => {
    const numericPrice = Number(price);

    if (!Number.isFinite(numericPrice)) {
      return "N/A";
    }

    return new Intl.NumberFormat("en-US", {
      style: "currency",
      currency: "USD",
    }).format(numericPrice);
  };

  /**
   * Open Resource Picker for target product.
   */
  const selectTargetProduct = async () => {
    const selected = await shopify.resourcePicker({
      type: "product",
      multiple: false,
    });

    if (!selected || selected.length === 0) {
      return;
    }

    const product = selected[0];

    fetcher.submit(
      {
        _action: "target_product",
        targetProductId: product.id,
        targetProductTitle: product.title,
        targetProductHandle: product.handle || "",
      },
      {
        method: "post",
      },
    );
  };

  /**
   * Open Resource Picker for add-on products.
   */
  const addOptionalProducts = async () => {
    const selected = await shopify.resourcePicker({
      type: "product",
      multiple: true,
    });

    if (!selected || selected.length === 0) {
      return;
    }

    fetcher.submit(
      {
        _action: "add_options",
        products: JSON.stringify(selected),
      },
      {
        method: "post",
      },
    );
  };

  /**
   * Remove an option.
   */
  const removeOption = (optionId) => {
    fetcher.submit(
      {
        _action: "remove_option",
        optionId,
      },
      {
        method: "post",
      },
    );
  };

  /**
   * Toggle default-selected state.
   */
  const toggleDefaultSelected = (
    optionId,
    checked,
  ) => {
    fetcher.submit(
      {
        _action: "toggle_default",
        optionId,
        defaultSelected: String(checked),
      },
      {
        method: "post",
      },
    );
  };

  const saveCondition = () => {
    if (!triggerOptionId) return;

    fetcher.submit(
      {
        _action: "save_condition",
        triggerOptionId,
        conditionAction,
      },
      { method: "post" },
    );

    setTriggerOptionId("");
    setConditionAction("SHOW");
  };

  const toggleCondition = (conditionId, enabled) => {
    fetcher.submit(
      {
        _action: "toggle_condition",
        conditionId,
        enabled: String(enabled),
      },
      { method: "post" },
    );
  };

  const removeCondition = (conditionId) => {
    fetcher.submit(
      { _action: "remove_condition", conditionId },
      { method: "post" },
    );
  };

  /**
   * Start dragging from the handle.
   */
  const handleDragStart = (event, optionId) => {
    setDraggedOptionId(optionId);

    event.dataTransfer.effectAllowed = "move";
    event.dataTransfer.setData(
      "text/plain",
      optionId,
    );
  };

  /**
   * Mark the card that the item is being dragged over.
   */
  const handleDragOver = (event, optionId) => {
    event.preventDefault();

    event.dataTransfer.dropEffect = "move";

    if (optionId !== dragOverOptionId) {
      setDragOverOptionId(optionId);
    }
  };

  /**
   * Reorder options and save their new positions.
   */
  const handleDrop = (event, targetOptionId) => {
    event.preventDefault();

    const sourceOptionId =
      draggedOptionId ||
      event.dataTransfer.getData("text/plain");

    setDraggedOptionId(null);
    setDragOverOptionId(null);

    if (
      !sourceOptionId ||
      sourceOptionId === targetOptionId
    ) {
      return;
    }

    const sourceIndex = options.findIndex(
      (option) => option.id === sourceOptionId,
    );

    const targetIndex = options.findIndex(
      (option) => option.id === targetOptionId,
    );

    if (sourceIndex === -1 || targetIndex === -1) {
      return;
    }

    const reorderedOptions = [...options];

    const [movedOption] = reorderedOptions.splice(
      sourceIndex,
      1,
    );

    reorderedOptions.splice(
      targetIndex,
      0,
      movedOption,
    );

    setOptions(reorderedOptions);

    fetcher.submit(
      {
        _action: "reorder_options",

        optionIds: JSON.stringify(
          reorderedOptions.map(
            (option) => option.id,
          ),
        ),
      },
      {
        method: "post",
      },
    );
  };

  const handleDragEnd = () => {
    setDraggedOptionId(null);
    setDragOverOptionId(null);
  };

  const goBack = () => {
    window.location.href = "/app/groups";
  };

  return (
    <s-page heading={`Edit: ${group.title}`}>
      <s-section>
        <Form method="post">
          <div
            style={{
              display: "grid",
              gap: "16px",
            }}
          >
            {fetcherError ? (
              <div
                role="alert"
                style={{
                  padding: "12px 14px",
                  border: "1px solid #e51c00",
                  borderRadius: "8px",
                  background: "#fff4f4",
                  color: "#8e1f0b",
                }}
              >
                {fetcherError}
              </div>
            ) : null}

            <label>
              Group title

              <input
                name="title"
                required
                defaultValue={group.title}
                style={{
                  width: "100%",
                  padding: "10px",
                }}
              />
            </label>

            <label>
              Description

              <input
                name="description"
                defaultValue={
                  group.description || ""
                }
                style={{
                  width: "100%",
                  padding: "10px",
                }}
              />
            </label>

            <label>
              Display type

              <select
                name="displayType"
                defaultValue={group.displayType}
                style={{
                  width: "100%",
                  padding: "10px",
                }}
              >
                <option value="CHECKBOX">
                  Checkbox
                </option>

                <option value="RADIO">
                  Radio
                </option>

                <option value="DROPDOWN">
                  Dropdown
                </option>
              </select>
            </label>

            <label>
              Status

              <select
                name="status"
                defaultValue={group.status}
                style={{
                  width: "100%",
                  padding: "10px",
                }}
              >
                <option value="ACTIVE">
                  Active
                </option>

                <option value="DRAFT">
                  Draft
                </option>
              </select>
            </label>

            <label
              style={{
                display: "flex",
                alignItems: "center",
                gap: "8px",
              }}
            >
              <input
                type="checkbox"
                name="required"
                defaultChecked={group.required}
              />

              Required add-on group
            </label>

            <label>
              Priority

              <input
                name="priority"
                type="number"
                defaultValue={group.priority}
                style={{
                  width: "100%",
                  padding: "10px",
                }}
              />
            </label>

            <s-section heading="Target product">
              <div
                style={{
                  display: "grid",
                  gap: "10px",
                }}
              >
                <p style={{ margin: 0 }}>
                  Current target:{" "}
                  <strong>
                    {group.targetProductTitle ||
                      "No product selected yet"}
                  </strong>
                </p>

                <p
                  style={{
                    margin: 0,
                    color: "#616161",
                    fontSize: "13px",
                  }}
                >
                  Changing the target product removes conditional rules
                  connected to this group, because those rules would no
                  longer belong to the same product.
                </p>

                <div>
                  <button
                    type="button"
                    onClick={selectTargetProduct}
                    disabled={isOptionActionRunning}
                  >
                    {isOptionActionRunning
                      ? "Please wait..."
                      : "Select target product"}
                  </button>
                </div>
              </div>
            </s-section>

            <s-section heading="Add-on options">
              <div
                style={{
                  display: "grid",
                  gap: "12px",
                }}
              >
                <div>
                  <p style={{ margin: 0 }}>
                    Total options:{" "}
                    <strong>{options.length}</strong>
                  </p>

                  {options.length > 1 && (
                    <p
                      style={{
                        margin: "5px 0 0",
                        color: "#616161",
                        fontSize: "13px",
                      }}
                    >
                      Drag the ☰ handle to change the
                      storefront order.
                    </p>
                  )}
                </div>

                {options.length > 0 ? (
                  <div
                    style={{
                      display: "grid",
                      gap: "10px",
                    }}
                  >
                    {options.map((option, index) => {
                      const isDragging =
                        draggedOptionId === option.id;

                      const isDragOver =
                        dragOverOptionId === option.id &&
                        draggedOptionId !== option.id;

                      return (
                        <div
                          key={option.id}
                          onDragOver={(event) =>
                            handleDragOver(
                              event,
                              option.id,
                            )
                          }
                          onDrop={(event) =>
                            handleDrop(
                              event,
                              option.id,
                            )
                          }
                          style={{
                            display: "flex",
                            alignItems: "center",
                            justifyContent:
                              "space-between",
                            gap: "16px",
                            padding: "12px",
                            border: isDragOver
                              ? "2px solid #2c6ecb"
                              : "1px solid #d8d8d8",
                            borderRadius: "8px",
                            background: isDragging
                              ? "#f1f1f1"
                              : "#ffffff",
                            opacity: isDragging
                              ? 0.55
                              : 1,
                            transition:
                              "border 0.15s ease, opacity 0.15s ease",
                          }}
                        >
                          <div
                            style={{
                              display: "flex",
                              alignItems: "center",
                              gap: "12px",
                              minWidth: 0,
                            }}
                          >
                            <button
                              type="button"
                              draggable={
                                !isOptionActionRunning
                              }
                              onDragStart={(event) =>
                                handleDragStart(
                                  event,
                                  option.id,
                                )
                              }
                              onDragEnd={handleDragEnd}
                              aria-label={`Reorder ${option.productTitle}`}
                              title="Drag to reorder"
                              disabled={
                                isOptionActionRunning
                              }
                              style={{
                                width: "32px",
                                height: "42px",
                                padding: 0,
                                border: 0,
                                background:
                                  "transparent",
                                flexShrink: 0,
                                fontSize: "22px",
                                lineHeight: 1,
                                color: "#616161",
                                cursor:
                                  isOptionActionRunning
                                    ? "wait"
                                    : "grab",
                                userSelect: "none",
                              }}
                            >
                              ☰
                            </button>

                            <div
                              style={{
                                width: "24px",
                                height: "24px",
                                display: "grid",
                                placeItems: "center",
                                flexShrink: 0,
                                borderRadius: "50%",
                                background: "#f1f1f1",
                                fontSize: "12px",
                                fontWeight: 600,
                              }}
                            >
                              {index + 1}
                            </div>

                            {option.imageUrl ? (
                              <img
                                src={option.imageUrl}
                                alt={option.productTitle}
                                width="64"
                                height="64"
                                style={{
                                  width: "64px",
                                  height: "64px",
                                  objectFit: "cover",
                                  borderRadius: "6px",
                                  border:
                                    "1px solid #e3e3e3",
                                  flexShrink: 0,
                                }}
                              />
                            ) : (
                              <div
                                style={{
                                  width: "64px",
                                  height: "64px",
                                  display: "grid",
                                  placeItems: "center",
                                  borderRadius: "6px",
                                  border:
                                    "1px solid #e3e3e3",
                                  background: "#f6f6f7",
                                  fontSize: "12px",
                                  flexShrink: 0,
                                }}
                              >
                                No image
                              </div>
                            )}

                            <div
                              style={{
                                display: "grid",
                                gap: "5px",
                                minWidth: 0,
                              }}
                            >
                              <strong>
                                {option.productTitle}
                              </strong>

                              <span>
                                Variant:{" "}
                                {option.variantTitle ||
                                  "Default"}
                              </span>

                              <span>
                                Price:{" "}
                                {formatPrice(
                                  option.price,
                                )}
                              </span>

                              <label
                                style={{
                                  display: "flex",
                                  alignItems: "center",
                                  gap: "8px",
                                  cursor:
                                    isOptionActionRunning
                                      ? "wait"
                                      : "pointer",
                                }}
                              >
                                <input
                                  type="checkbox"
                                  checked={
                                    option.defaultSelected
                                  }
                                  disabled={
                                    isOptionActionRunning
                                  }
                                  onChange={(event) =>
                                    toggleDefaultSelected(
                                      option.id,
                                      event.currentTarget
                                        .checked,
                                    )
                                  }
                                />

                                Default selected
                              </label>
                            </div>
                          </div>

                          <button
                            type="button"
                            onClick={() =>
                              removeOption(option.id)
                            }
                            disabled={
                              isOptionActionRunning
                            }
                          >
                            {isOptionActionRunning
                              ? "Please wait..."
                              : "Remove"}
                          </button>
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <p style={{ margin: 0 }}>
                    No optional products have been added
                    yet.
                  </p>
                )}

                <div>
                  <button
                    type="button"
                    onClick={addOptionalProducts}
                    disabled={isOptionActionRunning}
                  >
                    {isOptionActionRunning
                      ? "Please wait..."
                      : "Add optional products"}
                  </button>
                </div>
              </div>
            </s-section>

            <s-section heading="Conditional logic">
              <div style={{ display: "grid", gap: "16px" }}>
                <div>
                  <p style={{ margin: 0 }}>
                    Control when <strong>{group.title}</strong> appears on the
                    storefront.
                  </p>
                  <p
                    style={{
                      margin: "6px 0 0",
                      color: "#616161",
                      fontSize: "13px",
                    }}
                  >
                    Trigger options come from another add-on group assigned to
                    the same target product.
                  </p>
                </div>

                {!group.targetProductId && !group.targetProductHandle ? (
                  <div
                    style={{
                      padding: "12px",
                      border: "1px solid #f0c36d",
                      borderRadius: "8px",
                      background: "#fff8e5",
                    }}
                  >
                    Select a target product before creating conditional logic.
                  </div>
                ) : triggerOptionsByGroup.length === 0 ? (
                  <div
                    style={{
                      padding: "12px",
                      border: "1px solid #d8d8d8",
                      borderRadius: "8px",
                      background: "#f6f6f7",
                    }}
                  >
                    No trigger options are available. Create another
                    add-on group, assign it to this exact target product,
                    and add at least one option to that group.
                  </div>
                ) : (
                  <div
                    style={{
                      display: "grid",
                      gridTemplateColumns:
                        "minmax(0, 2fr) minmax(160px, 1fr) auto",
                      gap: "12px",
                      alignItems: "end",
                    }}
                  >
                    <label>
                      When this option is selected
                      <select
                        value={triggerOptionId}
                        onChange={(event) =>
                          setTriggerOptionId(event.currentTarget.value)
                        }
                        disabled={isOptionActionRunning}
                        style={{ width: "100%", padding: "10px" }}
                      >
                        <option value="">Select a trigger option</option>
                        {triggerOptionsByGroup.map((triggerGroup) => (
                          <optgroup
                            key={triggerGroup.groupId}
                            label={triggerGroup.groupTitle}
                          >
                            {triggerGroup.options.map((option) => (
                              <option key={option.id} value={option.id}>
                                {option.productTitle}
                                {option.variantTitle
                                  ? ` — ${option.variantTitle}`
                                  : ""}
                              </option>
                            ))}
                          </optgroup>
                        ))}
                      </select>
                    </label>

                    <label>
                      Then
                      <select
                        value={conditionAction}
                        onChange={(event) =>
                          setConditionAction(event.currentTarget.value)
                        }
                        disabled={isOptionActionRunning}
                        style={{ width: "100%", padding: "10px" }}
                      >
                        <option value="SHOW">Show this group</option>
                        <option value="HIDE">Hide this group</option>
                      </select>
                    </label>

                    <button
                      type="button"
                      onClick={saveCondition}
                      disabled={isOptionActionRunning || !triggerOptionId}
                    >
                      {isOptionActionRunning ? "Saving..." : "Add rule"}
                    </button>
                  </div>
                )}

                <div style={{ display: "grid", gap: "10px" }}>
                  <p style={{ margin: 0 }}>
                    Saved rules: <strong>{conditions.length}</strong>
                  </p>

                  {conditions.length > 0 ? (
                    conditions.map((condition) => (
                      <div
                        key={condition.id}
                        style={{
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "space-between",
                          gap: "16px",
                          padding: "12px",
                          border: "1px solid #d8d8d8",
                          borderRadius: "8px",
                          background: condition.enabled
                            ? "#ffffff"
                            : "#f6f6f7",
                          opacity: condition.enabled ? 1 : 0.7,
                        }}
                      >
                        <div style={{ display: "grid", gap: "5px" }}>
                          <strong>
                            {condition.action === "HIDE" ? "Hide" : "Show"}
                            {" this group"}
                          </strong>
                          <span>
                            When {" "}
                            <strong>
                              {condition.triggerOption.productTitle}
                            </strong>{" "}
                            is selected
                          </span>
                          <span
                            style={{ color: "#616161", fontSize: "13px" }}
                          >
                            Trigger group: {condition.triggerOption.group.title}
                          </span>
                        </div>

                        <div
                          style={{
                            display: "flex",
                            alignItems: "center",
                            gap: "10px",
                          }}
                        >
                          <label
                            style={{
                              display: "flex",
                              alignItems: "center",
                              gap: "7px",
                            }}
                          >
                            <input
                              type="checkbox"
                              checked={condition.enabled}
                              disabled={isOptionActionRunning}
                              onChange={(event) =>
                                toggleCondition(
                                  condition.id,
                                  event.currentTarget.checked,
                                )
                              }
                            />
                            Enabled
                          </label>

                          <button
                            type="button"
                            onClick={() => removeCondition(condition.id)}
                            disabled={isOptionActionRunning}
                          >
                            Remove
                          </button>
                        </div>
                      </div>
                    ))
                  ) : (
                    <p style={{ margin: 0, color: "#616161" }}>
                      No conditional rules have been added yet. Without a rule,
                      this group remains visible normally.
                    </p>
                  )}
                </div>
              </div>
            </s-section>

            <div
              style={{
                display: "flex",
                gap: "10px",
              }}
            >
              <button
                type="submit"
                disabled={
                  isSaving ||
                  isOptionActionRunning
                }
              >
                {isSaving
                  ? "Saving..."
                  : "Save changes"}
              </button>

              <button
                type="button"
                onClick={goBack}
                disabled={isSaving}
              >
                Back
              </button>
            </div>
          </div>
        </Form>
      </s-section>
    </s-page>
  );
}

export const headers = (headersArgs) => {
  return boundary.headers(headersArgs);
};