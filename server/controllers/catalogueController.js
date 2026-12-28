import Product from '../models/Product.js';
import Category from '../models/Category.js';
import { env } from '../config/env.js';
import { escapeRegex, found, ok } from '../utils/http.js';
import { cached } from '../utils/cache.js';
import { escapeHtml, sameId } from '../utils/helpers.js';
import { getSettings, publicSettings } from '../services/settingsService.js';
import { deliveryFor, flashActive, priceOf } from '../services/pricingService.js';

const CARD = 'name slug brand images mrp price discountPercent stock ratingAverage ratingCount flashDeal variants featured createdAt';
export function card(p) {
  const { price, mrp } = priceOf(p);
  const { variants, images, flashDeal, ...rest } = p;
  return {
    ...rest, price, mrp, image: images?.[0]?.url, hasVariants: variants?.length > 0, discountPercent: mrp ? Math.round(((mrp - price) / mrp) * 100) : 0,
    flashEndsAt: flashActive(p) ? flashDeal.endsAt : null,
  };
}
const flashFilter = () => ({ 'flashDeal.startsAt': { $lte: new Date() }, 'flashDeal.endsAt': { $gt: new Date() }, 'flashDeal.price': { $gt: 0 } });
const COLLECTIONS = {
  featured: () => [{ featured: true }, { updatedAt: -1 }],
  offers: () => [{ specialOffer: true }, { discountPercent: -1 }],
  flash: () => [flashFilter(), { 'flashDeal.endsAt': 1 }],
  new: () => [{}, { createdAt: -1 }],
  bestselling: () => [{ soldCount: { $gt: 0 } }, { soldCount: -1 }],
  trending: () => [{}, { viewCount: -1 }],
};
const SORTS = {
  relevance: { soldCount: -1, ratingAverage: -1 }, 'price-asc': { price: 1 }, 'price-desc': { price: -1 }, popularity: { soldCount: -1, viewCount: -1 },
  newest: { createdAt: -1 }, rating: { ratingAverage: -1, ratingCount: -1 }, discount: { discountPercent: -1 },
};

/** Categories the public may see: visible, with every parent visible too. */
export const visibleCategories = () => cached('categories', 60, async () => {
  const all = await Category.find().sort({ sortOrder: 1, name: 1 }).lean();
  const hidden = new Set(all.filter((c) => !c.visible).map((c) => String(c._id)));
  return all.filter((c) => c.visible && !c.ancestors.some((a) => hidden.has(String(a))));
});
const buildTree = (list, parent = null) =>
  list.filter((c) => sameId(c.parent, parent)).map((c) => ({ _id: c._id, name: c.name, slug: c.slug, image: c.image?.url, children: buildTree(list, c._id) }));
export const categoryTree = async (req, res) => ok(res, buildTree(await visibleCategories()));

async function searchFilter(q) {
  const words = q.split(/\s+/).filter(Boolean).slice(0, 8);
  const categories = await visibleCategories();
  return words.map((w) => {
    const rx = new RegExp(escapeRegex(w), 'i');
    return { $or: [{ name: rx }, { brand: rx }, { sku: rx }, { 'variants.sku': rx }, { categoryPath: { $in: categories.filter((c) => rx.test(c.name)).map((c) => c._id) } }] };
  });
}

