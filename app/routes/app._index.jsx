import { Link, useLoaderData } from "react-router";
import { boundary } from "@shopify/shopify-app-react-router/server";
import { authenticate } from "../shopify.server";
import db from "../db.server";

export const loader = async ({ request }) => {
  const { session } = await authenticate.admin(request);
  const shop = session.shop;

  const [
    totalGroups,
    activeGroups,
    totalOptions,
    totalBundles,
    recentGroups,
  ] = await Promise.all([
    db.addonGroup.count({
      where: { shop },
    }),

    db.addonGroup.count({
      where: {
        shop,
        status: "ACTIVE",
      },
    }),

    db.addonOption.count({
      where: { shop },
    }),

    db.bundle.count({
      where: { shop },
    }),

    db.addonGroup.findMany({
      where: { shop },

      include: {
        _count: {
          select: {
            options: true,
          },
        },
      },

      orderBy: {
        createdAt: "desc",
      },

      take: 5,
    }),
  ]);

  return {
    stats: {
      totalGroups,
      activeGroups,
      totalOptions,
      totalBundles,
    },

    recentGroups,
  };
};

export default function Index() {
  const { stats, recentGroups } = useLoaderData();

  return (
    <s-page heading="AddMate Dashboard">
      <Link to="/app/groups/new" slot="primary-action">
        <s-button variant="primary">
          Create add-on group
        </s-button>
      </Link>

      <s-section>
        <s-stack direction="block" gap="base">
          <s-heading>Product Add-ons Manager</s-heading>

          <s-paragraph>
            Create product add-ons, bundles, and upsell offers for Shopify
            product pages.
          </s-paragraph>
        </s-stack>
      </s-section>

      <s-grid gridTemplateColumns="repeat(4, 1fr)" gap="base">
        <s-section>
          <s-stack direction="block" gap="small">
            <s-text>Total Groups</s-text>
            <s-heading>{stats.totalGroups}</s-heading>
          </s-stack>
        </s-section>

        <s-section>
          <s-stack direction="block" gap="small">
            <s-text>Active Groups</s-text>
            <s-heading>{stats.activeGroups}</s-heading>
          </s-stack>
        </s-section>

        <s-section>
          <s-stack direction="block" gap="small">
            <s-text>Total Add-ons</s-text>
            <s-heading>{stats.totalOptions}</s-heading>
          </s-stack>
        </s-section>

        <s-section>
          <s-stack direction="block" gap="small">
            <s-text>Bundles</s-text>
            <s-heading>{stats.totalBundles}</s-heading>
          </s-stack>
        </s-section>
      </s-grid>

      <s-section heading="Recent add-on groups">
        {recentGroups.length > 0 ? (
          <s-stack direction="block" gap="base">
            {recentGroups.map((group) => (
              <s-box
                key={group.id}
                padding="base"
                borderWidth="base"
                borderRadius="base"
              >
                <s-stack
                  direction="inline"
                  justifyContent="space-between"
                  alignItems="center"
                >
                  <s-stack direction="block" gap="small">
                    <s-heading>{group.title}</s-heading>

                    <s-text>
                      Status: {group.status} · Display: {group.displayType}
                    </s-text>

                    <s-text>
                      Target product:{" "}
                      {group.targetProductTitle || "Not selected"}
                    </s-text>

                    <s-text>
                      Add-on options: {group._count.options}
                    </s-text>
                  </s-stack>

                  <Link to={`/app/groups/${group.id}`}>
                    <s-button variant="tertiary">
                      Edit
                    </s-button>
                  </Link>
                </s-stack>
              </s-box>
            ))}
          </s-stack>
        ) : (
          <s-stack direction="block" gap="base">
            <s-paragraph>
              No add-on groups created yet. Create your first group to start
              showing add-ons on product pages.
            </s-paragraph>

            <Link to="/app/groups/new">
              <s-button variant="primary">
                Create first group
              </s-button>
            </Link>
          </s-stack>
        )}
      </s-section>

      <s-section slot="aside" heading="Next steps">
        <s-unordered-list>
          <s-list-item>Create your first add-on group</s-list-item>
          <s-list-item>Select a target Shopify product</s-list-item>
          <s-list-item>Add optional products as add-ons</s-list-item>
          <s-list-item>Enable the storefront app block</s-list-item>
        </s-unordered-list>
      </s-section>
    </s-page>
  );
}

export const headers = (headersArgs) => {
  return boundary.headers(headersArgs);
};