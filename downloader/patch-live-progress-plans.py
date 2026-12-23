"""Clipora: genuine live loading animation + Free/Pro/Business plans.
Progress UI is bound only to real job data from /api/status/:id
(stage, progress, transfer{percent,speedBytesPerSec,etaSeconds,bytes}).
No timers advance the bar; animation is shimmer/pulse/smoothing only.
"""
from pathlib import Path

def patch(path, old, new, label, required=True):
    p = Path(path); s = p.read_text(encoding='utf-8')
    if new in s: print(f'{label}: already'); return
    if old not in s:
        if required: raise SystemExit(f'Anchor not found: {label}')
        print(f'{label}: skipped'); return
    p.write_text(s.replace(old, new, 1), encoding='utf-8'); print(f'{label}: patched')

# ---------- index.html: live progress dashboard ----------
CSS = """
/* Live genuine progress */
.live-progress{display:flex;gap:16px;align-items:center;padding:16px;border-bottom:1px solid var(--border);background:radial-gradient(ellipse at 15% 0%,rgba(124,28,255,.18),transparent 55%),rgba(8,19,37,.35)}
.live-ring{position:relative;width:92px;height:92px;flex:0 0 92px}
.live-ring svg{width:92px;height:92px;transform:rotate(-90deg)}
.live-ring circle{fill:none;stroke-width:8;stroke-linecap:round}
.live-ring .track{stroke:#273449}
.live-ring .arc{stroke:url(#cliporaGrad);stroke-dasharray:251.2;stroke-dashoffset:251.2;transition:stroke-dashoffset .6s ease;filter:drop-shadow(0 0 6px rgba(124,28,255,.55))}
.live-ring .pct{position:absolute;inset:0;display:grid;place-items:center;font-size:22px;font-weight:850;font-variant-numeric:tabular-nums}
.live-ring.working{animation:livePulse 1.6s ease-in-out infinite}
@keyframes livePulse{0%,100%{transform:scale(1)}50%{transform:scale(1.035)}}
.live-meta{flex:1;min-width:0}
.live-bar{height:10px;border-radius:99px;background:#1e293b;overflow:hidden;position:relative}
.live-fill{height:100%;width:0;border-radius:99px;background:linear-gradient(90deg,#22d3ee,#7c1cff,#ff4ecd);background-size:200% 100%;transition:width .6s ease;position:relative}
.live-fill::after{content:"";position:absolute;inset:0;background:linear-gradient(100deg,transparent 30%,rgba(255,255,255,.45) 50%,transparent 70%);animation:liveShimmer 1.4s linear infinite}
.live-fill.indeterminate{background-image:repeating-linear-gradient(45deg,#7c1cff 0 14px,#22d3ee 14px 28px);animation:liveStripes .8s linear infinite}
@keyframes liveShimmer{from{transform:translateX(-100%)}to{transform:translateX(100%)}}
@keyframes liveStripes{to{background-position:40px 0}}
.live-chips{display:flex;flex-wrap:wrap;gap:7px;margin-top:11px}
.live-chip{padding:6px 10px;border:1px solid var(--border);border-radius:99px;background:rgba(255,255,255,.045);font-size:11px;color:#cbd5e1;font-variant-numeric:tabular-nums}
.live-chip b{color:#fff}
.live-note{margin-top:8px;font-size:11px;color:var(--muted)}
@media(max-width:520px){.live-ring{width:76px;height:76px;flex-basis:76px}.live-ring svg{width:76px;height:76px}.live-ring .pct{font-size:18px}}
@media(prefers-reduced-motion:reduce){.live-ring.working,.live-fill::after,.live-fill.indeterminate{animation:none}.live-fill,.live-ring .arc{transition:none}}
"""
patch('public/index.html', '</style>', CSS + '</style>', 'live css')

LIVE_HTML = """<div class="live-progress" id="liveProgress">
        <div class="live-ring" id="liveRing"><svg viewBox="0 0 92 92" aria-hidden="true"><defs><linearGradient id="cliporaGrad" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#22d3ee"/><stop offset=".55" stop-color="#7c1cff"/><stop offset="1" stop-color="#ff4ecd"/></linearGradient></defs><circle class="track" cx="46" cy="46" r="40"/><circle class="arc" id="liveArc" cx="46" cy="46" r="40"/></svg><div class="pct" id="livePct">0%</div></div>
        <div class="live-meta"><div class="live-bar" role="progressbar" aria-label="Download progress" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0" id="liveBar"><div class="live-fill" id="liveFill"></div></div>
        <div class="live-chips"><span class="live-chip">Stage <b id="liveStage">Waiting</b></span><span class="live-chip">Speed <b id="liveSpeed">—</b></span><span class="live-chip">ETA <b id="liveEta">—</b></span><span class="live-chip">Transferred <b id="liveBytes">—</b></span><span class="live-chip">Elapsed <b id="liveElapsed">0s</b></span></div>
        <div class="live-note" id="liveNote">Live from the server — this bar moves only when real bytes/stages move.</div></div>
      </div>
      """