export async function listProducts(req, res) {
  const f = req.valid.query;
  const base = { active: true };
  const and = [];
  const categories = await visibleCategories();
  let category = null;
  if (f.category) {
    category = found(categories.find((c) => c.slug === f.category), 'Category');
    base.categoryPath = category._id;
  }
  if (f.q) and.push(...(await searchFilter(f.q)));
  let order = SORTS[f.sort];
  if (f.collection) {
    const [filter, sort] = COLLECTIONS[f.collection]();
    and.push(filter);
    if (f.sort === 'relevance') order = sort;
  }
  if (f.ids) base._id = { $in: f.ids.split(',').filter((x) => /^[0-9a-f]{24}$/.test(x)).slice(0, 50) };
  if (and.length) base.$and = and;

  const filter = { ...base };
  if (f.brand) filter.brand = { $in: f.brand.split(',') };
  if (f.minPrice !== undefined || f.maxPrice !== undefined) filter.price = { ...(f.minPrice !== undefined && { $gte: f.minPrice }), ...(f.maxPrice !== undefined && { $lte: f.maxPrice }) };
  if (f.rating) filter.ratingAverage = { $gte: f.rating };
  if (f.discount) filter.discountPercent = { $gte: f.discount };
  if (f.inStock === 'true') filter.stock = { $gt: 0 };

  const [items, total, facets] = await Promise.all([
    Product.find(filter).select(CARD).sort({ ...order, _id: 1 }).skip((f.page - 1) * f.limit).limit(f.limit).lean(),
    Product.countDocuments(filter),
    f.ids ? null : Product.aggregate([{ $match: base }, { $facet: {
      brands: [{ $match: { brand: { $ne: '' } } }, { $group: { _id: '$brand', count: { $sum: 1 } } }, { $sort: { count: -1, _id: 1 } }, { $limit: 40 }],
      price: [{ $group: { _id: null, min: { $min: '$price' }, max: { $max: '$price' } } }],
    } }]),
  ]);
  const crumb = (c) => ({ name: c.name, slug: c.slug });
  ok(res, items.map(card), 'OK', {
    page: f.page, limit: f.limit, total, pages: Math.max(1, Math.ceil(total / f.limit)),
    ...(facets && { facets: { brands: facets[0].brands.map((b) => ({ name: b._id, count: b.count })), price: facets[0].price[0] || { min: 0, max: 0 } } }),
    ...(category && { category: {
      ...crumb(category), description: category.description, path: category.ancestors.map((a) => crumb(categories.find((c) => sameId(c._id, a)))),
      children: categories.filter((c) => sameId(c.parent, category._id)).map(crumb),
    } }),
  });
}

export async function suggestProducts(req, res) {
  const { q } = req.valid.query;
  const [products, categories] = await Promise.all([
    Product.find({ active: true, $and: await searchFilter(q) }).select('name slug images brand price flashDeal mrp').sort({ soldCount: -1 }).limit(6).lean(), visibleCategories(),
  ]);
  const rx = new RegExp(escapeRegex(q), 'i');
  ok(res, {
    products: products.map((p) => ({ name: p.name, slug: p.slug, brand: p.brand, image: p.images[0]?.url, price: priceOf(p).price })),
    categories: categories.filter((c) => rx.test(c.name)).slice(0, 4).map((c) => ({ name: c.name, slug: c.slug })),
  });
}

export const home = async (req, res) => ok(res, await cached('home', 60, async () => {
  const section = async (name) => {
    const [filter, sort] = COLLECTIONS[name]();
    return (await Product.find({ active: true, ...filter }).select(CARD).sort(sort).limit(12).lean()).map(card);
  };
  const names = Object.keys(COLLECTIONS);
  const lists = await Promise.all(names.map(section));
  return Object.fromEntries(names.map((n, i) => [n, lists[i]]));
}));

