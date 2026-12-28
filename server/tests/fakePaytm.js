// A stand-in for Paytm used only by tests. It checks and produces real Paytm checksums.
import http from 'node:http';
import PaytmChecksum from 'paytmchecksum';

export function fakePaytm({ mid, key, port = 5999 }) {
  const txns = new Map(); // gatewayOrderId -> { amount, state, txnId }
  const refunds = new Map();
  const state = { txns, refunds, refundResult: 'TXN_SUCCESS', down: false, calls: [] };
  const read = (req) => new Promise((done) => { let s = ''; req.on('data', (d) => { s += d; }).on('end', () => done(s)); });
  const info = (resultStatus, resultMsg = resultStatus, resultCode = '01') => ({ resultStatus, resultMsg, resultCode });

  const server = http.createServer(async (req, res) => {
    const raw = await read(req);
    const send = (body) => { res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify({ head: {}, body })); };
    if (state.down) { res.statusCode = 503; return res.end(); }
    const path = req.url.split('?')[0];
    state.calls.push(path);

    if (path === '/theia/api/v1/showPaymentPage') {
      const f = Object.fromEntries(new URLSearchParams(raw));
      const t = txns.get(f.orderId);
      res.setHeader('Content-Type', 'text/html');
      if (!t || t.token !== f.txnToken) return res.end('Bad token');
      const button = (s) => `<form method="post" action="/simulate"><input type="hidden" name="orderId" value="${f.orderId}"><button name="state" value="${s}">${s}</button></form>`;
      return res.end(`<h1>Test gateway</h1><p>Amount ${t.amount}</p>${['TXN_SUCCESS', 'TXN_FAILURE', 'PENDING'].map(button).join('')}`);
    }
    if (path === '/simulate') {
      const f = Object.fromEntries(new URLSearchParams(raw));
      state.pay(f.orderId, f.state);
      const params = await state.message(f.orderId);
      res.setHeader('Content-Type', 'text/html');
      return res.end(`<form id="f" method="post" action="${txns.get(f.orderId).callbackUrl}">${Object.entries(params).map(([k, v]) => `<input type="hidden" name="${k}" value="${v}">`).join('')}</form><script>f.submit()</script>`);
    }

    if (!raw) { res.statusCode = 404; return res.end(); }
    const { head, body } = JSON.parse(raw);
    if (body.mid !== mid || !PaytmChecksum.verifySignature(JSON.stringify(body), key, head.signature)) return send({ resultInfo: info('F', 'Checksum mismatch', '330') });
    if (path === '/theia/api/v1/initiateTransaction') {
      if (txns.has(body.orderId)) return send({ resultInfo: info('F', 'Duplicate order id') });
      const token = `token-${body.orderId}`;
      txns.set(body.orderId, { amount: body.txnAmount.value, state: 'NO_RECORD_FOUND', token, callbackUrl: body.callbackUrl });
      return send({ resultInfo: info('S', 'Success', '0000'), txnToken: token });
    }
    if (path === '/v3/order/status') {
      const t = txns.get(body.orderId);
      if (!t || t.state === 'NO_RECORD_FOUND') return send({ resultInfo: info('NO_RECORD_FOUND', 'No record', '334') });
      return send({ resultInfo: info(t.state, t.message, t.code), mid, orderId: body.orderId, txnAmount: t.amount, txnId: t.txnId, bankTxnId: 'B1', paymentMode: 'UPI' });
    }
    if (path === '/refund/apply') {
      if (refunds.has(body.refId)) return send({ resultInfo: info('TXN_FAILURE', 'Duplicate refId') });
      refunds.set(body.refId, { amount: body.refundAmount, state: state.refundResult });
      return send({ resultInfo: info(state.refundResult) });
    }
    if (path === '/v2/refund/status') return send({ resultInfo: info(refunds.get(body.refId)?.state || 'TXN_FAILURE') });
    res.statusCode = 404;
    return res.end();
  });

  let n = 0;
  state.pay = (orderId, result = 'TXN_SUCCESS', extra = {}) => { n += 1; Object.assign(txns.get(orderId), { state: result, txnId: `TXN${Date.now()}${n}`, ...extra }); };
  state.message = async (orderId, override = {}) => {
    const t = txns.get(orderId);
    const p = { MID: mid, ORDERID: orderId, TXNAMOUNT: t.amount, STATUS: t.state, TXNID: t.txnId || '', RESPCODE: '01', RESPMSG: 'ok', ...override };
    return { ...p, CHECKSUMHASH: await PaytmChecksum.generateSignature({ ...p }, key) };
  };
  state.start = () => new Promise((done) => { server.listen(port, '127.0.0.1', done); });
  state.stop = () => new Promise((done) => { server.closeAllConnections(); server.close(done); });
  return state;
}
