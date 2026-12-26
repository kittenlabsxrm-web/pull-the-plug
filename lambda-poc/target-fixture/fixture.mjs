import http from "node:http";

function listenLocal(server) {
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const addr = server.address();
      resolve(`http://127.0.0.1:${addr.port}`);
    });
  });
}

function closeServer(server) {
  return new Promise((resolve) => server.close(() => resolve()));
}

const HERO_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="360" viewBox="0 0 640 360">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#1e293b"/>
      <stop offset="100%" stop-color="#7c2d12"/>
    </linearGradient>
  </defs>
  <rect width="640" height="360" rx="18" fill="url(#bg)"/>
  <circle cx="480" cy="180" r="110" fill="#fb923c" opacity="0.25"/>
  <circle cx="480" cy="180" r="68" fill="#fdba74" opacity="0.9"/>
  <rect x="442" y="138" width="76" height="84" rx="12" fill="#431407"/>
  <text x="48" y="148" fill="#f8fafc" font-family="sans-serif" font-size="42" font-weight="700">RoastLab Reserve</text>
  <text x="48" y="198" fill="#fed7aa" font-family="sans-serif" font-size="22">Small-batch Ethiopian roast</text>
  <text x="48" y="254" fill="#e2e8f0" font-family="sans-serif" font-size="18">Whole bean 340g | Ships in 24h</text>
</svg>`;

const ASSETS_CSS = `
  :root {
    --bg: #0f172a;
    --card: #1e293b;
    --text: #f8fafc;
    --muted: #cbd5e1;
    --accent: #f97316;
  }
  * { box-sizing: border-box; }
  body {
    margin: 0;
    font-family: "Segoe UI", system-ui, sans-serif;
    background: var(--bg);
    color: var(--text);
    padding: 36px 48px;
  }
  .shell {
    max-width: 1120px;
    margin: 0 auto;
    display: grid;
    grid-template-columns: 1.2fr 0.8fr;
    gap: 28px;
    align-items: stretch;
  }
  .card {
    background: var(--card);
    border: 1px solid #334155;
    border-radius: 18px;
    padding: 28px;
  }
  .hero-img {
    width: 100%;
    height: 300px;
    object-fit: cover;
    border-radius: 14px;
    display: block;
    margin-bottom: 18px;
  }
  h1 { margin: 0 0 8px; font-size: 32px; }
  .price { font-size: 36px; font-weight: 800; color: var(--accent); margin: 16px 0; }
  .badge {
    display: inline-block;
    padding: 4px 10px;
    border-radius: 999px;
    background: #334155;
    color: #fdba74;
    font-size: 13px;
    margin-bottom: 12px;
  }
  .btn {
    width: 100%;
    padding: 16px 20px;
    border: none;
    border-radius: 12px;
    background: var(--accent);
    color: #0f172a;
    font-size: 17px;
    font-weight: 700;
    cursor: pointer;
  }
  .meta { color: var(--muted); line-height: 1.6; }
  #order-confirm {
    margin-top: 16px;
    padding: 12px 14px;
    border-radius: 10px;
    background: #064e3b;
    color: #a7f3d0;
    display: none;
    font-weight: 600;
  }
`;

export async function startFixtureServers() {
  const paymentsCdnServer = http.createServer((req, res) => {
    if (req.url === "/sdk/checkout.js") {
      res.writeHead(200, { "Content-Type": "application/javascript; charset=utf-8" });
      res.end(`
        window.RoastPay = {
          charge(amountCents) {
            return { ok: true, receiptId: "RC-" + amountCents };
          }
        };
      `);
      return;
    }
    res.writeHead(404);
    res.end("Not found");
  });

  const assetsCdnServer = http.createServer((req, res) => {
    if (req.url === "/theme.css") {
      res.writeHead(200, { "Content-Type": "text/css; charset=utf-8" });
      res.end(ASSETS_CSS);
      return;
    }
    if (req.url === "/hero.svg") {
      res.writeHead(200, { "Content-Type": "image/svg+xml; charset=utf-8" });
      res.end(HERO_SVG);
      return;
    }
    res.writeHead(404);
    res.end("Not found");
  });

  const analyticsCdnServer = http.createServer((req, res) => {
    if (req.url === "/beacon.js") {
      res.writeHead(200, { "Content-Type": "application/javascript; charset=utf-8" });
      res.end(`window.__analyticsLoaded = true;`);
      return;
    }
    res.writeHead(204);
    res.end();
  });

  const paymentsOrigin = await listenLocal(paymentsCdnServer);
  const assetsOrigin = await listenLocal(assetsCdnServer);
  const analyticsOrigin = await listenLocal(analyticsCdnServer);

  const appServer = http.createServer((req, res) => {
    if (req.url === "/" || req.url === "/checkout") {
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
      res.end(`<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>RoastLab Checkout</title>
  <link rel="stylesheet" href="${assetsOrigin}/theme.css" />
  <script src="${paymentsOrigin}/sdk/checkout.js"></script>
  <script async src="${analyticsOrigin}/beacon.js"></script>
</head>
<body>
  <main class="shell">
    <section class="card">
      <img class="hero-img" src="${assetsOrigin}/hero.svg" alt="RoastLab Reserve Coffee" />
      <span class="badge">Live roast counter: <span id="live-clock"></span></span>
      <h1>RoastLab Reserve Subscription</h1>
      <p class="meta">Freshly roasted single-origin beans dispatched every Tuesday. Pause or cancel any time with one click.</p>
    </section>
    <aside class="card">
      <h2>Order Summary</h2>
      <p class="meta">RoastLab Reserve (340g) x 1</p>
      <p class="meta">Free US shipping</p>
      <div class="price">$24.00</div>
      <button id="buy-btn" class="btn" data-ptp-probe="true" data-ptp-expect="#order-confirm">Complete Order</button>
      <div id="order-confirm">Order confirmed</div>
    </aside>
  </main>
  <script>
    // Small live clock intentionally creates minor baseline noise (~0.05-0.3%)
    const clock = document.getElementById("live-clock");
    if (clock) clock.textContent = new Date().toISOString().slice(11, 23);

    document.getElementById("buy-btn").addEventListener("click", () => {
      // Unplugging Payments CDN leaves window.RoastPay undefined and breaks checkout.
      const receipt = window.RoastPay.charge(2400);
      if (receipt && receipt.ok) {
        const el = document.getElementById("order-confirm");
        el.textContent = "Order confirmed: " + receipt.receiptId;
        el.style.display = "block";
      }
    });
  </script>
</body>
</html>`);
      return;
    }
    res.writeHead(404);
    res.end("Not found");
  });

  const appOrigin = await listenLocal(appServer);

  return {
    appOrigin,
    targetUrl: `${appOrigin}/checkout`,
    paymentsOrigin,
    assetsOrigin,
    analyticsOrigin,
    async closeAll() {
      await Promise.all([
        closeServer(appServer),
        closeServer(paymentsCdnServer),
        closeServer(assetsCdnServer),
        closeServer(analyticsCdnServer)
      ]);
    }
  };
}