export async function getProduct(req, res) {
  const p = found(await Product.findOneAndUpdate({ slug: req.valid.params.slug, active: true }, { $inc: { viewCount: 1 } }, { returnDocument: 'after', timestamps: false }).lean(), 'Product');
  const categories = await visibleCategories();
  const base = priceOf(p);
  const off = (x) => (x.mrp ? Math.round(((x.mrp - x.price) / x.mrp) * 100) : 0);
  const { viewCount, soldCount, lowStockThreshold, categoryPath, flashDeal, __v, ...rest } = p;
  ok(res, {
    ...rest, ...base, discountPercent: off(base), flashEndsAt: flashActive(p) ? flashDeal.endsAt : null,
    variants: p.variants.map((v) => { const x = priceOf(p, v); return { ...v, ...x, discountPercent: off(x) }; }),
    breadcrumbs: categoryPath.map((c) => categories.find((x) => sameId(x._id, c))).filter(Boolean).map((c) => ({ name: c.name, slug: c.slug })),
  });
}
export async function relatedProducts(req, res) {
  const p = found(await Product.findOne({ slug: req.valid.params.slug }).lean(), 'Product');
  const near = (filter, limit) => Product.find({ _id: { $ne: p._id }, active: true, ...filter }).select(CARD).sort({ soldCount: -1 }).limit(limit).lean();
  const list = await near({ category: p.category }, 12);
  if (list.length < 6) list.push(...(await near({ categoryPath: p.categoryPath[0], _id: { $nin: [p._id, ...list.map((x) => x._id)] } }, 12 - list.length)));
  ok(res, list.map(card));
}
/** Suggestions from the categories a shopper has been looking at. */
export async function recommended(req, res) {
  const ids = (req.valid.query.ids || '').split(',').filter((x) => /^[0-9a-f]{24}$/.test(x)).slice(0, 20);
  const categories = ids.length ? await Product.distinct('category', { _id: { $in: ids } }) : [];
  const list = await Product.find({ active: true, stock: { $gt: 0 }, _id: { $nin: ids }, ...(categories.length && { category: { $in: categories } }) })
    .select(CARD).sort({ ratingAverage: -1, soldCount: -1 }).limit(12).lean();
  ok(res, list.map(card));
}
export const checkDelivery = async (req, res) => ok(res, deliveryFor(await getSettings(), req.valid.query.pincode));
export const storeSettings = async (req, res) => ok(res, publicSettings(await getSettings()));

/* search engines and link previews */
export async function sitemap(req, res) {
  const [products, categories] = await Promise.all([Product.find({ active: true }).select('slug updatedAt').sort({ updatedAt: -1 }).limit(45000).lean(), visibleCategories()]);
  const url = (path, at) => `<url><loc>${escapeHtml(env.CLIENT_URL + path)}</loc>${at ? `<lastmod>${at.toISOString()}</lastmod>` : ''}</url>`;
  res.type('application/xml').set('Cache-Control', 'public, max-age=3600').send(`<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${[url('/'), ...categories.map((c) => url(`/c/${c.slug}`, c.updatedAt)), ...products.map((p) => url(`/p/${p.slug}`, p.updatedAt))].join('')}</urlset>`);
}
export const robots = (req, res) => res.type('text/plain').send(`User-agent: *\nDisallow: /admin\nDisallow: /api\nDisallow: /account\nDisallow: /cart\nDisallow: /checkout\nSitemap: ${env.CLIENT_URL}/sitemap.xml\n`);
export async function productPreview(req, res) {
  const p = found(await Product.findOne({ slug: req.valid.params.slug, active: true }).lean(), 'Product');
  const s = await getSettings();
  const img = p.images[0]?.url;
  const tags = {
    'og:type': 'product', 'og:site_name': s.general.name, 'og:title': p.seo?.title || p.name, 'og:description': p.seo?.description || p.description.slice(0, 200),
    'og:url': `${env.CLIENT_URL}/p/${p.slug}`, 'og:image': img?.startsWith('/') ? env.CLIENT_URL + img : img,
  };
  res.type('html').send(`<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${escapeHtml(tags['og:title'])}</title><link rel="canonical" href="${escapeHtml(tags['og:url'])}">
<meta name="description" content="${escapeHtml(tags['og:description'])}">${Object.entries(tags).filter(([, v]) => v).map(([k, v]) => `<meta property="${k}" content="${escapeHtml(v)}">`).join('')}</head><body><h1>${escapeHtml(p.name)}</h1><p>${escapeHtml(p.description)}</p></body></html>`);
}
