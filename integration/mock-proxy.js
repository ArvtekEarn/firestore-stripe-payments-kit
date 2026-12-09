// Thin proxy in front of stripe-mock that fills two gaps in its fixtures, so the kit's code paths
// can run end to end. Real Stripe returns both fields.
//  1. POST /v1/ephemeral_keys: stripe-mock omits `secret` (the mobile flow stores it).
//  2. Expanded subscription.default_payment_method.customer is null in the fixture: set it to the
//     subscription's customer, as on a real subscription (used to copy billing details).
//  3. Expanded latest_invoice.confirmation_secret (API 2025-03-31.basil+) has an empty client_secret.
// It also records what the kit sent (method, path, Stripe-Version header, form body), readable at
// GET /__kit/requests, so tests can check the API version and params of each call.
const http = require('node:http');
const [, , listenPort, upstreamPort] = process.argv;
const seen = [];
http
  .createServer((req, res) => {
    if (req.url === '/__kit/requests') {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify(seen));
      return;
    }
    const inChunks = [];
    req.on('data', (c) => inChunks.push(c));
    req.on('end', () => {
      const reqBody = Buffer.concat(inChunks);
      seen.push({
        method: req.method,
        path: req.url,
        version: req.headers['stripe-version'] || null,
        body: decodeURIComponent(reqBody.toString().replace(/\+/g, ' ')),
      });
      if (seen.length > 500) seen.shift();
      const up = http.request(
        { host: '127.0.0.1', port: upstreamPort, path: req.url, method: req.method, headers: req.headers },
        (ur) => {
          const chunks = [];
          ur.on('data', (c) => chunks.push(c));
          ur.on('end', () => {
            let body = Buffer.concat(chunks).toString();
            try {
              const o = JSON.parse(body);
              if (o.object === 'ephemeral_key' && !o.secret) o.secret = `ek_test_${o.id}`;
              if (o.object === 'subscription' && o.default_payment_method && typeof o.default_payment_method === 'object')
                o.default_payment_method.customer ??= o.customer;
              const cs = o.object === 'subscription' && o.latest_invoice && o.latest_invoice.confirmation_secret;
              if (cs && !cs.client_secret) cs.client_secret = `pi_mock_secret_${o.id}`;
              body = JSON.stringify(o);
            } catch {}
            const h = { ...ur.headers };
            delete h['content-length'];
            res.writeHead(ur.statusCode, h);
            res.end(body);
          });
        },
      );
      up.end(reqBody);
    });
  })
  .listen(Number(listenPort), () => console.log(`stripe-mock proxy :${listenPort} -> :${upstreamPort}`));