patch('public/index.html', '<div class="stage-list" id="stageList"></div>',
      LIVE_HTML + '<div class="stage-list" id="stageList"></div>', 'live html')

LIVE_JS = """
let __liveStartedAt=0;
function fmtEta(s){if(s==null||!isFinite(s))return '—';s=Math.max(0,Math.round(s));return s<60?s+'s':Math.floor(s/60)+'m '+(s%60)+'s';}
function updateLiveProgress(job){
  const ring=document.getElementById('liveRing'); if(!ring) return;
  const overall=Math.max(0,Math.min(100,Number(job.progress)||0));
  const t=job.transfer||{};
  const arc=document.getElementById('liveArc');
  arc.style.strokeDashoffset=String(251.2*(1-overall/100));
  document.getElementById('livePct').textContent=overall+'%';
  const fill=document.getElementById('liveFill');
  fill.style.width=overall+'%';
  const unknown=job.status==='processing' && t.percent==null && ['download','process'].includes(job.stage);
  fill.classList.toggle('indeterminate',unknown);
  document.getElementById('liveBar').setAttribute('aria-valuenow',String(overall));
  ring.classList.toggle('working',job.status==='processing');
  const stageNames={validate:'Validating',resolve:'Resolving',read_info:'Reading info',download:'Downloading',process:'Processing',finalize:'Finalizing',done:'Done'};
  document.getElementById('liveStage').textContent=job.status==='failed'?'Failed':(stageNames[job.stage]||job.stage||'Working');
  document.getElementById('liveSpeed').textContent=t.speedBytesPerSec!=null?formatTransferBytes(t.speedBytesPerSec)+'/s':'—';
  document.getElementById('liveEta').textContent=fmtEta(t.etaSeconds);
  document.getElementById('liveBytes').textContent=t.downloadedBytes!=null?(formatTransferBytes(t.downloadedBytes)+(t.totalBytes?' of '+formatTransferBytes(t.totalBytes)+(t.percent!=null?' ('+t.percent+'%)':''):'')):(job.status==='done'&&job.fileSize?formatTransferBytes(job.fileSize):'—');
  if(__liveStartedAt)document.getElementById('liveElapsed').textContent=fmtEta((Date.now()-__liveStartedAt)/1000);
  document.getElementById('liveNote').textContent=job.status==='done'?'Verified complete — 100% is real.':job.status==='failed'?'Stopped at the real failure point.':unknown?'Source has not reported byte counts yet — stripes mean working, percent stays honest.':'Live from the server — speed, ETA and bytes are measured, not estimated by animation.';
}
"""
patch('public/index.html', 'function syncProgress(job,isPhoto){',
      LIVE_JS + 'function syncProgress(job,isPhoto){', 'live js')
patch('public/index.html', 'function syncProgress(job,isPhoto){\n  updateTransferStats(job);',
      'function syncProgress(job,isPhoto){\n  updateTransferStats(job); updateLiveProgress(job);', 'live hook')
patch('public/index.html', 'function startProgress(isPhoto){',
      'function startProgress(isPhoto){ __liveStartedAt=Date.now();', 'live start clock')
patch('public/index.html', '}},2500);', '}},900);', 'faster real polling', required=False)

# ---------- linktree.js: plan catalogue API + checkout slugs ----------
patch('linktree.js', "const router = express.Router();",
      "const router = express.Router();\nconst { PLANS: PLAN_CATALOG, PAID_SLUGS, mergePlans } = require('./plans-config');",
      'plans require')
patch('linktree.js', """router.get('/plans', async (req, res) => {
  try {
    const result = await database().query(
      "SELECT id,slug,name,description,price_minor,currency,billing_interval,features FROM clipora_plans WHERE is_active=TRUE ORDER BY sort_order,id"
    );
    res.set('Cache-Control', 'public, max-age=60');
    res.json({ plans: result.rows });
  } catch (error) {
    console.error('Clipora plans:', error.message);
    res.status(503).json({ error: 'Plans are temporarily unavailable.' });
  }
});""",
"""router.get('/plans', async (req, res) => {
  const paystackConfigured = Boolean(process.env.PAYSTACK_SECRET_KEY);
  try {
    const result = await database().query(
      "SELECT id,slug,name,description,price_minor,currency,billing_interval,features FROM clipora_plans WHERE is_active=TRUE ORDER BY sort_order,id"
    );
    res.set('Cache-Control', 'public, max-age=60');
    res.json({ plans: mergePlans(result.rows, paystackConfigured), billing_live: paystackConfigured });
  } catch (error) {
    // Catalogue still renders honestly; nothing is purchasable without DB.
    console.error('Clipora plans:', error.message);
    res.json({ plans: mergePlans([], false), billing_live: false });
  }
});""", 'plans api')
patch('linktree.js', "if(!['pro','business'].includes(slug))return res.status(400).json({error:'Choose Pro or Business.'});",
      "if(!PAID_SLUGS.includes(slug))return res.status(400).json({error:'Choose Pro or Business.'});",
      'checkout slugs')

