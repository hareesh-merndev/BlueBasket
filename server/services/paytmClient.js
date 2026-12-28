import PaytmChecksum from 'paytmchecksum';
import { env, isTest } from '../config/env.js';
import { fail } from '../utils/http.js';
import { paytmCredentials } from './settingsService.js';

/** Thin wrapper over Paytm's REST APIs. Runs on the server only; keys never leave this file. */
const HOSTS = { staging: 'https://securestage.paytmpayments.com', production: 'https://secure.paytmpayments.com' };
export const hostFor = (environment) => (isTest && env.PAYTM_TEST_HOST) || HOSTS[environment];

const creds = (environment) => {
  const c = paytmCredentials(environment);
  if (!c.mid || !c.key) fail(503, 'Online payment is not configured', 'PAYMENT_UNAVAILABLE');
  return c;
};

async function call(environment, path, body) {
  const { key } = creds(environment);
  const signature = await PaytmChecksum.generateSignature(JSON.stringify(body), key);
  const res = await fetch(hostFor(environment) + path, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ head: { signature, version: 'v1', channelId: 'WEB', requestTimestamp: String(Date.now()) }, body }),
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) throw new Error(`Paytm returned HTTP ${res.status}`);
  const json = await res.json();
  if (!json?.body) throw new Error('Paytm returned an unexpected response');
  return json.body;
}

export const checkoutUrl = (environment, gatewayOrderId) => {
  const { mid } = creds(environment);
  return `${hostFor(environment)}/theia/api/v1/showPaymentPage?mid=${encodeURIComponent(mid)}&orderId=${encodeURIComponent(gatewayOrderId)}`;
};
export const midFor = (environment) => creds(environment).mid;

export async function initiateTransaction({ environment, gatewayOrderId, amount, custId }) {
  const { mid, website } = creds(environment);
  const body = await call(environment, `/theia/api/v1/initiateTransaction?mid=${encodeURIComponent(mid)}&orderId=${encodeURIComponent(gatewayOrderId)}`, {
    requestType: 'Payment', mid, websiteName: website, orderId: gatewayOrderId,
    callbackUrl: `${env.API_PUBLIC_URL}/api/payments/paytm/callback`,
    txnAmount: { value: amount.toFixed(2), currency: 'INR' }, userInfo: { custId },
  });
  if (body.resultInfo?.resultStatus !== 'S' || !body.txnToken) {
    throw new Error(`Paytm could not start the payment: ${body.resultInfo?.resultMsg || 'unknown error'} (${body.resultInfo?.resultCode || '-'})`);
  }
  return body.txnToken;
}

export const transactionStatus = (environment, gatewayOrderId) =>
  call(environment, '/v3/order/status', { mid: creds(environment).mid, orderId: gatewayOrderId });

export const applyRefund = (environment, { gatewayOrderId, txnId, refId, amount }) =>
  call(environment, '/refund/apply', { mid: creds(environment).mid, txnType: 'REFUND', orderId: gatewayOrderId, txnId, refId, refundAmount: amount.toFixed(2) });

export const refundStatus = (environment, { gatewayOrderId, refId }) =>
  call(environment, '/v2/refund/status', { mid: creds(environment).mid, orderId: gatewayOrderId, refId });

/** Checks the CHECKSUMHASH on a callback or webhook. */
export function validChecksum(environment, params) {
  const { CHECKSUMHASH, ...rest } = params || {};
  if (typeof CHECKSUMHASH !== 'string' || !Object.values(rest).every((v) => typeof v === 'string')) return false;
  try {
    return PaytmChecksum.verifySignature(rest, creds(environment).key, CHECKSUMHASH) === true;
  } catch {
    return false;
  }
}
