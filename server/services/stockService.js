import Product from '../models/Product.js';
import InventoryLog from '../models/InventoryLog.js';

/**
 * Changes stock atomically and writes the movement to the inventory log.
 * Returns null when there is not enough stock, otherwise { product, stockAfter, becameLow }.
 */
export async function changeStock({ productId, variantId = null, delta, reason, order, by, note, session }) {
  const need = delta < 0 ? -delta : 0;
  const filter = { _id: productId, stock: { $gte: need } };
  const inc = { stock: delta };
  if (variantId) {
    filter.variants = { $elemMatch: { _id: variantId, stock: { $gte: need } } };
    inc['variants.$.stock'] = delta;
  } else {
    filter['variants.0'] = { $exists: false };
  }
  const product = await Product.findOneAndUpdate(filter, { $inc: inc }, { returnDocument: 'after', session });
  if (!product) return null;
  const v = variantId && product.variants.id(variantId);
  const stockAfter = v ? v.stock : product.stock;
  const sku = v ? v.sku : product.sku;
  await InventoryLog.create([{ product: productId, variantId, sku, change: delta, stockAfter, reason, order, by, note }], { session });
  const limit = product.lowStockThreshold;
  return {
    product, stockAfter,
    low: stockAfter <= limit && stockAfter - delta > limit ? { name: product.name, sku, stock: stockAfter } : null,
  };
}
