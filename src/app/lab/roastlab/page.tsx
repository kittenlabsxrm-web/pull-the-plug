import type { Metadata } from "next";
import Script from "next/script";

export const metadata: Metadata = {
  title: "RoastLab Reserve Checkout (Chaos Lab Target)",
  description: "Standalone multi-origin checkout fixture for live Pull the Plug dependency experiments."
};

export default function RoastLabTargetPage() {
  return (
    <>
      {/* External Origin #1: cdnjs.cloudflare.com (Stylesheet drives layout & visual identity) */}
      <link
        rel="stylesheet"
        href="https://cdnjs.cloudflare.com/ajax/libs/bulma/1.0.2/css/bulma.min.css"
      />
      {/* External Origin #2: cdn.jsdelivr.net (Runtime script powers checkout receipt timestamp) */}
      <Script
        src="https://cdn.jsdelivr.net/npm/dayjs@1.11.13/dayjs.min.js"
        strategy="beforeInteractive"
      />
      {/* External Origin #3: fonts.googleapis.com (Non-blocking typography enhancement; graceful fallback) */}
      <link
        rel="stylesheet"
        href="https://fonts.googleapis.com/css2?family=DM+Sans:wght@400;700&display=swap"
      />

      <main
        className="section"
        style={{
          minHeight: "100vh",
          fontFamily: "'DM Sans', system-ui, sans-serif",
          background: "#101828"
        }}
      >
        <div className="container" style={{ maxWidth: 880 }}>
          <div className="columns is-variable is-5">
            <div className="column is-7">
              <div className="box has-background-grey-darker has-text-light p-5">
                <span className="tag is-warning is-light mb-3">Small-batch Ethiopian roast</span>
                <h1 className="title is-3 has-text-white mb-2">RoastLab Reserve</h1>
                <p className="subtitle is-6 has-text-grey-lighter mb-4">
                  Single-origin beans roasted every Tuesday and shipped within 24 hours. Pause or cancel any time.
                </p>
                <div className="notification is-dark p-4 mb-0">
                  <p className="is-size-7 has-text-grey-light mb-1">EXTERNAL DEPENDENCIES MOUNTED</p>
                  <ul className="is-size-7 has-text-white">
                    <li>1. <strong>cdn.jsdelivr.net</strong> (Checkout timestamp SDK)</li>
                    <li>2. <strong>cdnjs.cloudflare.com</strong> (Bulma layout stylesheet)</li>
                    <li>3. <strong>fonts.googleapis.com</strong> (Optional display font)</li>
                  </ul>
                </div>
              </div>
            </div>

            <div className="column is-5">
              <div className="box has-background-white p-5">
                <h2 className="title is-5 has-text-dark mb-3">Order Summary</h2>
                <div className="is-flex is-justify-content-space-between mb-2">
                  <span className="has-text-grey-dark">Reserve 340g x 1</span>
                  <span className="has-text-weight-semibold has-text-dark">$24.00</span>
                </div>
                <div className="is-flex is-justify-content-space-between mb-4">
                  <span className="has-text-grey">US Shipping</span>
                  <span className="has-text-success has-text-weight-semibold">Free</span>
                </div>
                <hr className="my-3" />
                <div className="is-flex is-justify-content-space-between is-align-items-baseline mb-4">
                  <span className="has-text-dark has-text-weight-semibold">Total</span>
                  <span className="title is-3 has-text-danger-dark mb-0">$24.00</span>
                </div>
                <button
                  id="roastlab-buy-btn"
                  type="button"
                  className="button is-warning is-fullwidth is-medium has-text-weight-bold"
                  data-ptp-probe="true"
                  data-ptp-expect="#order-confirm"
                >
                  Complete Order
                </button>
                <div style={{ minHeight: 96 }}>
                  <div
                    id="order-confirm"
                    className="notification is-success is-light mt-3 p-3"
                    style={{ display: "none" }}
                  >
                    Order confirmed
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </main>

      <Script id="roastlab-checkout-logic" strategy="afterInteractive">{`
        (function () {
          var btn = document.getElementById("roastlab-buy-btn");
          if (!btn) return;
          btn.addEventListener("click", function () {
            // Hard dependency on cdn.jsdelivr.net (dayjs) to mint the receipt timestamp.
            // Unplugging cdn.jsdelivr.net throws TypeError and breaks checkout with minimal visual change.
            var stamp = window.dayjs().format("YYYY-MM-DD HH:mm:ss");
            var confirmEl = document.getElementById("order-confirm");
            if (confirmEl) {
              confirmEl.textContent = "Order confirmed at " + stamp;
              confirmEl.style.display = "block";
            }
          });
        })();
      `}</Script>
    </>
  );
}
