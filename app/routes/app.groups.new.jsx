import { Form, redirect, useNavigation } from "react-router";
import { boundary } from "@shopify/shopify-app-react-router/server";
import { authenticate } from "../shopify.server";
import db from "../db.server";

export const loader = async ({ request }) => {
  await authenticate.admin(request);
  return null;
};

export const action = async ({ request }) => {
  const { session } = await authenticate.admin(request);
  const shop = session.shop;

  const formData = await request.formData();

  const title = formData.get("title")?.toString().trim();
  const description = formData.get("description")?.toString().trim();
  const displayType = formData.get("displayType")?.toString() || "CHECKBOX";
  const status = formData.get("status")?.toString() || "ACTIVE";
  const required = formData.get("required") === "on";
  const priority = Number(formData.get("priority") || 0);

  if (!title) {
    return { error: "Group title is required." };
  }

  const group = await db.addonGroup.create({
    data: {
      shop,
      title,
      description,
      displayType,
      status,
      required,
      priority,
    },
  });

  return redirect("/app/groups");
};

export default function NewAddonGroupPage() {
  const navigation = useNavigation();
  const isSaving = navigation.state === "submitting";

  return (
    <s-page heading="Create Add-on Group">
      <s-link href="/app/groups" slot="breadcrumb">
        Add-on Groups
      </s-link>

      <s-section>
        <Form method="post">
          <s-stack direction="block" gap="base">
            <s-heading>Group information</s-heading>

            <s-text-field
              label="Group title"
              name="title"
              placeholder="Example: Golf enclosure add-ons"
              required
            />

            <s-text-field
              label="Description"
              name="description"
              placeholder="Optional internal note"
            />

            <s-select label="Display type" name="displayType">
              <s-option value="CHECKBOX">Checkbox</s-option>
              <s-option value="RADIO">Radio</s-option>
              <s-option value="DROPDOWN">Dropdown</s-option>
            </s-select>

            <s-select label="Status" name="status">
              <s-option value="ACTIVE">Active</s-option>
              <s-option value="DRAFT">Draft</s-option>
            </s-select>

            <s-checkbox name="required" label="Required add-on group" />

            <s-text-field
              label="Priority"
              name="priority"
              type="number"
              value="0"
              helpText="Lower priority groups show first."
            />

            <s-stack direction="inline" gap="base">
              <s-button variant="primary" type="submit">
                {isSaving ? "Saving..." : "Save group"}
              </s-button>

              <s-link href="/app/groups">
                <s-button variant="secondary">Cancel</s-button>
              </s-link>
            </s-stack>
          </s-stack>
        </Form>
      </s-section>
    </s-page>
  );
}

export const headers = (headersArgs) => {
  return boundary.headers(headersArgs);
};