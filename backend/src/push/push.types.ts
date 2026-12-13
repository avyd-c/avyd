/** Subscription as returned to the frontend after upsert. */
export interface PushSubscriptionResponse {
  id: string;
  endpoint: string;
  createdAt: string;
}

/** The subscription keys one send needs; never logged. */
export interface PushSubscriptionKeys {
  endpoint: string;
  p256dh: string;
  auth: string;
}

/** Payload sent via messaging for an order-created push. */
export interface OrderCreatedPushPayload {
  orderNumber: string;
  customerName: string;
  total: number;
  orderType: string;
  table: string;
  subscription: PushSubscriptionKeys;
}

/** One batch of stock that is expired or expires inside the alert window. */
export interface ExpiringBatch {
  itemId: string;
  itemName: string;
  expiryDate: Date;
  remainingQty: number;
  baseUnit: string;
}
