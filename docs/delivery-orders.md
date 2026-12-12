# Swiggy and Zomato orders

## During service

**Manual tracking works immediately.** On Hub, open **Delivery → Add order**, select Swiggy or Zomato, and enter the reference from the partner app, items, quantities and total. Add pickup minutes, payment type, packing instructions and item changes if known. Save the ticket. Keep accepting, updating and cancelling the actual order in the partner app. Changes to manual entries stay on the Hub and paired devices.

Use **All**, **Swiggy** or **Zomato** to switch queues. Search by order number, customer or dish. The navigation badge counts new orders and cancellation requests. The queue puts cancellation requests and new orders first, then prioritizes pickup time. On Hub, use the arrow keys to move through orders. On a paired captain or admin phone, tap **Delivery** and open a ticket to review the items and update its status. Add manual tickets and configure channels on the Hub.

- **Active** shows new, preparing and ready orders. **History** shows the latest 100 picked-up, completed or cancelled tickets across both providers. Open a manual picked-up ticket in History to mark it completed.
- **Manual entry** means local tracking only. **Via UrbanPiper** means the order came through the partner connection. With write access, confirm **Accept order** or **Mark ready** to send that update. Use the partner app for rejections, cancellations and customer cancellation requests. Pickup, completion and confirmed cancellations come from the partner.
- **Check for a duplicate** means an active manual ticket and a production order have the same provider and reference. Check the items before cooking. If they match, cancel the manual ticket on Hub and follow the live order. Repeated deliveries of the same UrbanPiper order ID are handled automatically.
- Delivery tickets stay separate from tables, kitchen tickets, automatic printing, bills and sales reports. The payment label describes the order. Hub does not collect payment, settle accounts, issue refunds or synchronize menus through this feature.

## Optional automatic orders

The connector uses the [UrbanPiper POS integration](https://api-docs.urbanpiper.com/downstream/getting-started/environments). The restaurant needs partner access and its Swiggy and Zomato listings mapped to the correct outlet. Ask UrbanPiper for staging access, the numeric business ID, the outlet merchant reference and any credentials and certification steps required for this account. Personal Swiggy and Zomato logins are unnecessary.

**Confirm order-only access before arranging production setup.** UrbanPiper’s [standard POS certification](https://api-docs.urbanpiper.com/downstream/integration-certification/testing-and-validation) includes store and menu synchronization. This connector handles orders only. If UrbanPiper requires the full certification for this account, further integration work will be needed before going live.

1. Start in staging. On the Hub PC, open the existing `hub.env` configuration. Common Windows locations are `%APPDATA%\Gaurav POS Hub\hub.env` and `%PROGRAMDATA%\Gaurav POS Hub\hub.env`. A custom installation can set `HUB_CONFIG_FILE`. Use a single configuration source for these values and restart Hub after changes. See [the example](../apps/hub-electron/resources/hub.env.example).
2. Set the business ID and a unique random webhook secret. Use a password manager to generate at least 32 random URL-safe characters. Keep secrets on the Hub PC and in the provider's webhook settings. Exclude them from source control, screenshots, URLs and request logs.
3. In **Settings → Delivery channels**, choose **Configure** beside the desired platform. Enter the exact `order.store.merchant_ref_id` from the [order relay](https://api-docs.urbanpiper.com/downstream/api/endpoints/order-management/order-relay). The numeric UrbanPiper store ID and the marketplace restaurant ID are different identifiers. Select **Receive orders automatically** and save each channel separately. You can save a reference before adding credentials. The channel stays off until you explicitly enable it.
4. Have the installer configure a stable public HTTPS gateway that forwards **only** the following two POST routes to this Hub. Keep the Hub service port private. Do not publish the admin, pairing, order or settings routes. Preserve JSON bodies and the custom authentication header. Register the URLs as [UrbanPiper webhooks](https://api-docs.urbanpiper.com/downstream/api/endpoints/setting-up-webhooks) for the corresponding business. Use the custom header `X-Gaurav-Delivery-Key` with the same secret on both. Route each outlet to its own configured Hub if the business has multiple outlets.

| UrbanPiper event | Exact path |
| --- | --- |
| `order_placed` | `/integrations/urbanpiper/orders` |
| `order_status_update` | `/integrations/urbanpiper/status` |

### Hub configuration

| Key | Value |
| --- | --- |
| `HUB_URBANPIPER_ENVIRONMENT` | `staging` by default. Use `production` only after approval. |
| `HUB_URBANPIPER_BIZ_ID` | Numeric business ID for the selected environment |
| `HUB_URBANPIPER_WEBHOOK_SECRET` | Unique random secret shared with the webhook sender |
| `HUB_URBANPIPER_USERNAME` | Optional POS API username for sending status changes |
| `HUB_URBANPIPER_API_KEY` | Optional POS API key for sending status changes |
| `HUB_URBANPIPER_PRODUCTION_ORIGIN` | Required for production status changes. Use the approved HTTPS UrbanPiper origin with no API path, credentials or query string. Staging uses its built-in origin. |

Receiving orders can work without outbound API credentials. For [sending status changes](https://api-docs.urbanpiper.com/downstream/api/endpoints/order-management/order-status-update), use the [credentials issued for this environment](https://api-docs.urbanpiper.com/downstream/authentication/authentication). **Configured** reports that local settings are present. **Awaiting first order** means the connection has yet to receive an order. Check the last received time on each channel.

## Before going live

Run [UrbanPiper’s validation process](https://api-docs.urbanpiper.com/downstream/integration-certification/testing-and-validation). For each platform, send a staging order, verify the reference, modifiers, total and pickup time on Hub and phone, then verify acceptance and readiness in the partner system. Replay the order once and check that only one ticket appears. Test pickup, completion and cancellation. Verify a failed status change leaves the order actionable. Staging displays a test banner.

After approval, change the environment, business ID, webhook secret and API credentials to production values. Configure the assigned production origin, restart Hub, enable the production channels, and register the production webhooks. Check the first real order on both sides. Business and environment settings and partner orders are kept separate. Manual tickets remain visible.

If an authenticated order or status update fails to process, open **Delivery → Review issue**. Check the time and reason in **Delivery channels**. Compare orders with the partner apps, correct the mapping or relay if needed, then choose **Mark checked**. The warning shows the latest failure since Hub started. Acknowledging it clears the warning for staff. It does not replay the order. If nothing arrives, also check the gateway and UrbanPiper delivery logs. Failures before authentication cannot raise this warning.

**Keep the partner apps available during service.** If the Hub, internet connection or gateway goes down, webhook retries are limited. Hub has no automatic backfill. Compare the queue with the partner apps when service resumes and manually track any missing orders. After a timeout, check the partner's status before retrying. Before pausing a channel or changing its store reference, finish open orders or follow them in the partner app. Pausing stops incoming updates and Hub status actions for that store.
