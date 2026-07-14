(() => {
  const SELECTORS = {
    root: "[data-addmate-root]",
    settings: "[data-addmate-settings]",
  };

  function escapeHtml(value = "") {
    return String(value)
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;")
      .replaceAll('"', "&quot;")
      .replaceAll("'", "&#039;");
  }

  function getNumericId(gid = "") {
    return String(gid).split("/").pop() || "";
  }

  function formatMoney(value) {
    const amount = Number(value);

    if (!Number.isFinite(amount)) {
      return "";
    }

    return new Intl.NumberFormat("en-US", {
      style: "currency",
      currency: "USD",
    }).format(amount);
  }

  function getSettings(root) {
    const settingsElement = root.nextElementSibling;

    if (
      !settingsElement ||
      !settingsElement.matches(SELECTORS.settings)
    ) {
      return {
        heading: "Frequently bought together",
        showImages: true,
        showPrices: true,
      };
    }

    try {
      return JSON.parse(settingsElement.textContent);
    } catch (error) {
      console.error("AddMate settings error:", error);

      return {
        heading: "Frequently bought together",
        showImages: true,
        showPrices: true,
      };
    }
  }

  function renderImage(option, settings) {
    if (!settings.showImages) {
      return "";
    }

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
    if (!settings.showPrices || !option.price) {
      return "";
    }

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
    const options = group.options
      .map(
        (option) => `
          <label class="addmate-option">
            <input
              class="addmate-option__input"
              type="checkbox"
              name="addmate-group-${groupIndex}"
              value="${escapeHtml(option.variantId)}"
              data-addmate-option
              data-product-id="${escapeHtml(option.productId)}"
              data-variant-id="${escapeHtml(
                getNumericId(option.variantId),
              )}"
              data-price="${escapeHtml(option.price || "0")}"
              data-title="${escapeHtml(option.productTitle)}"
              ${option.defaultSelected ? "checked" : ""}
            >

            <span class="addmate-option__control"></span>

            ${renderOptionContent(option, settings)}
          </label>
        `,
      )
      .join("");

    return options;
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
              data-product-id="${escapeHtml(option.productId)}"
              data-variant-id="${escapeHtml(
                getNumericId(option.variantId),
              )}"
              data-price="${escapeHtml(option.price || "0")}"
              data-title="${escapeHtml(option.productTitle)}"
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
            data-product-id="${escapeHtml(option.productId)}"
            data-variant-id="${escapeHtml(
              getNumericId(option.variantId),
            )}"
            data-price="${escapeHtml(option.price || "0")}"
            data-title="${escapeHtml(option.productTitle)}"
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
              <option value="" disabled ${
                group.options.some(
                  (option) => option.defaultSelected,
                )
                  ? ""
                  : "selected"
              }>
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
    let optionsMarkup = "";

    if (group.displayType === "RADIO") {
      optionsMarkup = renderRadioGroup(
        group,
        groupIndex,
        settings,
      );
    } else if (group.displayType === "DROPDOWN") {
      optionsMarkup = renderDropdownGroup(
        group,
        groupIndex,
        settings,
      );
    } else {
      optionsMarkup = renderCheckboxGroup(
        group,
        groupIndex,
        settings,
      );
    }

    return `
      <fieldset
        class="addmate-group"
        data-addmate-group
        data-display-type="${escapeHtml(group.displayType)}"
        data-required="${group.required ? "true" : "false"}"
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
        >
          Please select an option.
        </p>
      </fieldset>
    `;
  }

  function updateSelectedTotal(root) {
    let selectedTotal = 0;

    root
      .querySelectorAll(
        '[data-addmate-option]:checked',
      )
      .forEach((input) => {
        selectedTotal += Number(input.dataset.price || 0);
      });

    root
      .querySelectorAll("[data-addmate-select]")
      .forEach((select) => {
        const selectedOption =
          select.options[select.selectedIndex];

        if (selectedOption?.value) {
          selectedTotal += Number(
            selectedOption.dataset.price || 0,
          );
        }
      });

    const totalElement = root.querySelector(
      "[data-addmate-selected-total]",
    );

    if (totalElement) {
      totalElement.textContent =
        selectedTotal > 0
          ? `+${formatMoney(selectedTotal)}`
          : formatMoney(0);
    }
  }

  function bindEvents(root) {
    root.addEventListener("change", () => {
      updateSelectedTotal(root);
    });

    updateSelectedTotal(root);
  }

  async function initialiseBlock(root) {
    if (root.dataset.addmateInitialised === "true") {
      return;
    }

    root.dataset.addmateInitialised = "true";

    const productHandle =
      root.dataset.productHandle?.trim();

    const settings = getSettings(root);

    if (!productHandle) {
      root.hidden = true;
      return;
    }

    try {
      const response = await fetch(
        `/apps/addmate?handle=${encodeURIComponent(
          productHandle,
        )}`,
        {
          headers: {
            Accept: "application/json",
          },
        },
      );

      if (!response.ok) {
        throw new Error(
          `Request failed with status ${response.status}`,
        );
      }

      const result = await response.json();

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
        .map((group, index) =>
          renderGroup(group, index, settings),
        )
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

        <div class="addmate__summary">
          <span>Selected add-ons</span>

          <strong data-addmate-selected-total>
            ${formatMoney(0)}
          </strong>
        </div>
      `;

      bindEvents(root);
    } catch (error) {
      console.error("AddMate storefront error:", error);

      root.innerHTML = `
        <p class="addmate__error">
          Unable to load product add-ons.
        </p>
      `;
    }
  }

  function initialiseAll() {
    document
      .querySelectorAll(SELECTORS.root)
      .forEach(initialiseBlock);
  }

  if (document.readyState === "loading") {
    document.addEventListener(
      "DOMContentLoaded",
      initialiseAll,
      { once: true },
    );
  } else {
    initialiseAll();
  }

  document.addEventListener(
    "shopify:section:load",
    initialiseAll,
  );
})();