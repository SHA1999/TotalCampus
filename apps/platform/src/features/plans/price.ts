// The same sum as monthlyPrice in packages/domain, for a preview. The server works out every invoice.
export const priceOf = (
  plan: { base: number; perStudent: number },
  students: number,
  discount = 0,
) => Math.round(((plan.base + plan.perStudent * students) * (100 - discount)) / 100)
