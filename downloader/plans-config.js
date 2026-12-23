'use strict';
/**
 * Clipora plan catalogue — single source of truth for proposed tiers.
 * Prices are PROPOSED launch pricing in NGN (minor = kobo). A tier is only
 * purchasable when the database row is active, priced, and Paystack is
 * configured; mergePlans() computes that honestly as checkout_available.
 * Benchmarked Dec 2026: Linktree $9-$35/mo, Beacons $10-$100/mo,
 * Stan Store $29-$99/mo — Clipora prices in naira well below USD tools.
 */
const PLANS = [
  { slug:'free', name:'Free', tagline:'Start sharing', price_minor:0, currency:'NGN', billing_interval:'monthly', sort_order:0,
    description:'The essentials for getting started.',
    features:['1 Link Studio profile','Up to 5 active links','Basic profile customisation','Core media downloader (720p)','30 downloads / month','Clipora branding'],
    entitlements:{ profile_limit:1, max_active_links:5, downloads_per_month:30, max_quality:'720p', advanced_analytics:false, custom_domain:false, lead_capture:false, remove_branding:false, agency_workspace:false, team_seats:1 } },
  { slug:'creator', name:'Creator', tagline:'For growing creators', price_minor:299900, currency:'NGN', billing_interval:'monthly', sort_order:1,
    description:'For creators who post daily and want a page that looks like them.',
    features:['1 profile, unlimited links','All themes + custom colours/fonts','Remove Clipora branding','QR code customisation','Scheduled links','300 downloads / month, up to 1080p','Basic click analytics (30 days)'],
    entitlements:{ profile_limit:1, max_active_links:null, downloads_per_month:300, max_quality:'1080p', advanced_analytics:false, custom_domain:false, lead_capture:false, remove_branding:true, agency_workspace:false, team_seats:1 } },
  { slug:'pro', name:'Pro', tagline:'Most popular', price_minor:599900, currency:'NGN', billing_interval:'monthly', sort_order:2, featured:true,
    description:'Professional tools for creators and individual businesses.',
    features:['Everything in Creator','Custom domain','Advanced analytics + campaign tracking','Lead capture and enquiry forms','Priority download queue, best quality','Unlimited downloads','Priority support'],
    entitlements:{ profile_limit:1, max_active_links:null, downloads_per_month:null, max_quality:'best', advanced_analytics:true, custom_domain:true, lead_capture:true, remove_branding:true, agency_workspace:false, team_seats:1, priority_queue:true } },
  { slug:'business', name:'Business', tagline:'For brands & shops', price_minor:1199900, currency:'NGN', billing_interval:'monthly', sort_order:3,
    description:'For brands and shops that need a small team on one page.',
    features:['Everything in Pro','3 team seats with roles','Lead inbox + export','Conversion tracking','Business workspace','White-label page (no Clipora marks)','Priority support'],
    entitlements:{ profile_limit:3, max_active_links:null, downloads_per_month:null, max_quality:'best', advanced_analytics:true, custom_domain:true, lead_capture:true, remove_branding:true, agency_workspace:true, team_seats:3, priority_queue:true, white_label:true } },
  { slug:'agency', name:'Agency', tagline:'For agencies', price_minor:2499900, currency:'NGN', billing_interval:'monthly', sort_order:4,
    description:'An agency workspace for managing client profiles at scale.',
    features:['Everything in Business','10 included client profiles','Extra profile packs available','Client onboarding + approval workflows','Unified client analytics + reports','Team roles (up to 10 seats)','Dedicated support'],
    entitlements:{ profile_limit:10, extra_profile_pack_size:5, max_active_links:null, downloads_per_month:null, max_quality:'best', advanced_analytics:true, custom_domain:true, lead_capture:true, remove_branding:true, agency_workspace:true, team_seats:10, priority_queue:true, white_label:true, client_portal:true } },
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
