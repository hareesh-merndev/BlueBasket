import mongoose from 'mongoose';

const image = { _id: false, url: { type: String, required: true }, publicId: String, alt: String };

const variant = new mongoose.Schema({
  sku: { type: String, required: true, trim: true, uppercase: true },
  color: { type: String, trim: true, default: '' },
  size: { type: String, trim: true, default: '' },
  price: { type: Number, min: 0 },
  mrp: { type: Number, min: 0 },
  stock: { type: Number, default: 0, min: 0 },
});

const schema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 200 },
    slug: { type: String, required: true, unique: true },
    description: { type: String, default: '', maxlength: 10000 },
    brand: { type: String, trim: true, default: '', index: true },
    sku: { type: String, required: true, trim: true, uppercase: true, unique: true },
    category: { type: mongoose.Types.ObjectId, ref: 'Category', required: true },
    // The category plus its ancestors, so category pages include every nested product.
    categoryPath: [{ type: mongoose.Types.ObjectId, ref: 'Category' }],
    images: [image],
    mrp: { type: Number, required: true, min: 0 },
    price: { type: Number, required: true, min: 0 },
    discountPercent: { type: Number, default: 0 },
    taxClass: { type: String, default: '' },
    stock: { type: Number, default: 0, min: 0 }, // sum of variant stock when variants exist
    lowStockThreshold: { type: Number, default: 5, min: 0 },
    variants: [variant],
    specifications: [{ _id: false, name: String, value: String }],
    flashDeal: { price: Number, startsAt: Date, endsAt: Date },
    featured: { type: Boolean, default: false },
    specialOffer: { type: Boolean, default: false },
    active: { type: Boolean, default: true },
    ratingAverage: { type: Number, default: 0 },
    ratingCount: { type: Number, default: 0 },
    soldCount: { type: Number, default: 0 },
    viewCount: { type: Number, default: 0 },
    seo: { title: String, description: String },
  },
  { timestamps: true },
);

schema.pre('validate', function () {
  if (this.variants.length) this.stock = this.variants.reduce((n, v) => n + v.stock, 0);
  if (this.price > this.mrp) this.invalidate('price', 'Selling price cannot be more than MRP');
  this.discountPercent = this.mrp > 0 ? Math.round(((this.mrp - this.price) / this.mrp) * 100) : 0;
});

schema.index({ 'variants.sku': 1 }, { unique: true, partialFilterExpression: { 'variants.sku': { $exists: true } } });
schema.index({ active: 1, categoryPath: 1, price: 1 });
schema.index({ active: 1, soldCount: -1 });
schema.index({ active: 1, createdAt: -1 });
schema.index({ active: 1, ratingAverage: -1 });
schema.index({ 'flashDeal.endsAt': 1 });

export default mongoose.model('Product', schema);
