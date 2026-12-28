import StoreSettings from '../models/StoreSettings.js';
import { env } from '../config/env.js';

let cache = null;
let cachedAt = 0;
const TTL = 15_000; // short, so several server instances agree quickly after a change

export async function getSettings() {
  if (cache && Date.now() - cachedAt < TTL) return cache;
  cache = await StoreSettings.findOneAndUpdate(
    { key: 'store' },
    { $setOnInsert: { key: 'store' } },
    { upsert: true, returnDocument: 'after', setDefaultsOnInsert: true },
  ).then((d) => d.toObject());
  cachedAt = Date.now();
  return cache;
}
export const clearSettingsCache = () => { cache = null; };

export function paytmCredentials(environment) {
  const p = environment === 'production' ? 'PAYTM_PRODUCTION' : 'PAYTM_STAGING';
  return { mid: env[`${p}_MID`], key: env[`${p}_KEY`], website: env[`${p}_WEBSITE`] };
}
export const paytmReady = (s, environment = s.payment.environment) => {
  const c = paytmCredentials(environment);
  return Boolean(c.mid && c.key && s.general.currency === 'INR');
};

/** The only settings that public APIs may return. */
export function publicSettings(s) {
  const { state, ...general } = s.general;
  return {
    general,
    payment: {
      paytm: s.payment.paytmEnabled && paytmReady(s),
      cod: s.payment.codEnabled,
      codMaxAmount: s.payment.codMaxAmount,
      codFee: s.payment.codFee,
    },
    shipping: { charge: s.shipping.charge, freeAbove: s.shipping.freeAbove, returnWindowDays: s.shipping.returnWindowDays },
    tax: { enabled: s.tax.enabled, inclusive: s.tax.pricesIncludeTax, classes: s.tax.classes.map((c) => c.name) },
    website: { ...s.website, banners: s.website.banners.filter((b) => b.active) },
  };
}
