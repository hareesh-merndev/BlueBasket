import mongoose from 'mongoose';

const link = { _id: false, label: String, url: String };
const str = (d = '') => ({ type: String, default: d });
const bool = (d) => ({ type: Boolean, default: d });
const num = (d) => ({ type: Number, default: d, min: 0 });

const RETURN_POLICY = `You can request a return or a replacement within the return window shown on your order, counted from the day of delivery.

Items must be unused, with their original tags and packaging. Once we receive and check the item, we refund it to your original payment method. For Cash on Delivery orders, our support team contacts you to arrange the refund.

Orders that have not been packed yet can be cancelled from your orders page.`;

const schema = new mongoose.Schema(
  {
    key: { type: String, default: 'store', unique: true },
    general: {
      name: str('BlueBasket'),
      logo: { url: String, publicId: String },
      favicon: { url: String, publicId: String },
      email: str('support@example.com'),
      phone: str(),
      address: str(),
      state: str('Maharashtra'),
      currency: str('INR'),
      timezone: str('Asia/Kolkata'),
      description: str('Everyday shopping, delivered to your door.'),
    },
    payment: {
      paytmEnabled: bool(false),
      codEnabled: bool(true),
      environment: { type: String, enum: ['staging', 'production'], default: 'staging' },
      payWindowMinutes: num(30),
      codMaxAmount: num(50000),
      codFee: num(0),
      autoRefund: bool(true),
    },
    shipping: {
      charge: num(49),
      freeAbove: num(499),
      estimateMinDays: num(3),
      estimateMaxDays: num(6),
      serviceMode: { type: String, enum: ['all', 'list'], default: 'all' },
      pincodes: [String], // full PINs, or prefixes such as 400
      providerName: str('Standard Courier'),
      trackingUrlTemplate: str(), // e.g. https://courier.example/track/{tracking}
      returnWindowDays: num(7),
    },
    tax: {
      enabled: bool(true),
      gstin: str(),
      legalName: str(),
      defaultRate: num(18),
      pricesIncludeTax: bool(true),
      classes: [{ _id: false, name: String, rate: Number }],
      invoicePrefix: str('INV'),
      invoiceNote: str('Thank you for shopping with us.'),
    },
    email: {
      host: str(),
      port: num(587),
      user: str(),
      passEncrypted: { type: String, select: false },
      from: str(),
      templates: {
        orderConfirmation: bool(true),
        paymentConfirmation: bool(true),
        shipping: bool(true),
        orderNote: str(),
      },
    },
    security: { adminIpAllowlist: [String], requireAdmin2fa: bool(false) },
    website: {
      announcement: str(),
      banners: [
        { image: { url: String, publicId: String }, title: String, subtitle: String, cta: String, url: String, theme: { type: String, default: 'blue' }, active: { type: Boolean, default: true } },
      ],
      promos: [{ _id: false, title: String, text: String, url: String }],
      navLinks: [link],
      footerLinks: [link],
      footerText: str(),
      social: { facebook: str(), instagram: str(), x: str(), youtube: str() },
      seo: { title: str(), description: str(), image: str() },
      maintenance: { enabled: bool(false), message: str('We are making some improvements and will be back shortly.') },
      faqs: [{ _id: false, question: String, answer: String }],
      policies: { returns: str(RETURN_POLICY), shipping: str(), privacy: str(), terms: str() },
    },
  },
  { timestamps: true, minimize: false },
);

export default mongoose.model('StoreSettings', schema);
