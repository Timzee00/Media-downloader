from pathlib import Path

# Final live-fix patch: runs after every other Docker patch so it transforms
# the actual deployed server.js / index.html, not just the source templates.
server = Path('server.js')
s = server.read_text(encoding='utf-8')

if 'cliporaUnsupportedReason' not in s:
    helper = r'''
// ---------- Clipora live fixes: fast unsupported check ----------
function cliporaUnsupportedReason(rawUrl) {
  let parsed;
  try { parsed = new URL(rawUrl); } catch { return 'That does not look like a valid link. Paste the full link to the video or audio post.'; }
  const host = parsed.hostname.toLowerCase().replace(/^www\./, '');
  const drmHosts = ['netflix.com','hulu.com','disneyplus.com','primevideo.com','tv.apple.com','max.com','hbomax.com','paramountplus.com','peacocktv.com','showmax.com'];
  if (drmHosts.some(h => host === h || host.endsWith('.' + h))) {
    return 'That streaming service protects its videos, so Clipora cannot download from it. Try a public post link from a supported platform instead.';
  }
  if (host === 'open.spotify.com' || host === 'spotify.com') {
    return 'Spotify tracks are not directly downloadable through Clipora. Use Spotify playback or its official offline features.';
  }
  const ext = (parsed.pathname.match(/\.([a-z0-9]{2,5})$/i) || [])[1]?.toLowerCase();
  if (ext && ['pdf','zip','rar','7z','exe','dmg','apk','docx','xlsx','pptx','txt','csv'].includes(ext)) {
    return 'That link points to a document or file, not downloadable media. Paste a link to a video or audio post instead.';
  }
  const platform = typeof providerRouter !== 'undefined' ? providerRouter.classifyPlatform(rawUrl) : 'generic';
  if (platform === 'generic' && (parsed.pathname === '/' || parsed.pathname === '')) {
    return 'That looks like a website homepage, not a media post. Open the video or audio post and copy its direct link.';
  }
  return null;
}
function cliporaIsUnsupportedError(message) {
  return /unsupported url|no suitable extractor|unsupported site/i.test(String(message || ''));
}

'''
    marker = "// ---------- Metadata ----------"
    if marker not in s:
        raise SystemExit('metadata marker not found')
    s = s.replace(marker, helper + marker, 1)

    # /api/info: fast check before any extractor work
    old = """  if (!url || !(await isSafeUrl(url))) {
    return res.status(400).json({ error: 'A valid, public http(s) URL is required.' });
  }

  if (providerRouter.classifyPlatform(url) === 'spotify') {
    return res.status(422).json({ error: 'Spotify tracks are not directly downloadable through this service. Use Spotify playback or its official offline features.' });
  }"""
    new = """  const unsupportedReason = url ? cliporaUnsupportedReason(url) : null;
  if (unsupportedReason) {
    return res.status(422).json({ error: unsupportedReason, code: 'UNSUPPORTED_LINK' });
  }
  if (!url || !(await isSafeUrl(url))) {
    return res.status(400).json({ error: 'Paste a valid public link to a video or audio post.' });
  }"""
    if old not in s:
        raise SystemExit('info spotify anchor not found')
    s = s.replace(old, new, 1)

    # /api/info: extractor says unsupported -> friendly 422, not generic success
    old2 = """      return res.json({
        title: 'Media from ' + safeHost(url),"""
    new2 = """      if (cliporaIsUnsupportedError(primaryError.message)) {
        return res.status(422).json({ error: 'Clipora could not find downloadable media at that link. Check it opens a public video or audio post, then try again.', code: 'UNSUPPORTED_LINK' });
      }
      return res.json({
        title: 'Media from ' + safeHost(url),"""
    if old2 not in s:
        raise SystemExit('info fallback anchor not found')
    s = s.replace(old2, new2, 1)

    # /api/download: reject unsupported before creating a job / showing progress
    old3 = """  if (!url || !(await isSafeUrl(url))) return res.status(400).json({ error: 'A valid, public http(s) URL is required.' });
  if (!['video', 'audio'].includes(type)) return res.status(400).json({ error: "type must be 'video' or 'audio'." });"""
    new3 = """  const unsupportedReason = url ? cliporaUnsupportedReason(url) : null;
  if (unsupportedReason) return res.status(422).json({ error: unsupportedReason, code: 'UNSUPPORTED_LINK' });
  if (!url || !(await isSafeUrl(url))) return res.status(400).json({ error: 'Paste a valid public link to a video or audio post.' });
  if (!['video', 'audio'].includes(type)) return res.status(400).json({ error: "Choose Video or Sound only (MP3)." });"""
    if old3 not in s:
        raise SystemExit('download anchor not found')
    s = s.replace(old3, new3, 1)

