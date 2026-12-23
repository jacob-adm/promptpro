// The demo shop of the videos: a checkout page with three real faults that its own server can repair.
//   1. paying fails on the server (500, "currency is required")   repaired by `repair(['pay'])`
//   2. a product picture is missing (404)                          repaired by `repair(['picture'])`
//   3. the chat bubble covers the "Apply" button                   repaired by `repair(['chat'])`
import { createServer } from 'node:http'

const plant = (pot, leaf) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 96 96"><rect width="96" height="96" rx="12" fill="#eef3ec"/><g fill="${leaf}"><ellipse cx="48" cy="34" rx="9" ry="22"/><ellipse cx="33" cy="42" rx="8" ry="19" transform="rotate(-38 33 42)"/><ellipse cx="63" cy="42" rx="8" ry="19" transform="rotate(38 63 42)"/></g><path d="M30 58h36l-5 26H35z" fill="${pot}"/></svg>`

const PAGE = done => `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Checkout | Fern &amp; Pot</title><link rel="icon" href="/icon.svg">
<style>
  *{box-sizing:border-box} :root{color-scheme:dark} body{margin:0;background:#12171a;color:#e8eee9;font:15px/1.45 Inter,system-ui,sans-serif}
  header{display:flex;align-items:center;gap:26px;padding:11px 32px;background:#181f22;border-bottom:1px solid #2b3539} header b{font-size:18px;color:#7fd09a} header span{color:#9aa8a0}
  main{display:grid;grid-template-columns:1fr 350px;gap:22px;max-width:980px;margin:16px auto;padding:0 24px}
  section{background:#1b2326;border:1px solid #2b3539;border-radius:12px;padding:14px 18px} h1{font-size:18px;margin:0 0 8px}
  .item{display:flex;align-items:center;gap:14px;padding:8px 0;border-top:1px solid #2b3539} .item img{width:56px;height:56px;border-radius:8px} .item span{flex:1} .item small{display:block;color:#9aa8a0}
  .sum{display:flex;justify-content:space-between;padding:4px 0} .total{font-weight:700;font-size:17px;border-top:1px solid #2b3539;margin-top:6px;padding-top:9px}
  .code{display:flex;gap:8px;margin:8px 0 10px} input{flex:1;min-width:0;padding:7px 10px;border:1px solid #3a474c;border-radius:8px;font:inherit;background:#12171a;color:inherit}
  button{border:0;border-radius:8px;padding:8px 16px;font:600 15px Inter,system-ui,sans-serif;background:#2f3b40;color:#e8eee9} #pay{width:100%;padding:11px;background:#2f8a53;color:#fff}
  .side{position:relative} #said{min-height:22px;margin:7px 0 0;font-size:14px}
  .chat{position:absolute;padding:9px 15px;border-radius:20px;background:#e8eee9;color:#12171a;font-weight:600;font-size:14px;${done.has('chat') ? 'right:14px;top:-9px' : 'right:8px;top:50px;width:98px;height:46px;display:grid;place-items:center'}}
</style></head><body>
<header><b>Fern &amp; Pot</b><span>Plants</span><span>Pots</span><span>Care guides</span></header>
<main><section><h1>Your basket</h1>
  <div class="item"><img src="/img/fern.svg" alt="Boston fern"><span>Boston fern<small>Medium, 40 cm</small></span>24.00</div>
  <div class="item"><img src="/img/pot.svg" alt="Clay pot"><span>Clay pot<small>18 cm, with saucer</small></span>12.50</div>
</section>
<section class="side"><h1>Payment</h1>
  <div class="code"><input aria-label="Discount code" placeholder="Discount code"><button id="apply">Apply</button></div>
  <div class="sum"><span>Delivery</span><span>4.00</span></div><div class="sum total"><span>Total</span><span>40.50</span></div>
  <button id="pay">Pay now</button><p id="said" role="status"></p>
  <div class="chat">Chat</div>
</section></main>
<script>
const said = document.getElementById('said')
document.getElementById('pay').onclick = async () => {
  said.textContent = 'Paying…'
  const answer = await fetch('/api/pay', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ basket: 'demo', amount: 40.5 }) })
  const info = await answer.json() // the page knows the reason, and does not say it
  said.textContent = info.paid ? 'Paid. Thank you for your order!' : 'Something went wrong.'
}
</script></body></html>`

/** Starts the shop on `port`; `repair` replaces the list of repaired faults. */
export async function shop(port = 3000) {
  let done = new Set()
  const server = createServer((q, res) => {
    const send = (status, type, text) => { res.writeHead(status, { 'content-type': type, 'cache-control': 'no-store' }); res.end(text) }
    if (q.url === '/checkout') return send(200, 'text/html; charset=utf-8', PAGE(done))
    if (q.url === '/icon.svg' || q.url === '/img/pot.svg') return send(200, 'image/svg+xml', plant('#b8603c', '#3c8a57'))
    if (q.url === '/img/fern.svg' && done.has('picture')) return send(200, 'image/svg+xml', plant('#6f7f8c', '#2f7a48'))
    if (q.url.split('?')[0] === '/api/pay') return done.has('pay') ? send(200, 'application/json', '{"paid":true}') : send(500, 'application/json', '{"error":"currency is required"}')
    send(404, 'text/plain', 'not found')
  })
  await new Promise(r => server.listen(port, '127.0.0.1', r))
  return { url: `http://localhost:${port}/checkout`, repair: faults => { done = new Set(faults) }, close: () => { server.closeAllConnections(); server.close() } }
}
