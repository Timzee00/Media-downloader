'use strict';

const express = require('express');
const crypto = require('crypto');

const DEFAULT_SCOPES = [
  'profile:read', 'profile:write',
  'links:read', 'links:write',
  'sections:read', 'sections:write',
  'analytics:read'
];
const ALLOWED_SCOPES = new Set(DEFAULT_SCOPES);

function sha256(value) {
  return crypto.createHash('sha256').update(String(value || ''), 'utf8').digest('hex');
}
function safeEqual(left, right) {
  const a = Buffer.from(String(left || ''), 'utf8');
  const b = Buffer.from(String(right || ''), 'utf8');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
function getConfig() {
  const clientId = String(process.env.CLIPORA_TIMA_CLIENT_ID || 'tima').trim();
  const clientSecret = String(process.env.CLIPORA_TIMA_CLIENT_SECRET || '');
  const redirectUri = String(process.env.CLIPORA_TIMA_REDIRECT_URI || '').trim();
  if (!/^[A-Za-z0-9_-]{2,80}$/.test(clientId)) throw new Error('TIMA client ID is invalid.');
  if (Buffer.byteLength(clientSecret, 'utf8') < 32) throw new Error('TIMA client secret must contain at least 32 characters.');
  let redirect;
  try { redirect = new URL(redirectUri); } catch { throw new Error('TIMA redirect URI is not configured.'); }
  if (redirect.protocol !== 'https:' || !redirect.hostname || redirect.username || redirect.password || redirect.search || redirect.hash) {
    throw new Error('TIMA redirect URI must be an HTTPS URL without credentials, query or fragment.');
  }
  return { clientId, clientSecret, redirectUri: redirect.href };
}
function stateSignature(nonce, clientId, redirectUri, secret) {
  const message = ['clipora-connect-v1', clientId, redirectUri, nonce].join('\n');
  return crypto.createHmac('sha256', secret).update(message, 'utf8').digest('hex');
}
function verifyState(state, config) {
  const parts = String(state || '').split('.');
  if (parts.length !== 2 ||
      !/^[A-Za-z0-9_-]{32,64}$/.test(parts[0]) ||
      !/^[a-f0-9]{64}$/.test(parts[1])) return false;
  return safeEqual(parts[1], stateSignature(parts[0], config.clientId, config.redirectUri, config.clientSecret));
}
function hashToken(value) {
  return sha256(value);
}
function getScopes(scopeString) {
  return String(scopeString || '').split(/\s+/).filter(scope => ALLOWED_SCOPES.has(scope));
}

function createTimaIntegrationRouter(options) {
  if (!options || typeof options.database !== 'function' || typeof options.requireUser !== 'function') {
    throw new TypeError('database and requireUser are required.');
  }
  const database = options.database;
  const requireUser = options.requireUser;
  const router = express.Router();

  function requireClient(req, res, next) {
    try {
      const config = getConfig();
      const body = req.body || {};
      if (!safeEqual(body.client_id, config.clientId) || !safeEqual(body.client_secret, config.clientSecret)) {
        return res.status(401).json({ error: 'TIMA client authentication failed.' });
      }
      req.timaClientConfig = config;
      return next();
    } catch (error) {
      return res.status(503).json({ error: 'TIMA integration is not configured.' });
    }
  }

  function requireScope(scope) {
    return async function timaScope(req, res, next) {
      try {
        const header = String(req.get('authorization') || '');
        const token = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
        if (!token || token.length > 512) return res.status(401).json({ error: 'A valid TIMA access token is required.' });
        const config = getConfig();
        const result = await database().query(
          "SELECT auth_user_id,scopes FROM public.clipora_tima_tokens " +
          "WHERE access_token_hash=$1 AND client_id=$2 " +
          "AND revoked_at IS NULL AND access_expires_at>NOW() LIMIT 1",
          [hashToken(token), config.clientId]
        );
        if (!result.rowCount) return res.status(401).json({ error: 'Your TIMA session has expired. Reconnect Clipora from TIMA.' });
        const scopes = getScopes(result.rows[0].scopes);
        if (!scopes.includes(scope)) return res.status(403).json({ error: 'This TIMA connection does not have permission for that action.' });
        req.timaUserId = String(result.rows[0].auth_user_id);
        req.timaScopes = scopes;
        return next();
      } catch (error) {
        console.error('Clipora TIMA token validation:', error.message);
        return res.status(503).json({ error: 'Could not validate the TIMA session.' });
      }
    };
  }

  async function tokenProfile(userId, connection = database()) {
    const result = await connection.query(
      "SELECT id,username,display_name FROM public.linktree_profiles WHERE auth_user_id=$1 LIMIT 1",
      [userId]
    );
    return result.rows[0] || null;
  }
  async function tokenResponse(userId, scopes, refreshExpiresIn = 7776000, connection = database(), includeProfile = true) {
    const response = {
      user: { id: String(userId) },
      scope: scopes,
      expires_in: 3600,
      refresh_expires_in: Math.max(0, Math.min(7776000, Number(refreshExpiresIn) || 0))
    };
    if (includeProfile) response.profile = await tokenProfile(userId, connection);
    return response;
  }

  router.post('/authorize', requireUser, async (req, res) => {
    try {
      const config = getConfig();
      const state = String(req.body && req.body.state || '');
      if (state.length > 256 || !verifyState(state, config)) {
        return res.status(400).json({ error: 'This TIMA connection request is invalid or expired. Start again from TIMA.' });
      }
      await database().query(
        "DELETE FROM public.clipora_tima_authorization_codes WHERE expires_at<NOW()-INTERVAL '1 day'"
      );
      const code = crypto.randomBytes(32).toString('base64url');
      const scopes = DEFAULT_SCOPES.join(' ');
      const inserted = await database().query(
        "INSERT INTO public.clipora_tima_authorization_codes " +
        "(code_hash,state_hash,client_id,auth_user_id,redirect_uri,scopes,expires_at) " +
        "VALUES($1,$2,$3,$4,$5,$6,NOW()+INTERVAL '2 minutes') " +
        "ON CONFLICT(state_hash) DO NOTHING RETURNING code_hash",
        [hashToken(code), hashToken(state), config.clientId, String(req.userId), config.redirectUri, scopes]
      );
      if (!inserted.rowCount) return res.status(409).json({ error: 'This connection request has already been approved. Start again from TIMA.' });
      const redirect = new URL(config.redirectUri);
      redirect.searchParams.set('code', code);
      redirect.searchParams.set('state', state);
      res.set('Cache-Control', 'no-store');
      return res.json({ redirect_url: redirect.href, scopes: DEFAULT_SCOPES });
    } catch (error) {
      console.error('Clipora TIMA authorization:', error.message);
      return res.status(503).json({ error: 'Could not authorise TIMA. Check the Clipora integration configuration.' });
    }
  });

  router.post('/token', requireClient, async (req, res) => {
    const grantType = String(req.body && req.body.grant_type || '');
    const config = req.timaClientConfig;

    if (grantType === 'authorization_code') {
      const code = String(req.body.code || '');
      const state = String(req.body.state || '');
      const redirectUri = String(req.body.redirect_uri || '');
      if (!code || code.length > 256 || !state || state.length > 256 ||
          redirectUri !== config.redirectUri || !verifyState(state, config)) {
        return res.status(400).json({ error: 'Invalid authorisation grant.' });
      }
      let client;
      try {
        client = await database().connect();
        await client.query('BEGIN');
        const claimed = await client.query(
          "UPDATE public.clipora_tima_authorization_codes SET consumed_at=NOW() " +
          "WHERE code_hash=$1 AND state_hash=$2 AND client_id=$3 AND redirect_uri=$4 " +
          "AND expires_at>NOW() AND consumed_at IS NULL RETURNING auth_user_id,scopes",
          [hashToken(code), hashToken(state), config.clientId, config.redirectUri]
        );
        if (!claimed.rowCount) {
          await client.query('ROLLBACK');
          return res.status(400).json({ error: 'This authorisation code is invalid, expired or already used.' });
        }
        const accessToken = crypto.randomBytes(32).toString('base64url');
        const refreshToken = crypto.randomBytes(48).toString('base64url');
        await client.query(
          "INSERT INTO public.clipora_tima_tokens " +
          "(access_token_hash,refresh_token_hash,client_id,auth_user_id,scopes,access_expires_at,refresh_expires_at) " +
          "VALUES($1,$2,$3,$4,$5,NOW()+INTERVAL '1 hour',NOW()+INTERVAL '90 days')",
          [hashToken(accessToken), hashToken(refreshToken), config.clientId, claimed.rows[0].auth_user_id, claimed.rows[0].scopes]
        );
        const details = await tokenResponse(claimed.rows[0].auth_user_id, claimed.rows[0].scopes, 7776000, client);
        await client.query('COMMIT');
        res.set('Cache-Control', 'no-store');
        return res.json({ access_token: accessToken, refresh_token: refreshToken, ...details });
      } catch (error) {
        if (client) await client.query('ROLLBACK').catch(() => {});
        console.error('Clipora TIMA token exchange:', error.message);
        return res.status(503).json({ error: 'Could not complete the TIMA token exchange.' });
      } finally {
        if (client) client.release();
      }
    }

    if (grantType === 'refresh_token') {
      const refreshToken = String(req.body.refresh_token || '');
      if (!refreshToken || refreshToken.length > 512) return res.status(400).json({ error: 'Invalid refresh grant.' });
      const accessToken = crypto.randomBytes(32).toString('base64url');
      const nextRefreshToken = crypto.randomBytes(48).toString('base64url');
      try {
        const result = await database().query(
          "UPDATE public.clipora_tima_tokens " +
          "SET access_token_hash=$1,refresh_token_hash=$2,access_expires_at=NOW()+INTERVAL '1 hour',updated_at=NOW() " +
          "WHERE refresh_token_hash=$3 AND client_id=$4 AND revoked_at IS NULL AND refresh_expires_at>NOW() " +
          "RETURNING auth_user_id,scopes,GREATEST(0,FLOOR(EXTRACT(EPOCH FROM (refresh_expires_at-NOW()))))::int AS refresh_expires_in",
          [hashToken(accessToken), hashToken(nextRefreshToken), hashToken(refreshToken), config.clientId]
        );
        if (!result.rowCount) return res.status(401).json({ error: 'The TIMA refresh session has expired or was already rotated.' });
        const details = await tokenResponse(result.rows[0].auth_user_id, result.rows[0].scopes, result.rows[0].refresh_expires_in, null, false);
        res.set('Cache-Control', 'no-store');
        return res.json({ access_token: accessToken, refresh_token: nextRefreshToken, ...details });
      } catch (error) {
        console.error('Clipora TIMA refresh:', error.message);
        return res.status(503).json({ error: 'Could not refresh the TIMA session.' });
      }
    }
    return res.status(400).json({ error: 'Unsupported token grant.' });
  });

  router.post('/revoke', requireClient, async (req, res) => {
    const refreshToken = String(req.body && req.body.refresh_token || '');
    if (refreshToken && refreshToken.length <= 512) {
      try {
        await database().query(
          "UPDATE public.clipora_tima_tokens SET revoked_at=NOW(),updated_at=NOW() " +
          "WHERE refresh_token_hash=$1 AND client_id=$2 AND revoked_at IS NULL",
          [hashToken(refreshToken), req.timaClientConfig.clientId]
        );
      } catch (error) {
        console.error('Clipora TIMA revocation:', error.message);
        return res.status(503).json({ error: 'Could not revoke the TIMA session.' });
      }
    }
    res.set('Cache-Control', 'no-store');
    return res.json({ ok: true });
  });

  router.get('/me', requireScope('profile:read'), async (req, res) => {
    try {
      const profileResult = await database().query(
        "SELECT id,username,display_name,bio,avatar_url,cover_url,theme,appearance,is_published " +
        "FROM public.linktree_profiles WHERE auth_user_id=$1 LIMIT 1",
        [req.timaUserId]
      );
      if (!profileResult.rowCount) return res.json({ profile: null, links: [], sections: [] });
      const profile = profileResult.rows[0];
      const queryLinks = database().query(
        "SELECT l.id,l.title,l.url,l.icon,l.sort_order,l.is_active,l.category,l.description,l.is_pinned,l.section_id " +
        "FROM public.linktree_links l WHERE l.profile_id=$1 ORDER BY l.sort_order,l.id",
        [profile.id]
      );
      const querySections = database().query(
        "SELECT id,title,sort_order FROM public.linktree_sections WHERE profile_id=$1 ORDER BY sort_order,id",
        [profile.id]
      );
      const results = await Promise.all([queryLinks, querySections]);
      return res.json({ profile, links: results[0].rows, sections: results[1].rows });
    } catch (error) {
      console.error('Clipora TIMA profile read:', error.message);
      return res.status(503).json({ error: 'Could not load the Clipora profile.' });
    }
  });

  router.patch('/profile', requireScope('profile:write'), async (req, res) => {
    const body = req.body || {};
    const fields = {
      username: { column: 'username' },
      display_name: { column: 'display_name' },
      bio: { column: 'bio' },
      theme: { column: 'theme' }
    };
    const field = String(body.field || Object.keys(fields).find(key => Object.prototype.hasOwnProperty.call(body, key)) || '');
    if (!Object.prototype.hasOwnProperty.call(fields, field)) return res.status(400).json({ error: 'Only username, display name, bio and theme can be updated through TIMA.' });
    const rawValue = Object.prototype.hasOwnProperty.call(body, field) ? body[field] : body.value;
    let value = String(rawValue == null ? '' : rawValue).trim();
    if (field === 'username') value = value.toLowerCase();
    if (field === 'username' && !/^[a-z0-9_][a-z0-9_.]{1,29}$/.test(value)) return res.status(400).json({ error: 'Username must be 2–30 characters using letters, numbers, dots or underscores.' });
    if (field === 'display_name' && (!value || value.length > 80)) return res.status(400).json({ error: 'Display name must contain 1–80 characters.' });
    if (field === 'bio' && value.length > 280) return res.status(400).json({ error: 'Bio cannot exceed 280 characters.' });
    if (field === 'theme' && !['liquid-dark','liquid-light'].includes(value)) return res.status(400).json({ error: 'Choose liquid-dark or liquid-light.' });
    try {
      const result = await database().query(
        "UPDATE public.linktree_profiles SET " + fields[field].column + "=$1,updated_at=NOW() " +
        "WHERE auth_user_id=$2 RETURNING id,username,display_name,bio,theme,is_published",
        [value, req.timaUserId]
      );
      if (!result.rowCount) return res.status(409).json({ error: 'Create your Clipora profile in Link Studio before updating it from TIMA.' });
      return res.json({ profile: result.rows[0] });
    } catch (error) {
      if (error.code === '23505') return res.status(409).json({ error: 'That Clipora username is already taken.' });
      console.error('Clipora TIMA profile update:', error.message);
      return res.status(503).json({ error: 'Could not update the Clipora profile.' });
    }
  });

  router.get('/links', requireScope('links:read'), async (req, res) => {
    try {
      const result = await database().query(
        "SELECT l.id,l.title,l.url,l.icon,l.sort_order,l.is_active,l.category,l.description,l.is_pinned,l.section_id " +
        "FROM public.linktree_links l JOIN public.linktree_profiles p ON p.id=l.profile_id " +
        "WHERE p.auth_user_id=$1 ORDER BY l.sort_order,l.id",
        [req.timaUserId]
      );
      return res.json({ links: result.rows });
    } catch (error) {
      console.error('Clipora TIMA links read:', error.message);
      return res.status(503).json({ error: 'Could not load Clipora links.' });
    }
  });

  router.post('/links', requireScope('links:write'), async (req, res) => {
    const body = req.body || {};
    const title = String(body.title || '').trim();
    const url = String(body.url || '').trim();
    const icon = String(body.icon || 'link').trim().slice(0, 40);
    const categories = ['social','website','video','music','contact','business','general'];
    const category = categories.includes(body.category) ? body.category : 'general';
    const description = String(body.description || '').trim();
    let parsed;
    try { parsed = new URL(url); } catch { parsed = null; }
    if (!title || title.length > 80 || !parsed || !['http:','https:'].includes(parsed.protocol) || parsed.username || parsed.password || url.length > 2048) {
      return res.status(400).json({ error: 'Enter a link title and valid public http(s) URL.' });
    }
    if (description.length > 180) return res.status(400).json({ error: 'Link descriptions cannot exceed 180 characters.' });
    try {
      const result = await database().query(
        "INSERT INTO public.linktree_links(profile_id,title,url,icon,sort_order,category,description,is_pinned) " +
        "SELECT p.id,$2,$3,$4,(SELECT COALESCE(MAX(l2.sort_order),0)+1 FROM public.linktree_links l2 WHERE l2.profile_id=p.id),$5,$6,$7 " +
        "FROM public.linktree_profiles p WHERE p.auth_user_id=$1 " +
        "RETURNING id,title,url,icon,sort_order,is_active,category,description,is_pinned,section_id",
        [req.timaUserId, title, url, icon, category, description, body.is_pinned === true]
      );
      if (!result.rowCount) return res.status(409).json({ error: 'Create your Clipora profile in Link Studio before adding links.' });
      return res.status(201).json({ link: result.rows[0] });
    } catch (error) {
      console.error('Clipora TIMA link creation:', error.message);
      return res.status(503).json({ error: 'Could not add this Clipora link.' });
    }
  });

  router.delete('/links/:id', requireScope('links:write'), async (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isSafeInteger(id) || id < 1) return res.status(400).json({ error: 'Invalid Clipora link ID.' });
    try {
      const result = await database().query(
        "DELETE FROM public.linktree_links l USING public.linktree_profiles p " +
        "WHERE l.profile_id=p.id AND p.auth_user_id=$1 AND l.id=$2 RETURNING l.id",
        [req.timaUserId, id]
      );
      if (!result.rowCount) return res.status(404).json({ error: 'That Clipora link was not found in your account.' });
      return res.json({ ok: true });
    } catch (error) {
      console.error('Clipora TIMA link deletion:', error.message);
      return res.status(503).json({ error: 'Could not delete this Clipora link.' });
    }
  });

  router.get('/sections', requireScope('sections:read'), async (req, res) => {
    try {
      const result = await database().query(
        "SELECT s.id,s.title,s.sort_order FROM public.linktree_sections s " +
        "JOIN public.linktree_profiles p ON p.id=s.profile_id " +
        "WHERE p.auth_user_id=$1 ORDER BY s.sort_order,s.id",
        [req.timaUserId]
      );
      return res.json({ sections: result.rows });
    } catch (error) {
      console.error('Clipora TIMA sections read:', error.message);
      return res.status(503).json({ error: 'Could not load Clipora sections.' });
    }
  });

  router.post('/sections', requireScope('sections:write'), async (req, res) => {
    const title = String(req.body && req.body.title || '').trim();
    if (!title || title.length > 60) return res.status(400).json({ error: 'Section title must contain 1–60 characters.' });
    try {
      const result = await database().query(
        "INSERT INTO public.linktree_sections(profile_id,title,sort_order) " +
        "SELECT p.id,$2,(SELECT COALESCE(MAX(s2.sort_order),0)+1 FROM public.linktree_sections s2 WHERE s2.profile_id=p.id) " +
        "FROM public.linktree_profiles p WHERE p.auth_user_id=$1 RETURNING id,title,sort_order",
        [req.timaUserId, title]
      );
      if (!result.rowCount) return res.status(409).json({ error: 'Create your Clipora profile in Link Studio before adding sections.' });
      return res.status(201).json({ section: result.rows[0] });
    } catch (error) {
      console.error('Clipora TIMA section creation:', error.message);
      return res.status(503).json({ error: 'Could not create this Clipora section.' });
    }
  });

  router.delete('/sections/:id', requireScope('sections:write'), async (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isSafeInteger(id) || id < 1) return res.status(400).json({ error: 'Invalid Clipora section ID.' });
    try {
      const result = await database().query(
        "DELETE FROM public.linktree_sections s USING public.linktree_profiles p " +
        "WHERE s.profile_id=p.id AND p.auth_user_id=$1 AND s.id=$2 RETURNING s.id",
        [req.timaUserId, id]
      );
      if (!result.rowCount) return res.status(404).json({ error: 'That Clipora section was not found in your account.' });
      return res.json({ ok: true });
    } catch (error) {
      console.error('Clipora TIMA section deletion:', error.message);
      return res.status(503).json({ error: 'Could not delete this Clipora section.' });
    }
  });

  router.get('/analytics', requireScope('analytics:read'), async (req, res) => {
    const days = Math.max(1, Math.min(90, Number(req.query.days) || 30));
    try {
      const series = await database().query(
        "SELECT event_type,COUNT(*)::int AS events,COUNT(DISTINCT visitor_hash)::int AS unique_visitors," +
        "date_trunc('day',created_at)::date AS day FROM public.linktree_analytics_events " +
        "WHERE profile_id=(SELECT id FROM public.linktree_profiles WHERE auth_user_id=$1) " +
        "AND created_at>=NOW()-($2::text||' days')::interval GROUP BY event_type,day ORDER BY day",
        [req.timaUserId, String(days)]
      );
      const topLinks = await database().query(
        "SELECT l.id,l.title,COUNT(e.id)::int AS clicks FROM public.linktree_links l " +
        "JOIN public.linktree_profiles p ON p.id=l.profile_id " +
        "LEFT JOIN public.linktree_analytics_events e ON e.link_id=l.id AND e.event_type='link_click' " +
        "AND e.created_at>=NOW()-($2::text||' days')::interval " +
        "WHERE p.auth_user_id=$1 AND l.is_active=TRUE GROUP BY l.id ORDER BY clicks DESC,l.sort_order",
        [req.timaUserId, String(days)]
      );
      return res.json({ days, series: series.rows, top_links: topLinks.rows });
    } catch (error) {
      console.error('Clipora TIMA analytics:', error.message);
      return res.status(503).json({ error: 'Could not load Clipora analytics.' });
    }
  });

  return router;
}

module.exports = {
  createTimaIntegrationRouter,
  _testing: { sha256, hashToken, stateSignature, verifyState, getScopes }
};
