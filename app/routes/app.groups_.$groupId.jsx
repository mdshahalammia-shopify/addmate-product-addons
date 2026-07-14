import {
  Form,
  redirect,
  useFetcher,
  useLoaderData,
  useNavigation,
} from "react-router";
import { useEffect, useState } from "react";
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
 * Load the selected add-on group.
 */
export const loader = async ({ request, params }) => {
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

    include: {
      options: {
        orderBy: [
          {
            sortOrder: "asc",
          },
          {
            createdAt: "asc",
          },
        ],
      },
    },
  });

  if (!group) {
    throw new Response("Group not found.", {
      status: 404,
    });
  }

  return { group };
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

    await db.addonGroup.update({
      where: {
        id: group.id,
      },

      data: {
        targetProductId,
        targetProductTitle,
        targetProductHandle,
      },
    });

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

      displayType: getString(
        formData,
        "displayType",
        "CHECKBOX",
      ),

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

  return redirect("/app/groups");
};

export default function EditAddonGroupPage() {
  const { group } = useLoaderData();

  const navigation = useNavigation();
  const fetcher = useFetcher();
  const shopify = useAppBridge();

  const [options, setOptions] = useState(
    group.options,
  );

  const [draggedOptionId, setDraggedOptionId] =
    useState(null);

  const [dragOverOptionId, setDragOverOptionId] =
    useState(null);

  useEffect(() => {
    setOptions(group.options);
  }, [group.options]);

  const isSaving =
    navigation.state === "submitting";

  const isOptionActionRunning =
    fetcher.state !== "idle";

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