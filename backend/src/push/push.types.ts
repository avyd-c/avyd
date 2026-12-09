/** Subscription as returned to the frontend after upsert. */
export interface PushSubscriptionResponse {
  id: string;
  endpoint: string;
  createdAt: string;
}

/** Payload sent via messaging for an order-created push. */
export interface OrderCreatedPushPayload {
  orderNumber: string;
  customerName: string;
  total: number;
  orderType: string;
  table: string;
  subscription: {
    endpoint: string;
    p256dh: string;
    auth: string;
  };
}
