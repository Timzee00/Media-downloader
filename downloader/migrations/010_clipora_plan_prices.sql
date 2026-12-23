-- Clipora plan prices set by Timzee (24 Dec 2026): Pro ₦1,599/mo, Business ₦4,999/mo.
-- Reprice existing INACTIVE paid tiers (admin/DB view) without touching any
-- live/active tier, and seed the rows inactive if migration 009 never ran.
INSERT INTO public.clipora_plans(slug,name,description,price_minor,currency,billing_interval,features,entitlements,is_active,sort_order)
VALUES
('pro','Pro','Professional tools for individual businesses and growing pages.',159900,'NGN','monthly',
 '["1 profile, unlimited links","All themes + custom colours/fonts","Remove Clipora branding","QR customisation and scheduled links","Custom domain","Advanced analytics + campaign tracking","Lead capture and enquiry forms","Priority queue, unlimited best-quality downloads"]'::jsonb,
 '{"profile_limit":1,"max_active_links":null,"downloads_per_month":null,"max_quality":"best","advanced_analytics":true,"custom_domain":true,"lead_capture":true,"remove_branding":true,"priority_queue":true,"team_seats":1}'::jsonb,false,1),
('business','Business','For brands and shops that need a small team on one page.',499900,'NGN','monthly',
 '["Everything in Pro","3 team seats with roles","Lead inbox + export","Conversion tracking","White-label page"]'::jsonb,
 '{"profile_limit":3,"downloads_per_month":null,"max_quality":"best","advanced_analytics":true,"custom_domain":true,"lead_capture":true,"remove_branding":true,"white_label":true,"team_seats":3}'::jsonb,false,2)
ON CONFLICT(slug) DO UPDATE SET price_minor=EXCLUDED.price_minor,updated_at=now()
 WHERE public.clipora_plans.is_active=FALSE;