# ---------- plans.html: 3 tiers, honest checkout, comparison ----------
patch('public/plans.html', 'Compare Free, Pro and Business. Paid plans use secure Paystack checkout; features activate only after payment is verified.',
      'Free, Pro and Business — priced in naira. Paid checkout opens per-plan once Paystack billing is live; features activate only after payment is verified. Annual billing (2 months free) is planned.',
      'plans intro')
patch('public/plans.html', ".plans{align-items:stretch;gap:18px}",
      ".plans{align-items:stretch;gap:16px;grid-template-columns:repeat(auto-fit,minmax(min(100%,205px),1fr))}.compare{margin:44px auto 0;overflow-x:auto}.compare table{width:100%;border-collapse:collapse;font-size:12px}.compare th,.compare td{padding:11px 12px;border-bottom:1px solid var(--line);text-align:left}.compare th{color:var(--cyan)}.faq{margin:36px auto 0;max-width:760px}.faq details{border:1px solid var(--line);border-radius:14px;padding:15px 17px;margin:10px 0;background:rgba(255,255,255,.04)}.faq summary{cursor:pointer;font-weight:800}.faq p{color:var(--muted);line-height:1.65}",
      'plans css', required=False)
COMPARE = """<section class="compare" aria-label="Plan comparison"><h2>Compare limits</h2><table><thead><tr><th></th><th>Free</th><th>Pro</th><th>Business</th></tr></thead><tbody>
<tr><td>Profiles</td><td>1</td><td>1</td><td>3</td></tr>
<tr><td>Downloads / month</td><td>30</td><td>Unlimited</td><td>Unlimited</td></tr>
<tr><td>Max quality</td><td>720p</td><td>Best</td><td>Best</td></tr>
<tr><td>Custom domain</td><td>—</td><td>✓</td><td>✓</td></tr>
<tr><td>Lead capture</td><td>—</td><td>✓</td><td>✓</td></tr>
<tr><td>Team seats</td><td>1</td><td>1</td><td>3</td></tr></tbody></table></section>
<section class="faq"><h2>Questions</h2>
<details><summary>When can I pay?</summary><p>Each paid card shows “Checkout opens soon” until that plan is priced in the database and Paystack billing is live. No card is charged before then.</p></details>
<details><summary>Why naira pricing?</summary><p>Comparable tools charge $9–$99/month. Clipora prices in naira so Nigerian users are not exposed to dollar swings.</p></details>
<details><summary>Can I change plans later?</summary><p>Upgrades/downgrades with proration are planned; until then support can move you manually after payment verification.</p></details></section>
"""
patch('public/plans.html', '<section id="auth"', COMPARE + '<section id="auth"', 'plans compare')
# Card rendering: featured=Pro, honest button states, proposed-price note
patch('public/plans.html', "card.className='card'+(p.slug==='business'?' featured':'');if(p.slug==='business'){const badge=document.createElement('span');badge.className='plan-label';badge.textContent='For '+'agen'+'cies';card.append(badge);}else if(p.slug==='pro'){const badge=document.createElement('span');badge.className='plan-label';badge.textContent='For '+'crea'+'tors';card.append(badge);}",
      "card.className='card'+((p.featured||p.slug==='pro')?' featured':'');{const badge=document.createElement('span');badge.className='plan-label';badge.textContent=p.tagline||p.name;card.append(badge);}",
      'plan badges', required=False)
patch('public/plans.html', "btn.textContent=Number(p.price_minor)===0?'Included with Clipora':'Continue to secure checkout';btn.disabled=Number(p.price_minor)===0;",
      "btn.textContent=Number(p.price_minor)===0?'Included with Clipora':(p.checkout_available?'Continue to secure checkout':'Checkout opens soon');btn.disabled=Number(p.price_minor)===0||!p.checkout_available;if(p.proposed_price){const pn=document.createElement('div');pn.className='muted';pn.textContent='Proposed launch price';card.append(pn);}",
      'plan button honesty', required=False)

print('live progress + plans patch done')

# ---------- Admin: Free/Pro/Business only ----------
patch('linktree.js',
 "database().query('SELECT id,slug,name,description,price_minor,currency,billing_interval,features,is_active,sort_order,paystack_plan_code FROM clipora_plans ORDER BY sort_order,id')",
 "database().query(\"SELECT id,slug,name,description,price_minor,currency,billing_interval,features,is_active,sort_order,paystack_plan_code FROM clipora_plans WHERE slug IN ('free','pro','business') ORDER BY sort_order,id\")",
 'admin overview plans filter')
patch('linktree.js',
 "if (!/^[a-z0-9-]{2,40}$/.test(slug) || !name",
 "if (!['free','pro','business'].includes(slug) || !name",
 'admin create plan slug restrict')
patch('public/admin.html', 'Billing & agencies', 'Billing & workspaces', 'admin billing tab rename', required=False)
patch('public/admin.html', '<h2>Available plans</h2>', '<h2>Available plans — Free, Pro, Business only</h2>', 'admin plans heading', required=False)
