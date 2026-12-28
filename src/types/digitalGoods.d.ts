export {};

declare global {
  interface Window {
    getDigitalGoodsService?: (
      paymentMethod: string,
    ) => Promise<DigitalGoodsService>;
  }

  interface DigitalGoodsService {
    getDetails: (itemIds: string[]) => Promise<Array<{ itemId: string }>>;
    listPurchases: () => Promise<Array<{ itemId: string; purchaseToken: string }>>;
  }
}
