export type PaymentRequest = {
  orderId: string;
  customerId: string;
  amount: number;
};

export type PaymentResult = {
  eventId: string;
  eventType: "PaymentResult";
  orderId: string;
  status: "success" | "failure";
  error?: string;
};
