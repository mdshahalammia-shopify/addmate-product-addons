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

  if (!title) {
    return null;
  }

  await db.addonGroup.create({
    data: {
      shop,
      title,
      description: formData.get("description")?.toString() || "",
      displayType: formData.get("displayType")?.toString() || "CHECKBOX",
      status: formData.get("status")?.toString() || "ACTIVE",
      required: formData.get("required") === "on",
      priority: Number(formData.get("priority") || 0),
    },
  });

  return redirect("/app/groups");
};

export default function NewAddonGroupPage() {
  const navigation = useNavigation();
  const isSaving = navigation.state === "submitting";

  return (
    <s-page heading="Create Add-on Group">
      <s-section>
        <Form method="post">
          <div style={{ display: "grid", gap: "16px" }}>
            <label>
              Group title
              <input name="title" required style={{ width: "100%", padding: "10px" }} />
            </label>

            <label>
              Description
              <input name="description" style={{ width: "100%", padding: "10px" }} />
            </label>

            <label>
              Display type
              <select name="displayType" style={{ width: "100%", padding: "10px" }}>
                <option value="CHECKBOX">Checkbox</option>
                <option value="RADIO">Radio</option>
                <option value="DROPDOWN">Dropdown</option>
              </select>
            </label>

            <label>
              Status
              <select name="status" style={{ width: "100%", padding: "10px" }}>
                <option value="ACTIVE">Active</option>
                <option value="DRAFT">Draft</option>
              </select>
            </label>

            <label>
              <input type="checkbox" name="required" /> Required add-on group
            </label>

            <label>
              Priority
              <input name="priority" type="number" defaultValue="0" style={{ width: "100%", padding: "10px" }} />
            </label>

            <div style={{ display: "flex", gap: "10px" }}>
              <button type="submit">{isSaving ? "Saving..." : "Save group"}</button>
              <button type="button" onClick={() => (window.location.href = "/app/groups")}>
                Cancel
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