if "app.get('/favicon.ico'" not in s:
    routes = r'''
// ---------- Clipora live fixes: favicon.ico + branded 404 ----------
app.get('/favicon.ico', (req, res) => {
  res.type('image/svg+xml');
  res.set('Cache-Control', 'public, max-age=86400');
  res.sendFile(path.join(__dirname, 'public', 'favicon.svg'));
});
app.use((req, res) => {
  if (req.path.startsWith('/api/') || req.path.startsWith('/files/')) {
    return res.status(404).json({ error: 'Not found.' });
  }
  res.status(404).type('html').send(`<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Clipora — Page not found</title>
<link rel="icon" type="image/svg+xml" href="/favicon.svg?v=2">
<style>body{margin:0;min-height:100svh;display:grid;place-items:center;background:#07111f;color:#edf5ff;font:15px Inter,system-ui,sans-serif;text-align:center;padding:24px}main{max-width:520px}img{width:76px;height:76px;border-radius:20px;object-fit:cover;object-position:center 32%}h1{font-size:34px;letter-spacing:-.04em;margin:18px 0 8px}p{color:#9eb0c7;line-height:1.65}nav{display:flex;gap:8px;justify-content:center;flex-wrap:wrap;margin-top:22px}nav a{color:#071522;background:linear-gradient(120deg,#67e8f9,#c4b5fd);text-decoration:none;font-weight:800;padding:11px 16px;border-radius:999px}nav a.secondary{color:#edf5ff;background:rgba(255,255,255,.08)}</style>
</head><body><main><img src="/logo.svg?v=2" alt="Clipora logo"><h1>This page wandered off.</h1>
<p>The link may be old or mistyped. Head back to Clipora and keep creating.</p>
<nav aria-label="Main navigation"><a href="/">Media Download</a><a class="secondary" href="/linktree">Link Studio</a><a class="secondary" href="/plans">Plans</a><a class="secondary" href="/business">Business</a><a class="secondary" href="/about">About</a></nav>
</main></body></html>`);
});

'''
    marker = "const PORT = Number(process.env.PORT || 3000);"
    if marker not in s:
        raise SystemExit('PORT marker not found')
    s = s.replace(marker, routes + marker, 1)

server.write_text(s, encoding='utf-8')

# ---------- index.html: show friendly unsupported error fast, honest progress ----------
index = Path('public/index.html')
h = index.read_text(encoding='utf-8')

# Info check: surface 422 unsupported instead of silently ignoring failure
old = """      const res=await fetch('/api/info',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({url})});
      if(!res.ok)return;"""
new = """      const res=await fetch('/api/info',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({url})});
      if(!res.ok){const err=await res.json().catch(()=>({}));if(err.code==='UNSUPPORTED_LINK'||res.status===422){detectedBox.textContent=err.error||'That link is not supported yet. Try a public video or audio post link.';detectedBox.classList.remove('hidden');}return;}"""
if old in h:
    h = h.replace(old, new, 1)
elif 'UNSUPPORTED_LINK' not in h:
    raise SystemExit('index info anchor not found')

# Download start failure: friendly message, no fake progress left running
old2 = "const startData=await startRes.json(); if(!startRes.ok)throw new Error(startData.error||'Failed to start.');"
new2 = "const startData=await startRes.json().catch(()=>({})); if(!startRes.ok)throw new Error(startData.error||'Clipora could not start that download. Check the link and try again.');"
if old2 in h:
    h = h.replace(old2, new2, 1)

index.write_text(h, encoding='utf-8')
print('Clipora live fixes patch applied')
