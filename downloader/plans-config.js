'use strict';
/**
 * Clipora plan catalogue — Free, Pro and Business only.
 * Prices set by Timzee (24 Dec 2026): Pro ₦1,599/mo, Business ₦4,999/mo
 * (minor = kobo). A tier is only
 * purchasable when the database row is active, priced, and Paystack is
 * configured; mergePlans() computes that honestly as checkout_available.
 * Benchmarked Dec 2026: Linktree $9-$35/mo, Beacons $10-$100/mo,
 * Stan Store $29-$99/mo — Clipora prices in naira well below USD tools.
 */
const PLANS = [
  { slug:'free', name:'Free', tagline:'Start sharing', price_minor:0, currency:'NGN', billing_interval:'monthly', sort_order:0,
    description:'The essentials for getting started.',
    features:['1 Link Studio profile','Up to 5 active links','Basic profile customisation','Core media downloader (720p)','30 downloads / month','Clipora branding'],
    entitlements:{ profile_limit:1, max_active_links:5, downloads_per_month:30, max_quality:'720p', advanced_analytics:false, custom_domain:false, lead_capture:false, remove_branding:false, team_seats:1 } },
  { slug:'pro', name:'Pro', tagline:'Most popular', price_minor:159900, currency:'NGN', billing_interval:'monthly', sort_order:1, featured:true,
    description:'Professional tools for individual businesses and growing pages.',
    features:['1 profile, unlimited links','All themes + custom colours/fonts','Remove Clipora branding','QR code customisation','Scheduled links','Basic click analytics (30 days)','Custom domain','Advanced analytics + campaign tracking','Lead capture and enquiry forms','Priority download queue, best quality','Unlimited downloads','Priority support'],
    entitlements:{ profile_limit:1, max_active_links:null, downloads_per_month:null, max_quality:'best', advanced_analytics:true, custom_domain:true, lead_capture:true, remove_branding:true, team_seats:1, priority_queue:true } },
  { slug:'business', name:'Business', tagline:'For brands & shops', price_minor:499900, currency:'NGN', billing_interval:'monthly', sort_order:2,
    description:'For brands and shops that need a small team on one page.',
    features:['Everything in Pro','3 team seats with roles','Lead inbox + export','Conversion tracking','Business workspace','White-label page (no Clipora marks)','Priority support'],
    entitlements:{ profile_limit:3, max_active_links:null, downloads_per_month:null, max_quality:'best', advanced_analytics:true, custom_domain:true, lead_capture:true, remove_branding:true, team_seats:3, priority_queue:true, white_label:true } },
];
const PAID_SLUGS = PLANS.filter(p => p.price_minor > 0).map(p => p.slug);
/** Merge DB rows over catalogue; checkout only when DB active+priced+Paystack. */
function mergePlans(dbRows = [], paystackConfigured = false) {
  const bySlug = new Map((dbRows || []).map(r => [r.slug, r]));
  return PLANS.map(plan => {
    const row = bySlug.get(plan.slug);
    const dbPriced = row && Number(row.price_minor) >= 100;
    return { ...plan,
      id: row ? row.id : null,
      // Show catalogue price as proposed until DB price is set live.
      price_minor: dbPriced ? Number(row.price_minor) : plan.price_minor,
      proposed_price: !dbPriced && plan.price_minor > 0,
      checkout_available: Boolean(row && dbPriced && paystackConfigured),
    };
  });
}
module.exports = { PLANS, PAID_SLUGS, mergePlans };
