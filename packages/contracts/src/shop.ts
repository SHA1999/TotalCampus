import { z } from 'zod'
import { gstRate, paymentMethods, type FeeBill } from './finance'

export const productKinds = ['Uniform', 'Book', 'Other'] as const
export type ProductKind = (typeof productKinds)[number]
export const productKindLabels: Record<ProductKind, string> = {
  Uniform: 'Uniforms',
  Book: 'Books',
  Other: 'Other',
}
// The income account that sales post to.
export const shopSales = '4060'

const id = z.uuid().toLowerCase()
const quantity = z.number().int().min(1).max(100)
const date = z.iso.date()

// Version 0 creates the product. Sizes left out of the list are not changed.
export const productCommand = z.strictObject({
  id,
  name: z.string().trim().min(2).max(60),
  kind: z.enum(productKinds),
  active: z.boolean(),
  gst: gstRate,
  version: z.number().int().nonnegative(),
  sizes: z
    .array(
      z.strictObject({
        id,
        size: z.string().trim().max(16),
        code: z
          .string()
          .trim()
          .toUpperCase()
          .regex(/^[A-Z0-9][A-Z0-9/-]{0,19}$/),
        price: z.number().int().min(1).max(100_000_000),
        reorderAt: z.number().int().min(0).max(1_000_000),
        active: z.boolean(),
      }),
    )
    .min(1)
    .max(40),
})
export const saleCommand = z.strictObject({
  requestId: id,
  studentId: id,
  posted: date,
  due: date,
  lines: z
    .array(
      z.strictObject({
        itemId: id,
        quantity,
        // The price on screen, so a change since then is not charged unseen.
        price: z.number().int().min(1),
      }),
    )
    .min(1)
    .max(20),
  handOver: z.boolean(),
  // Paid in full now, or left on the student's fees.
  payment: z
    .strictObject({ method: z.enum(paymentMethods), reference: z.string().trim().max(80) })
    .nullable(),
})
export const handOverCommand = z.strictObject({
  requestId: id,
  posted: date,
  lines: z
    .array(z.strictObject({ goodsId: id, itemId: id, quantity: z.number().int().min(1).max(2000) }))
    .min(1)
    .max(40),
})
export const takeBackCommand = z.strictObject({
  requestId: id,
  goodsId: id,
  itemId: id,
  quantity: z.number().int().min(1).max(2000),
  reason: z.string().trim().min(3).max(200),
})
export const goodsBillQuery = z.strictObject({
  q: z.string().trim().max(80).default(''),
  view: z.enum(['Waiting', 'All']).default('All'),
  page: z.coerce.number().int().min(0).max(100_000).default(0),
})

export type ProductCommand = z.input<typeof productCommand>
export type SaleCommand = z.input<typeof saleCommand>
export type HandOverCommand = z.input<typeof handOverCommand>
export type TakeBackCommand = z.input<typeof takeBackCommand>

export type ProductSize = {
  id: string
  size: string
  code: string
  price: number
  reorderAt: number
  active: boolean
  quantity: number
  low: boolean
}
export type Product = {
  id: string
  name: string
  kind: ProductKind
  active: boolean
  gst: number
  version: number
  sizes: ProductSize[]
}
export type Shop = { today: string; products: Product[]; waiting: number }
export type GoodsBill = FeeBill & {
  goods: { name: string; size: string; quantity: number; handed: number }[]
}
export type GoodsBills = { bills: GoodsBill[]; total: number; pageSize: number }
export const sizedName = (name: string, size: string) => (size ? `${name} · ${size}` : name)
