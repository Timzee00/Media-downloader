-- Clipora 5-tier catalogue. Paid tiers seeded INACTIVE with proposed prices:
-- activate a tier only after Paystack plan/price is confirmed live.
INSERT INTO public.clipora_plans(slug,name,description,price_minor,currency,billing_interval,features,entitlements,is_active,sort_order)
VALUES
('creator','Creator','For creators who post daily and want a page that looks like them.',299900,'NGN','monthly',
 '["1 profile, unlimited links","All themes + custom colours/fonts","Remove Clipora branding","QR customisation and scheduled links","300 downloads / month, up to 1080p"]'::jsonb,
 '{"profile_limit":1,"max_active_links":null,"downloads_per_month":300,"max_quality":"1080p","remove_branding":true,"team_seats":1}'::jsonb,false,1),
('pro','Pro','Professional tools for creators and individual businesses.',599900,'NGN','monthly',
 '["Everything in Creator","Custom domain","Advanced analytics + campaign tracking","Lead capture and enquiry forms","Priority queue, unlimited best-quality downloads"]'::jsonb,
 '{"profile_limit":1,"max_active_links":null,"downloads_per_month":null,"max_quality":"best","advanced_analytics":true,"custom_domain":true,"lead_capture":true,"remove_branding":true,"priority_queue":true,"team_seats":1}'::jsonb,false,2),
('business','Business','For brands and shops that need a small team on one page.',1199900,'NGN','monthly',
 '["Everything in Pro","3 team seats with roles","Lead inbox + export","Conversion tracking","White-label page"]'::jsonb,
 '{"profile_limit":3,"downloads_per_month":null,"max_quality":"best","advanced_analytics":true,"custom_domain":true,"lead_capture":true,"remove_branding":true,"agency_workspace":true,"white_label":true,"team_seats":3}'::jsonb,false,3),
('agency','Agency','An agency workspace for managing client profiles at scale.',2499900,'NGN','monthly',
 '["Everything in Business","10 included client profiles","Extra profile packs available","Client onboarding + approval workflows","Unified client analytics + reports"]'::jsonb,
 '{"profile_limit":10,"extra_profile_pack_size":5,"downloads_per_month":null,"max_quality":"best","advanced_analytics":true,"custom_domain":true,"lead_capture":true,"remove_branding":true,"agency_workspace":true,"white_label":true,"client_portal":true,"team_seats":10}'::jsonb,false,4)
ON CONFLICT(slug) DO UPDATE SET description=EXCLUDED.description,features=EXCLUDED.features,
 entitlements=EXCLUDED.entitlements,sort_order=EXCLUDED.sort_order,updated_at=now();
-- NOTE: price_minor/is_active intentionally not overwritten on conflict, so a
-- live priced/active tier is never silently repriced or deactivated.
