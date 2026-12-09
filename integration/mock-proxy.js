// Thin proxy in front of stripe-mock that fills two gaps in its fixtures, so the kit's code paths
// can run end to end. Real Stripe returns both fields.
//  1. POST /v1/ephemeral_keys: stripe-mock omits `secret` (the mobile flow stores it).
//  2. Expanded subscription.default_payment_method.customer is null in the fixture: set it to the
//     subscription's customer, as on a real subscription (used to copy billing details).
const http = require('node:http');
const [, , listenPort, upstreamPort] = process.argv;
http
  .createServer((req, res) => {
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
            body = JSON.stringify(o);
          } catch {}
          const h = { ...ur.headers };
          delete h['content-length'];
          res.writeHead(ur.statusCode, h);
          res.end(body);
        });
      },
    );
    req.pipe(up);
  })
  .listen(Number(listenPort), () => console.log(`stripe-mock proxy :${listenPort} -> :${upstreamPort}`));
