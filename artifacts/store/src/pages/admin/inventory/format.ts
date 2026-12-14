/** "1234.5" → "1234.50 AZN" — the same text the inventory screen has always shown. */
export const formatMoney = (value: number) => `${value.toFixed(2)} AZN`;
