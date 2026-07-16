(() => {
  "use strict";

  const ADDMATE_VERSION = "0.5.0-core";

  const SELECTORS = {
    root: "[data-addmate-root]",
    settings: "[data-addmate-settings]",
    group: "[data-addmate-group]",
    groupError: "[data-addmate-group-error]",
    option: "[data-addmate-option]",
    select: "[data-addmate-select]",
    selectedTotal: "[data-addmate-selected-total]",
    mainPrice: "[data-addmate-main-price]",
    packageTotal: "[data-addmate-package-total]",
    status: "[data-addmate-status]",
    conditionalHidden: '[data-addmate-conditional-hidden="true"]',
  };

  const DEFAULT_SETTINGS = {
    heading: "Frequently bought together",
    showImages: true,
    showPrices: true,
    showSelectedTotal: true,
    showMainPrice: true,
    showPackageTotal: true,
    mainPriceLabel: "Main product",
    selectedTotalLabel: "Selected add-ons",
    packageTotalLabel: "Package total",
    cartBehavior: "cart",
    requiredMessage: "Please select an option.",
    loadingMessage: "Adding products...",
    successMessage: "Added {count} products to cart.",
    hideBuyNow: true,
  };

  const blockStates = new WeakMap();

  function escapeHtml(value = "") {
    return String(value)
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;")
      .replaceAll('"', "&quot;")
      .replaceAll("'", "&#039;");
  }

  function getNumericId(gid = "") {
    const value = String(gid).trim();
    return value ? value.split("/").pop() || "" : "";
  }

  function getCurrencyCode() {
    return (
      window.Shopify?.currency?.active ||
      document.documentElement.dataset.currency ||
      "USD"
    );
  }

  function formatMoney(value) {
    const amount = Number(value);

    if (!Number.isFinite(amount)) return "";

    try {
      return new Intl.NumberFormat(undefined, {
        style: "currency",
        currency: getCurrencyCode(),
      }).format(amount);
    } catch {
      return amount.toFixed(2);
    }
  }

  function getSettings(root) {
    const settingsElement = root.nextElementSibling;

    if (
      !settingsElement ||
      !settingsElement.matches(SELECTORS.settings)
    ) {
      return { ...DEFAULT_SETTINGS };
    }

    try {
      return {
        ...DEFAULT_SETTINGS,
        ...JSON.parse(settingsElement.textContent || "{}"),
      };
    } catch (error) {
      console.error("AddMate settings error:", error);
      return { ...DEFAULT_SETTINGS };
    }
  }

  function renderImage(option, settings) {
    if (!settings.showImages) return "";

    if (!option.imageUrl) {
      return `
        <div class="addmate-option__image addmate-option__image--empty">
          No image
        </div>
      `;
    }

    return `
      <img
        class="addmate-option__image"
        src="${escapeHtml(option.imageUrl)}"
        alt="${escapeHtml(option.productTitle)}"
        width="72"
        height="72"
        loading="lazy"
      >
    `;
  }

  function renderPrice(option, settings) {
    if (!settings.showPrices || !option.price) return "";

    return `
      <span class="addmate-option__price">
        +${escapeHtml(formatMoney(option.price))}
      </span>
    `;
  }

  function renderOptionContent(option, settings) {
    return `
      ${renderImage(option, settings)}

      <span class="addmate-option__content">
        <span class="addmate-option__title">
          ${escapeHtml(option.productTitle)}
        </span>

        ${
          option.variantTitle &&
          option.variantTitle !== "Default Title"
            ? `
              <span class="addmate-option__variant">
                ${escapeHtml(option.variantTitle)}
              </span>
            `
            : ""
        }

        ${renderPrice(option, settings)}
      </span>
    `;
  }

  function renderCheckboxGroup(group, groupIndex, settings) {
    return group.options
      .map(
        (option) => `
          <label class="addmate-option">
            <input
              class="addmate-option__input"
              type="checkbox"
              name="addmate-group-${groupIndex}"
              value="${escapeHtml(option.variantId)}"
              data-addmate-option
              data-option-id="${escapeHtml(option.id)}"
              data-option-id="${escapeHtml(option.id)}"
            data-product-id="${escapeHtml(option.productId)}"
              data-variant-id="${escapeHtml(getNumericId(option.variantId))}"
              data-price="${escapeHtml(option.price || "0")}"
              data-title="${escapeHtml(option.productTitle)}"
              data-group-title="${escapeHtml(group.title)}"
              ${option.defaultSelected ? "checked" : ""}
            >

            <span class="addmate-option__control"></span>
            ${renderOptionContent(option, settings)}
          </label>
        `,
      )
      .join("");
  }

  function renderRadioGroup(group, groupIndex, settings) {
    return group.options
      .map(
        (option) => `
          <label class="addmate-option">
            <input
              class="addmate-option__input"
              type="radio"
              name="addmate-group-${groupIndex}"
              value="${escapeHtml(option.variantId)}"
              data-addmate-option
              data-option-id="${escapeHtml(option.id)}"
              data-option-id="${escapeHtml(option.id)}"
            data-product-id="${escapeHtml(option.productId)}"
              data-variant-id="${escapeHtml(getNumericId(option.variantId))}"
              data-price="${escapeHtml(option.price || "0")}"
              data-title="${escapeHtml(option.productTitle)}"
              data-group-title="${escapeHtml(group.title)}"
              ${option.defaultSelected ? "checked" : ""}
            >

            <span class="addmate-option__control"></span>
            ${renderOptionContent(option, settings)}
          </label>
        `,
      )
      .join("");
  }

  function renderDropdownGroup(group, groupIndex, settings) {
    const options = group.options
      .map(
        (option) => `
          <option
            value="${escapeHtml(option.variantId)}"
            data-option-id="${escapeHtml(option.id)}"
            data-product-id="${escapeHtml(option.productId)}"
            data-variant-id="${escapeHtml(getNumericId(option.variantId))}"
            data-price="${escapeHtml(option.price || "0")}"
            data-title="${escapeHtml(option.productTitle)}"
            data-group-title="${escapeHtml(group.title)}"
            ${option.defaultSelected ? "selected" : ""}
          >
            ${escapeHtml(option.productTitle)}
            ${
              settings.showPrices && option.price
                ? ` — +${escapeHtml(formatMoney(option.price))}`
                : ""
            }
          </option>
        `,
      )
      .join("");

    const hasDefault = group.options.some(
      (option) => option.defaultSelected,
    );

    return `
      <select
        class="addmate-select"
        name="addmate-group-${groupIndex}"
        data-addmate-select
        ${group.required ? "required" : ""}
      >
        ${
          group.required
            ? `
              <option value="" disabled ${hasDefault ? "" : "selected"}>
                Choose an option
              </option>
            `
            : `<option value="">No add-on</option>`
        }

        ${options}
      </select>
    `;
  }

  function renderGroup(group, groupIndex, settings) {
    const displayType = String(
      group.displayType || "CHECKBOX",
    ).toUpperCase();

    let optionsMarkup = "";

    if (displayType === "RADIO") {
      optionsMarkup = renderRadioGroup(group, groupIndex, settings);
    } else if (displayType === "DROPDOWN") {
      optionsMarkup = renderDropdownGroup(group, groupIndex, settings);
    } else {
      optionsMarkup = renderCheckboxGroup(group, groupIndex, settings);
    }

    return `
      <fieldset
        class="addmate-group"
        data-addmate-group
        data-group-id="${escapeHtml(group.id)}"
        data-display-type="${escapeHtml(displayType)}"
        data-required="${group.required ? "true" : "false"}"
        data-group-title="${escapeHtml(group.title)}"
      >
        <legend class="addmate-group__heading">
          ${escapeHtml(group.title)}

          ${
            group.required
              ? `<span class="addmate-group__required">Required</span>`
              : ""
          }
        </legend>

        ${
          group.description
            ? `
              <p class="addmate-group__description">
                ${escapeHtml(group.description)}
              </p>
            `
            : ""
        }

        <div class="addmate-group__options">
          ${optionsMarkup}
        </div>

        <p
          class="addmate-group__error"
          data-addmate-group-error
          hidden
        ></p>
      </fieldset>
    `;
  }

  function getSelectedAddonItems(root) {
    const items = [];

    root
      .querySelectorAll(`${SELECTORS.option}:checked`)
      .forEach((input) => {
        const group = input.closest(SELECTORS.group);
        if (!group || group.hidden || group.dataset.addmateConditionalHidden === "true") return;

        const variantId = Number(input.dataset.variantId);

        if (!Number.isSafeInteger(variantId) || variantId <= 0) return;

        items.push({
          id: variantId,
          quantity: 1,
          title: input.dataset.title || "",
          groupTitle: input.dataset.groupTitle || "",
          price: Number(input.dataset.price || 0),
        });
      });

    root.querySelectorAll(SELECTORS.select).forEach((select) => {
      const group = select.closest(SELECTORS.group);
      if (!group || group.hidden || group.dataset.addmateConditionalHidden === "true") return;

      const selectedOption = select.options[select.selectedIndex];

      if (!selectedOption?.value) return;

      const variantId = Number(selectedOption.dataset.variantId);

      if (!Number.isSafeInteger(variantId) || variantId <= 0) return;

      items.push({
        id: variantId,
        quantity: 1,
        title: selectedOption.dataset.title || "",
        groupTitle: selectedOption.dataset.groupTitle || "",
        price: Number(selectedOption.dataset.price || 0),
      });
    });

    return items;
  }

  function getVariantsElement(root) {
    const settingsElement = root.nextElementSibling;
    const variantsElement = settingsElement?.nextElementSibling;

    return variantsElement?.matches("[data-addmate-variants]")
      ? variantsElement
      : null;
  }

  function getVariantPriceMap(root) {
    const state = blockStates.get(root);

    if (state?.variantPrices instanceof Map) {
      return state.variantPrices;
    }

    const prices = new Map();
    const variantsElement = getVariantsElement(root);

    if (variantsElement) {
      try {
        const variants = JSON.parse(
          variantsElement.textContent || "[]",
        );

        variants.forEach((variant) => {
          const id = Number(variant?.id);
          const priceCents = Number(variant?.priceCents);

          if (
            Number.isSafeInteger(id) &&
            id > 0 &&
            Number.isFinite(priceCents)
          ) {
            prices.set(id, priceCents / 100);
          }
        });
      } catch (error) {
        console.error("AddMate variant price error:", error);
      }
    }

    if (state) {
      state.variantPrices = prices;
    }

    return prices;
  }

  function getMainProductPrice(root, form) {
    const variantId = getMainVariantId(form);

    if (!variantId) return 0;

    return getVariantPriceMap(root).get(variantId) || 0;
  }

  function getSelectedAddonTotal(root) {
    return getSelectedAddonItems(root).reduce(
      (total, item) =>
        total + (Number.isFinite(item.price) ? item.price : 0),
      0,
    );
  }

  function updatePriceSummary(root, form = null) {
    const state = blockStates.get(root);
    const activeForm = form || state?.formBinding?.form || null;
    const selectedTotal = getSelectedAddonTotal(root);
    const mainUnitPrice = activeForm
      ? getMainProductPrice(root, activeForm)
      : 0;
    const mainQuantity = activeForm
      ? getMainQuantity(activeForm)
      : 1;
    const mainLinePrice = mainUnitPrice * mainQuantity;
    const packageTotal = mainLinePrice + selectedTotal;

    const selectedElement = root.querySelector(
      SELECTORS.selectedTotal,
    );
    const mainElement = root.querySelector(SELECTORS.mainPrice);
    const packageElement = root.querySelector(
      SELECTORS.packageTotal,
    );

    if (selectedElement) {
      selectedElement.textContent =
        selectedTotal > 0
          ? `+${formatMoney(selectedTotal)}`
          : formatMoney(0);
    }

    if (mainElement) {
      mainElement.textContent = formatMoney(mainLinePrice);
    }

    if (packageElement) {
      packageElement.textContent = formatMoney(packageTotal);
    }
  }

  function updateSelectedTotal(root) {
    updatePriceSummary(root);
  }

  function clearGroupError(group) {
    const errorElement = group.querySelector(SELECTORS.groupError);

    group.removeAttribute("data-invalid");

    if (errorElement) {
      errorElement.hidden = true;
      errorElement.textContent = "";
    }
  }

  function showGroupError(group, message) {
    const errorElement = group.querySelector(SELECTORS.groupError);

    group.setAttribute("data-invalid", "true");

    if (errorElement) {
      errorElement.textContent = message;
      errorElement.hidden = false;
    }
  }

  function validateRequiredGroups(root, settings) {
    let firstInvalidGroup = null;

    root.querySelectorAll(SELECTORS.group).forEach((group) => {
      clearGroupError(group);

      if (group.hidden || group.dataset.addmateConditionalHidden === "true") return;
      if (group.dataset.required !== "true") return;

      const displayType = String(
        group.dataset.displayType || "CHECKBOX",
      ).toUpperCase();

      let isValid = false;

      if (displayType === "DROPDOWN") {
        const select = group.querySelector(SELECTORS.select);
        isValid = Boolean(select?.value);
      } else {
        isValid = Boolean(
          group.querySelector(`${SELECTORS.option}:checked`),
        );
      }

      if (!isValid) {
        const groupTitle = group.dataset.groupTitle || "";
        const baseMessage =
          settings.requiredMessage ||
          DEFAULT_SETTINGS.requiredMessage;

        showGroupError(
          group,
          groupTitle
            ? `${baseMessage} (${groupTitle})`
            : baseMessage,
        );

        firstInvalidGroup ||= group;
      }
    });

    if (firstInvalidGroup) {
      firstInvalidGroup.scrollIntoView({
        behavior: "smooth",
        block: "center",
      });

      const firstControl = firstInvalidGroup.querySelector(
        `${SELECTORS.option}, ${SELECTORS.select}`,
      );

      firstControl?.focus({ preventScroll: true });
      return false;
    }

    return true;
  }


  function getConditions(root) {
    const state = blockStates.get(root);
    return Array.isArray(state?.conditions) ? state.conditions : [];
  }

  function getSelectedOptionIds(root) {
    const selected = new Set();

    root.querySelectorAll(`${SELECTORS.option}:checked`).forEach((input) => {
      const group = input.closest(SELECTORS.group);
      if (!group || group.hidden || group.dataset.addmateConditionalHidden === "true") return;

      const optionId = String(input.dataset.optionId || "").trim();
      if (optionId) selected.add(optionId);
    });

    root.querySelectorAll(SELECTORS.select).forEach((select) => {
      const group = select.closest(SELECTORS.group);
      if (!group || group.hidden || group.dataset.addmateConditionalHidden === "true") return;

      const option = select.options[select.selectedIndex];
      const optionId = String(option?.dataset?.optionId || "").trim();
      if (select.value && optionId) selected.add(optionId);
    });

    return selected;
  }

  function clearGroupSelections(group) {
    let changed = false;

    group.querySelectorAll(`${SELECTORS.option}:checked`).forEach((input) => {
      input.checked = false;
      changed = true;
    });

    group.querySelectorAll(SELECTORS.select).forEach((select) => {
      if (select.value) {
        select.value = "";
        changed = true;
      }
    });

    clearGroupError(group);
    return changed;
  }

  function setConditionalVisibility(group, visible) {
    const shouldHide = !visible;
    const wasHidden = group.dataset.addmateConditionalHidden === "true";
    let selectionChanged = false;

    group.dataset.addmateConditionalHidden = shouldHide ? "true" : "false";
    group.hidden = shouldHide;
    group.setAttribute("aria-hidden", shouldHide ? "true" : "false");

    group.querySelectorAll("input, select, button, textarea").forEach((control) => {
      if (shouldHide) {
        if (!control.hasAttribute("data-addmate-was-disabled")) {
          control.dataset.addmateWasDisabled = control.disabled ? "true" : "false";
        }
        control.disabled = true;
      } else {
        const wasDisabled = control.dataset.addmateWasDisabled === "true";
        control.disabled = wasDisabled;
        delete control.dataset.addmateWasDisabled;
      }
    });

    if (shouldHide && !wasHidden) {
      selectionChanged = clearGroupSelections(group);
    }

    return selectionChanged;
  }

  function evaluateConditions(root) {
    const conditions = getConditions(root)
      .filter((condition) => condition && condition.enabled !== false)
      .sort((a, b) => Number(a.priority || 0) - Number(b.priority || 0));

    const groups = Array.from(root.querySelectorAll(SELECTORS.group));
    const rulesByTarget = new Map();

    conditions.forEach((condition) => {
      const targetGroupId = String(condition.targetGroupId || "").trim();
      const triggerOptionId = String(condition.triggerOptionId || "").trim();
      if (!targetGroupId || !triggerOptionId) return;

      if (!rulesByTarget.has(targetGroupId)) rulesByTarget.set(targetGroupId, []);
      rulesByTarget.get(targetGroupId).push({
        ...condition,
        action: String(condition.action || "SHOW").toUpperCase() === "HIDE" ? "HIDE" : "SHOW",
        targetGroupId,
        triggerOptionId,
      });
    });

    let anySelectionChanged = false;
    const maxPasses = Math.max(groups.length + 2, 4);

    for (let pass = 0; pass < maxPasses; pass += 1) {
      const selectedOptionIds = getSelectedOptionIds(root);
      let visibilityChanged = false;

      groups.forEach((group) => {
        const groupId = String(group.dataset.groupId || "").trim();
        const rules = rulesByTarget.get(groupId) || [];
        let visible = true;

        if (rules.length > 0) {
          const showRules = rules.filter((rule) => rule.action === "SHOW");
          const hideRules = rules.filter((rule) => rule.action === "HIDE");
          const anyShowMatched = showRules.some((rule) => selectedOptionIds.has(rule.triggerOptionId));
          const anyHideMatched = hideRules.some((rule) => selectedOptionIds.has(rule.triggerOptionId));

          visible = showRules.length > 0 ? anyShowMatched : true;
          if (anyHideMatched) visible = false;
        }

        const currentlyVisible = !group.hidden && group.dataset.addmateConditionalHidden !== "true";
        if (currentlyVisible !== visible) visibilityChanged = true;
        if (setConditionalVisibility(group, visible)) anySelectionChanged = true;
      });

      if (!visibilityChanged) break;
    }

    updatePriceSummary(root);
    return anySelectionChanged;
  }

function findProductForm(root) {
  const productSection =
    root.closest('[id^="shopify-section-"]') ||
    root.closest(".shopify-section") ||
    root.closest("section") ||
    document;

  const buttonSelectors = [
    'button[name="add"]',
    '[type="submit"][name="add"]',
    'product-form button[type="submit"]',
    'button[type="submit"][data-add-to-cart]',
    '.product-form__submit',
  ];

  for (const selector of buttonSelectors) {
    const buttons = productSection.querySelectorAll(selector);

    for (const button of buttons) {
      if (button.form && button.form.querySelector('[name="id"]')) {
        return {
          form: button.form,
          submitButton: button,
        };
      }

      const parentForm = button.closest("form");

      if (parentForm?.querySelector('[name="id"]')) {
        return {
          form: parentForm,
          submitButton: button,
        };
      }
    }
  }

  const formSelectors = [
    'form[action*="/cart/add"]',
    'form[data-type="add-to-cart-form"]',
    'form[id*="product-form"]',
    "product-form form",
  ];

  for (const selector of formSelectors) {
    const forms = productSection.querySelectorAll(selector);

    for (const form of forms) {
      if (form.querySelector('[name="id"]')) {
        return {
          form,
          submitButton: form.querySelector(
            'button[name="add"], [type="submit"][name="add"], button[type="submit"]',
          ),
        };
      }
    }
  }

  return null;
}

  function getMainVariantId(form) {
    const variantInput =
      form.querySelector('[name="id"]:checked') ||
      form.querySelector('[name="id"]');

    const variantId = Number(variantInput?.value);

    return Number.isSafeInteger(variantId) && variantId > 0
      ? variantId
      : null;
  }

  function getMainQuantity(form) {
    const quantityInput =
      form.querySelector('[name="quantity"]') ||
      (form.id
        ? document.querySelector(
            `[name="quantity"][form="${CSS.escape(form.id)}"]`,
          )
        : null);

    const quantity = Number.parseInt(
      quantityInput?.value || "1",
      10,
    );

    return Number.isSafeInteger(quantity) && quantity > 0
      ? quantity
      : 1;
  }

  function mergeCartItems(items) {
    const merged = new Map();

    items.forEach((item) => {
      const id = Number(item.id);
      const quantity = Number(item.quantity || 1);

      if (
        !Number.isSafeInteger(id) ||
        id <= 0 ||
        !Number.isSafeInteger(quantity) ||
        quantity <= 0
      ) {
        return;
      }

      if (merged.has(id)) {
        merged.get(id).quantity += quantity;
      } else {
        merged.set(id, {
          id,
          quantity,
          ...(item.properties
            ? { properties: item.properties }
            : {}),
        });
      }
    });

    return Array.from(merged.values());
  }

  function buildCartItems(root, form) {
    const mainVariantId = getMainVariantId(form);

    if (!mainVariantId) {
      throw new Error(
        "Please select an available product variant.",
      );
    }

    const mainItem = {
      id: mainVariantId,
      quantity: getMainQuantity(form),
    };

    const addonItems = getSelectedAddonItems(root).map(
      (item) => ({
        id: item.id,
        quantity: item.quantity,
        properties: {
          "_AddMate add-on": item.groupTitle || "Add-on",
        },
      }),
    );

    return mergeCartItems([mainItem, ...addonItems]);
  }

  function getAjaxCartAddUrl(root) {
    const configuredUrl = String(
      root.dataset.cartAddUrl || "",
    ).trim();

    const baseUrl =
      configuredUrl ||
      `${window.Shopify?.routes?.root || "/"}cart/add`;

    if (baseUrl.endsWith(".js")) return baseUrl;

    return `${baseUrl.replace(/\/$/, "")}.js`;
  }

  function getCartUrl(root) {
    return (
      root.dataset.cartUrl ||
      `${window.Shopify?.routes?.root || "/"}cart`
    );
  }

  async function parseResponse(response) {
    const contentType =
      response.headers.get("content-type") || "";

    if (contentType.includes("application/json")) {
      return response.json();
    }

    const text = await response.text();

    try {
      return JSON.parse(text);
    } catch {
      return { description: text };
    }
  }

  async function addItemsToCart(root, items) {
    const response = await fetch(getAjaxCartAddUrl(root), {
      method: "POST",
      headers: {
        Accept: "application/json",
        "Content-Type": "application/json",
        "X-Requested-With": "XMLHttpRequest",
      },
      credentials: "same-origin",
      body: JSON.stringify({ items }),
    });

    const result = await parseResponse(response);

    if (!response.ok) {
      throw new Error(
        result?.description ||
          result?.message ||
          "Unable to add products to the cart.",
      );
    }

    return result;
  }

  function getStatusElement(root) {
    return root.querySelector(SELECTORS.status);
  }

  function setStatus(root, message, type = "info") {
    const status = getStatusElement(root);

    if (!status) return;

    status.textContent = message || "";
    status.dataset.statusType = type;
    status.hidden = !message;
  }

  function setButtonLoading(button, isLoading, settings) {
    if (!button) return;

    if (isLoading) {
      if (!button.dataset.addmateOriginalText) {
        button.dataset.addmateOriginalText =
          button.tagName === "INPUT"
            ? button.value
            : button.textContent;
      }

      button.disabled = true;
      button.setAttribute("aria-busy", "true");

      if (button.tagName === "INPUT") {
        button.value = settings.loadingMessage;
      } else {
        button.textContent = settings.loadingMessage;
      }

      return;
    }

    const originalText = button.dataset.addmateOriginalText;

    button.disabled = false;
    button.removeAttribute("aria-busy");

    if (originalText) {
      if (button.tagName === "INPUT") {
        button.value = originalText;
      } else {
        button.textContent = originalText;
      }
    }
  }

  function dispatchCartEvents(detail) {
    document.dispatchEvent(
      new CustomEvent("addmate:cart-added", {
        bubbles: true,
        detail,
      }),
    );

    document.dispatchEvent(
      new CustomEvent("cart:refresh", {
        bubbles: true,
        detail,
      }),
    );

    document.dispatchEvent(
      new CustomEvent("cart:updated", {
        bubbles: true,
        detail,
      }),
    );
  }

  async function handleProductSubmit(
    event,
    root,
    form,
    settings,
  ) {
    const state = blockStates.get(root);

    if (!state || state.isSubmitting) {
      if (state?.isSubmitting) {
        event.preventDefault();
        event.stopImmediatePropagation();
        event.stopPropagation();
      }
      return;
    }

    event.preventDefault();
    event.stopImmediatePropagation();
    event.stopPropagation();
    setStatus(root, "");

    if (!validateRequiredGroups(root, settings)) {
      setStatus(root, settings.requiredMessage, "error");
      return;
    }

    const submitButton =
      event.submitter ||
      form.querySelector(
        '[type="submit"][name="add"], button[type="submit"], input[type="submit"]',
      );

    try {
      state.isSubmitting = true;
      setButtonLoading(submitButton, true, settings);
      setStatus(root, settings.loadingMessage, "loading");

      const items = buildCartItems(root, form);
      const result = await addItemsToCart(root, items);

      const successMessage = String(
        settings.successMessage ||
          DEFAULT_SETTINGS.successMessage,
      ).replace("{count}", String(items.length));

      setStatus(root, successMessage, "success");

      dispatchCartEvents({
        source: "addmate",
        items,
        response: result,
      });

      if (settings.cartBehavior === "cart") {
        window.location.assign(getCartUrl(root));
      }
    } catch (error) {
      console.error("AddMate cart error:", error);

      setStatus(
        root,
        error?.message ||
          "Unable to add products to the cart.",
        "error",
      );
    } finally {
      state.isSubmitting = false;
      setButtonLoading(submitButton, false, settings);
    }
  }

  function bindSelectionEvents(root) {
    const changeHandler = (event) => {
      const target = event.target;

      if (
        !target.matches(SELECTORS.option) &&
        !target.matches(SELECTORS.select)
      ) {
        return;
      }

      const group = target.closest(SELECTORS.group);

      if (group) {
        clearGroupError(group);
      }

      setStatus(root, "");
      evaluateConditions(root);
      updatePriceSummary(root);
    };

    root.addEventListener("change", changeHandler);
    evaluateConditions(root);
    updatePriceSummary(root);

    return {
      cleanup() {
        root.removeEventListener("change", changeHandler);
      },
    };
  }

  function bindProductForm(root, settings) {
    const productFormData = findProductForm(root);

    if (!productFormData) {
      console.warn(
        "AddMate: Correct product form was not found. Cart Engine is disabled.",
      );

      setStatus(
        root,
        "Product form could not be found.",
        "error",
      );

      return null;
    }

    const { form, submitButton } = productFormData;
    const productSection =
      root.closest('[id^="shopify-section-"]') ||
      root.closest(".shopify-section") ||
      root.closest("section") ||
      document;

    const buyNowElements = Array.from(
      productSection.querySelectorAll(
        ".shopify-payment-button, [data-shopify='payment-button']",
      ),
    );

    if (settings.hideBuyNow) {
      buyNowElements.forEach((element) => {
        element.dataset.addmatePreviousDisplay =
          element.style.display || "";
        element.style.display = "none";
      });
    }

    const submitHandler = (event) => {
      handleProductSubmit(event, root, form, settings);
    };

    const clickHandler = (event) => {
      if (submitButton?.disabled) {
        return;
      }

      handleProductSubmit(event, root, form, settings);
    };

    let priceUpdateTimer = null;

    const schedulePriceUpdate = () => {
      window.clearTimeout(priceUpdateTimer);
      priceUpdateTimer = window.setTimeout(() => {
        updatePriceSummary(root, form);
      }, 0);
    };

    const productChangeHandler = (event) => {
      if (
        event.target instanceof Node &&
        productSection.contains(event.target)
      ) {
        schedulePriceUpdate();
      }
    };

    const variantEventHandler = () => {
      schedulePriceUpdate();
    };

    form.addEventListener("submit", submitHandler, true);

    if (submitButton) {
      submitButton.addEventListener("click", clickHandler, true);
    }

    productSection.addEventListener(
      "change",
      productChangeHandler,
      true,
    );
    productSection.addEventListener(
      "input",
      productChangeHandler,
      true,
    );

    document.addEventListener(
      "variant:change",
      variantEventHandler,
    );
    document.addEventListener(
      "product:variant-change",
      variantEventHandler,
    );

    updatePriceSummary(root, form);

    return {
      form,
      submitButton,

      cleanup() {
        window.clearTimeout(priceUpdateTimer);

        form.removeEventListener("submit", submitHandler, true);

        if (submitButton) {
          submitButton.removeEventListener(
            "click",
            clickHandler,
            true,
          );
        }

        productSection.removeEventListener(
          "change",
          productChangeHandler,
          true,
        );
        productSection.removeEventListener(
          "input",
          productChangeHandler,
          true,
        );

        document.removeEventListener(
          "variant:change",
          variantEventHandler,
        );
        document.removeEventListener(
          "product:variant-change",
          variantEventHandler,
        );

        if (settings.hideBuyNow) {
          buyNowElements.forEach((element) => {
            element.style.display =
              element.dataset.addmatePreviousDisplay || "";
            delete element.dataset.addmatePreviousDisplay;
          });
        }
      },
    };
  }

  function bindEvents(root, settings) {
    const selectionBinding = bindSelectionEvents(root);
    const formBinding = bindProductForm(root, settings);

    const state = blockStates.get(root);

    if (state) {
      state.selectionBinding = selectionBinding;
      state.formBinding = formBinding;
    }
  }

  async function fetchGroups(productHandle) {
    const response = await fetch(
      `/apps/addmate?handle=${encodeURIComponent(productHandle)}`,
      {
        method: "GET",
        headers: {
          Accept: "application/json",
        },
        credentials: "same-origin",
      },
    );

    const result = await parseResponse(response);

    if (!response.ok) {
      throw new Error(
        result?.message ||
          `Unable to load product add-ons (${response.status}).`,
      );
    }

    return result;
  }

  async function initialiseBlock(root) {
    if (root.dataset.addmateInitialised === "true") {
      return;
    }

    root.dataset.addmateInitialised = "true";

    const productHandle = root.dataset.productHandle?.trim();
    const settings = getSettings(root);

    blockStates.set(root, {
      isSubmitting: false,
      settings,
      selectionBinding: null,
      formBinding: null,
      variantPrices: null,
      groups: [],
      conditions: [],
    });

    if (!productHandle) {
      root.hidden = true;
      return;
    }

    try {
      const result = await fetchGroups(productHandle);

      const state = blockStates.get(root);
      if (state) {
        state.groups = Array.isArray(result.groups) ? result.groups : [];
        state.conditions = Array.isArray(result.conditions)
          ? result.conditions
          : state.groups.flatMap((group) => Array.isArray(group.conditions) ? group.conditions : []);
      }

      if (
        !result.success ||
        !Array.isArray(result.groups) ||
        result.groups.length === 0
      ) {
        root.hidden = true;
        root.innerHTML = "";
        return;
      }

      const groupsMarkup = result.groups
        .map((group, index) => renderGroup(group, index, settings))
        .join("");

      root.hidden = false;

      root.innerHTML = `
        <div class="addmate__header">
          <h3 class="addmate__heading">
            ${escapeHtml(settings.heading)}
          </h3>
        </div>

        <div class="addmate__groups">
          ${groupsMarkup}
        </div>

        ${
          settings.showSelectedTotal ||
          settings.showMainPrice ||
          settings.showPackageTotal
            ? `
              <div class="addmate__summary">
                ${
                  settings.showMainPrice
                    ? `
                      <div class="addmate__summary-row">
                        <span>
                          ${escapeHtml(settings.mainPriceLabel)}
                        </span>
                        <strong data-addmate-main-price>
                          ${formatMoney(0)}
                        </strong>
                      </div>
                    `
                    : ""
                }

                ${
                  settings.showSelectedTotal
                    ? `
                      <div class="addmate__summary-row">
                        <span>
                          ${escapeHtml(settings.selectedTotalLabel)}
                        </span>
                        <strong data-addmate-selected-total>
                          ${formatMoney(0)}
                        </strong>
                      </div>
                    `
                    : ""
                }

                ${
                  settings.showPackageTotal
                    ? `
                      <div class="addmate__summary-row addmate__summary-row--total">
                        <span>
                          ${escapeHtml(settings.packageTotalLabel)}
                        </span>
                        <strong data-addmate-package-total>
                          ${formatMoney(0)}
                        </strong>
                      </div>
                    `
                    : ""
                }
              </div>
            `
            : ""
        }

        <p
          class="addmate__status"
          data-addmate-status
          role="status"
          aria-live="polite"
          hidden
        ></p>
      `;

      bindEvents(root, settings);
    } catch (error) {
      console.error("AddMate storefront error:", error);

      root.hidden = false;
      root.innerHTML = `
        <p class="addmate__error" role="alert">
          ${escapeHtml(
            error?.message ||
              "Unable to load product add-ons.",
          )}
        </p>
      `;
    }
  }

  function getRoots(container = document) {
    const roots = [];

    if (
      typeof Element !== "undefined" &&
      container instanceof Element &&
      container.matches(SELECTORS.root)
    ) {
      roots.push(container);
    }

    container
      .querySelectorAll?.(SELECTORS.root)
      .forEach((root) => roots.push(root));

    return roots;
  }

  function initialiseAll(container = document) {
    getRoots(container).forEach((root) => {
      initialiseBlock(root);
    });
  }

  function destroyWithin(container) {
    getRoots(container).forEach((root) => {
      const state = blockStates.get(root);

      state?.selectionBinding?.cleanup?.();
      state?.formBinding?.cleanup?.();

      blockStates.delete(root);
      delete root.dataset.addmateInitialised;
    });
  }

  if (document.readyState === "loading") {
    document.addEventListener(
      "DOMContentLoaded",
      () => initialiseAll(),
      { once: true },
    );
  } else {
    initialiseAll();
  }

  document.addEventListener(
    "shopify:section:load",
    (event) => initialiseAll(event.target),
  );

  document.addEventListener(
    "shopify:section:unload",
    (event) => destroyWithin(event.target),
  );
})();
