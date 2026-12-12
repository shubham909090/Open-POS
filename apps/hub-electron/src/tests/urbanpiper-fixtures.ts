import type { DeliveryProvider } from "@gaurav-pos/shared";

// Order Relay and Order Status Update webhook shapes. All values are synthetic.
export function urbanOrder(provider: DeliveryProvider = "swiggy", remoteId = 1005226, reference = "1189391362", storeRef = "STR1") {
  return {
    customer: { name: "Mira", phone: "private", address: { line_1: "private" } },
    order: {
      details: {
        biz_id: 324255235,
        id: remoteId,
        channel: provider,
        created: 1772001000000,
        expected_pickup_time: 1772002200000,
        delivery_datetime: 1772003700000,
        instructions: "Pack chutney separately",
        order_type: "delivery",
        order_total: 329.75,
        order_state: "Placed",
        ext_platforms: [{ kind: "food_aggregator", name: provider, id: reference, delivery_type: "partner" }]
      },
      store: { id: 9876, merchant_ref_id: storeRef, name: "Main branch" },
      items: [{
        title: "Paneer roll", quantity: 2, price: 149.5, total: 319, instructions: "Less spicy",
        options_to_add: [{ title: "Cheese", quantity: 2, price: 10 }],
        options_to_remove: [{ title: "Onion", quantity: null }]
      }],
      payment: [{ amount: 329.75, option: "prepaid" }]
    }
  };
}

export function urbanStatus(newState: string, provider: DeliveryProvider = "swiggy", remoteId = 1005226, reference = "1189391362", storeRef = "STR1") {
  const request = newState === "customer_cancelled";
  return {
    order_id: remoteId,
    store_id: storeRef,
    store_upipr_id: 9876,
    timestamp_unix: 1772001090000,
    new_state: newState,
    ...(request ? { reference_id: "pos-ref" } : { biz_id: 324255235, from_aggregator: true }),
    additional_info: {
      external_channel: { name: provider === "swiggy" ? "Swiggy" : "Zomato", order_id: reference },
      ...(request ? { customer_cancellation: true, timeout_secs: 180 } : {})
    }
  };
}
