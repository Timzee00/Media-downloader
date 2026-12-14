'use strict';
const fs = require('node:fs');
const path = require('node:path');
let s = fs.readFileSync('server.js', 'utf8');
function patch(oldText, newText, label) {
  if (!s.includes(oldText)) throw new Error(`Reliability build integration changed: ${label}`);
  s = s.replace(oldText, newText);
}
patch("const { v4: uuidv4 } = require('uuid');", "const { v4: uuidv4 } = require('uuid');\nconst reliability = require('./reliability-core');\nconst urlRecovery = require('./url-recovery');", 'imports');

const safeCors = `
const downloaderOrigins = new Set(String(process.env.CORS_ALLOWED_ORIGINS || '').split(',').map(v => v.trim()).filter(Boolean));
app.disable('x-powered-by');
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  if (req.path.startsWith('/api/') || req.path.startsWith('/files/')) res.setHeader('Cache-Control', 'private, no-store');
  next();
});
app.use(cors({ origin(origin, cb) { cb(null, !origin || downloaderOrigins.has(origin)); }, credentials: true }));
`;
if (s.includes('app.use(cors());')) s = s.replace('app.use(cors());', safeCors);

if (s.includes('function runYtDlp(args) {')) {
  patch('function runYtDlp(args) {', 'function runYtDlp(args, extra = {}) {', 'downloader entrypoint');
} else if (!s.includes('function runYtDlp(args, options = {}) {')) {
  throw new Error('Reliability build integration changed: downloader entrypoint');
}
if (s.includes('meta: { urlHost: safeHost(url), operation },')) {
  patch('meta: { urlHost: safeHost(url), operation },', 'meta: { urlHost: safeHost(url), operation, ...extra },', 'engine metadata');
} else if (!s.includes('meta: { urlHost: safeHost(url), operation, ...options },')) {
  throw new Error('Reliability build integration changed: engine metadata');
}
patch("  return runExternalEngine('you-get', ['-o', DOWNLOAD_DIR, '-O', destinationPrefix, url], {",
  "  return runExternalEngine('you-get', ['-o', DOWNLOAD_DIR, '-O', reliability.fallbackOutputName(destinationPrefix), url], {", 'You-Get output');
patch('DOWNLOADER_ENGINE_TIMEOUT_MS || 180000','DOWNLOADER_ENGINE_TIMEOUT_MS || 900000','engine timeout');

const engineRecorder = `
    let progressBuffer = '';
    let lastProgressUpdate = 0;
    function trackProgress(chunk) {
      if (command !== 'yt-dlp' || !meta.jobId) return;
      progressBuffer = (progressBuffer + chunk.toString()).slice(-12000);
      const lines = progressBuffer.split(/[\\r\\n]+/);
      progressBuffer = lines.pop() || '';
      for (const line of lines) {
        const progress = reliability.parseProgress(line);
        if (!progress) continue;
        const now = Date.now();
        if (now - lastProgressUpdate < 1250 && progress.percent !== 100) continue;
        lastProgressUpdate = now;
        withJobs(jobs => {
          const job = jobs.find(item => item.id === meta.jobId);
          if (!job || job.status !== 'processing' || job.stage !== 'download') return;
          job.transfer = progress;
          if (progress.percent !== null) job.progress = Math.min(79, 35 + Math.round(progress.percent * 0.44));
          job.stageMessage = progress.percent === null ? 'Downloading media...' : 'Downloading media: ' + progress.percent + '% of source bytes.';
        }).catch(e => console.warn('[progress]', e.message));
      }
    }
`;
patch('    let finished = false;', '    let finished = false;' + engineRecorder, 'progress streaming');
patch("    proc.stdout.on('data', data => { stdout += data.toString(); });",
      "    proc.stdout.on('data', data => { stdout = (stdout + data.toString()).slice(-1500000); trackProgress(data); });", 'stdout processing');
patch("    proc.stderr.on('data', data => { stderr += data.toString(); });",
      "    proc.stderr.on('data', data => { stderr = (stderr + data.toString()).slice(-1500000); trackProgress(data); });", 'stderr processing');

async function newProcessJob(id) {
  const job = getJob(id); if (!job) return;
  if (providerRouter.classifyPlatform(job.url) === 'spotify') {
    throw new Error('Spotify does not provide an authorized downloadable audio file through this tool. Use Spotify playback or its official offline feature.');
  }
  const urlResolution = await urlRecovery.resolveTikTokShareUrl(job.url, { validateUrl: isSafeUrl });
  if (urlResolution.status === 'resolved') {
    diagLog('tiktok_shortlink_resolved', { jobId:id, providerPlatform:'tiktok' });
    job.url = urlResolution.url;
  } else if (urlResolution.status === 'homepage') {
    diagLog('tiktok_shortlink_homepage', { jobId:id, providerPlatform:'tiktok' });
  }
  await updateJobStage(id, 'validate', 10, 'Checking the link and available formats.');
  let photo = null;
  if (isTikTokHost(new URL(job.url).hostname)) {
    await updateJobStage(id, 'resolve', 18, 'Checking TikTok slideshow information.');
    photo = await tryResolveTikTokPhoto(job.url);
  }
  if (photo) {
    const result = job.type === 'audio'
      ? await downloadJobQueue.add(() => processTikTokPhotoAudioJob(job, id, photo), { urlHost: safeHost(job.url), operation: 'photo-audio', providerPlatform: 'tiktok' })
      : await downloadJobQueue.add(() => processTikTokPhotoJob(job, id, photo), { urlHost: safeHost(job.url), operation: 'photo-download', providerPlatform: 'tiktok' });
    const updated = getJob(id);
    Object.assign(updated, result, { status: 'done', type: job.type === 'audio' ? 'audio' : 'photo', stage: 'done', progress: 100, stageMessage: 'File is ready to save.' });
    await upsertJob(updated);
    return;
  }
  await updateJobStage(id, 'read_info', 25, 'Reading the media information.');
  let info = {};
  try {
    const { stdout } = await runYtDlp(['-j', '--no-playlist', job.url]);
    info = JSON.parse(stdout.trim().split('\n')[0]);
  } catch (error) { diagLog('metadata_optional_failure', { jobId: id, host: safeHost(job.url), detail: compactDetail(error.message, 260) }); }
  await updateJobStage(id, 'download', 35, 'Downloading media from its public source.');
  const outputTemplate = path.join(DOWNLOAD_DIR, `${id}.%(ext)s`);
  const args = job.type === 'audio'
    ? ['-x', '--audio-format', 'mp3', '--audio-quality', '0', '--no-playlist', ...reliability.progressArgs(), '-o', outputTemplate, job.url]
    : ['-f', QUALITY_FORMATS[job.quality] || QUALITY_FORMATS.best, '--merge-output-format', 'mp4', '--no-playlist', ...reliability.progressArgs(), '-o', outputTemplate, job.url];
  let engineResult;
  let alternativeProvider = null;
  try {
    engineResult = await downloadJobQueue.add(() => runYtDlp(args, { jobId: id }), {
      urlHost: safeHost(job.url), operation: 'download', providerPlatform: providerRouter.classifyPlatform(job.url)
    });
  } catch (primaryError) {
    // Explicit opt-in only: outside services can see submitted media links.
    if (job.type !== 'video') throw primaryError;
    // Route Pinterest video-pins to the existing gallery-dl engine on extractor failure.
    // The file must still pass FFprobe validation before completion.
    if (providerRouter.classifyPlatform(job.url) === 'pinterest') {
      try {
        await downloadJobQueue.add(
          () => runExternalEngine('gallery-dl',
            ['--no-input', '-D', DOWNLOAD_DIR, '-f', id + '.{extension}',
             '-o', 'extractor.pinterest.videos=true', '--range', '1-10',
             '--filter', "extension in ('mp4','webm','mov','m4v')", job.url],
            {urlHost:safeHost(job.url),operation:'download',providerPlatform:'pinterest',fallback:true,jobId:id}),
          {urlHost:safeHost(job.url),operation:'gallery-fallback',providerPlatform:'pinterest'}
        );
        alternativeProvider = 'gallery-dl';
      } catch (error) {
        diagLog('gallery_dl_failed', {jobId:id,providerPlatform:'pinterest',detail:compactDetail(error.message,300)});
      }
    }
    if (!alternativeProvider && process.env.CURIOUSAPI_ENABLED === 'true') {
      try {
        await downloadJobQueue.add(() => downloadCuriousApiProvider(job, info), { operation: 'external-fallback', providerPlatform: 'curiousapi' });
        alternativeProvider = 'curiousapi';
      } catch (error) { diagLog('curiousapi_failed', { jobId:id, detail:compactDetail(error.message,300) }); }
    }
    if (!alternativeProvider && providerRouter.classifyPlatform(job.url) === 'youtube' && process.env.VIDKRAKEN_ENABLED === 'true' && process.env.VIDKRAKEN_API_KEY) {
      try {
        await downloadJobQueue.add(() => downloadVidKrakenProvider(job, info), { operation: 'external-fallback', providerPlatform: 'vidkraken' });
        alternativeProvider = 'vidkraken';
      } catch (error) { diagLog('vidkraken_failed', { jobId:id, detail:compactDetail(error.message,300) }); }
    }
    if (!alternativeProvider) {
      if (urlResolution.status === 'homepage') {
        throw new Error('TikTok redirected this share link to its homepage rather than a video. Open the post and copy its full video URL, or try a fresh share link.');
      }
      throw primaryError;
    }
    engineResult = { stdout:'' };
  }
  await updateJobStage(id, 'process', 83, job.type === 'audio' ? 'Verifying and converting the audio file.' : 'Verifying the video file.');
  const outputs = String(engineResult.stdout || '').split(/[\r\n]/).map(line => line.trim()).filter(Boolean);
  const printedPath = outputs.reverse().find(line => line.startsWith(DOWNLOAD_DIR + path.sep)) || null;
  let file;
  try {
    file = await reliability.finalizeMedia({ dir: DOWNLOAD_DIR, id, type: job.type, printedPath, maxBytes: MAX_DOWNLOAD_BYTES });
  } catch (error) {
    diagLog('invalid_output', { jobId: id, code: error.code || 'MEDIA_INVALID', artifacts: error.artifacts || [], detail: compactDetail(error.message, 300) });
    if (providerRouter.classifyPlatform(job.url) === 'audiomack' &&
        ['INVALID_PROVIDER_MEDIA', 'NO_MEDIA_OUTPUT'].includes(error.code)) {
      const unavailable = new Error('Audiomack did not return a playable downloadable file through the available providers. Use the official Audiomack app for supported offline listening, or try media you have permission to save from another supported source.');
      unavailable.code = 'AUDIOMACK_PROVIDER_UNAVAILABLE';
      throw unavailable;
    }
    throw error;
  }
  await updateJobStage(id, 'finalize', 96, 'Checking the completed file and preparing your download.');
  const updated = getJob(id);
  Object.assign(updated, {
    status: 'done', stage: 'done', progress: 100, stageMessage: 'File is ready to save.',
    title: info.title || 'Downloaded media', thumbnail: info.thumbnail || null,
    uploader: info.uploader || null, duration: info.duration || file.duration || null,
    sourcePlatform: info.extractor || providerRouter.classifyPlatform(job.url),
    filePath: file.filePath, fileSize: file.fileSize,
    provider: alternativeProvider || 'yt-dlp / you-get'
  });
  await upsertJob(updated);
}
const start = s.indexOf('async function processJob(id) {');
const end = s.indexOf('\n// ---------- Job/history ----------', start);
if (start < 0 || end < 0) throw new Error('Could not locate the complete job handler.');
s = s.slice(0, start) + newProcessJob.toString().replace('async function newProcessJob','async function processJob') + '\n' + s.slice(end);
s = s.replace('gallery-dl (installed; reserved for future gallery/image routing)', 'gallery-dl (Pinterest video fallback)');
fs.writeFileSync('server.js', s, 'utf8');

const h = 'public/index.html';
let html = fs.readFileSync(h, 'utf8');
if (!html.includes('id="transferStats"')) {
  function htmlPatch(oldText, newText, label) {
    if (!html.includes(oldText)) throw new Error(`Missing browser integration: ${label}`);
    html = html.replace(oldText, newText);
  }
  htmlPatch('<div class="progress-track">',
    '<div id="transferStats" class="transfer-stats" role="status" aria-live="off">Waiting for transfer metrics...</div>\n      <div class="progress-track">', 'transfer display');
  htmlPatch('<style>', `<style>
  .transfer-stats { margin: 12px 16px 15px; padding: 10px 12px; font-variant-numeric: tabular-nums; border-radius: 8px; background: rgba(14,165,233,.08); color: var(--text); font-size: 12px; line-height: 1.6; overflow-wrap: anywhere; }
  button, select, input, a { min-height: 42px; }
  :focus-visible { outline: 2px solid #22d3ee; outline-offset: 3px; }
  @media (prefers-reduced-motion:reduce) { *, *::before, *::after { animation-duration: .01ms !important; transition-duration: .01ms !important; } }
`, 'accessible styling');
  const metricUI = `
function formatTransferBytes(bytes){if(bytes==null||!Number.isFinite(Number(bytes)))return '—';const b=Number(bytes);return b>=1048576?(b/1048576).toFixed(1)+' MB':b>=1024?(b/1024).toFixed(1)+' KB':b+' B';}
function updateTransferStats(job){
  const el=document.getElementById('transferStats');if(!el)return;
  const t=job.transfer;
  if(job.status==='done'){el.textContent='Verified file · '+formatTransferBytes(job.fileSize);return;}
  if(job.status==='failed'){el.textContent='The file was not completed. No misleading 100% status is shown.';return;}
  if(!t){el.textContent='Waiting for actual transfer metrics...';return;}
  const amount=formatTransferBytes(t.downloadedBytes)+' / '+formatTransferBytes(t.totalBytes);
  const speed=t.speedBytesPerSec==null?'speed unknown':formatTransferBytes(t.speedBytesPerSec)+'/s';
  const eta=t.etaSeconds==null?'ETA unknown':'ETA '+Math.ceil(t.etaSeconds)+'s';
  el.textContent=amount+' · '+speed+' · '+eta;
}
`;
  htmlPatch('function syncProgress(job,isPhoto){', metricUI + 'function syncProgress(job,isPhoto){\n  updateTransferStats(job);', 'progress page');

  // Progressive enhancement: no third-party CSS or JavaScript dependencies.
  const polish = `
  :root { --bg:#060a18; --card:#101a2e; --accent:#22d3ee; --text:#f1f5f9; --muted:#a2afc3; --border:#31405a; }
  body { min-height:100vh; background:radial-gradient(ellipse 75% 35% at 50% 0%,rgba(6,182,212,.17),transparent),radial-gradient(ellipse 55% 35% at 110% 55%,rgba(99,102,241,.11),transparent),var(--bg); }
  header { background:rgba(6,10,24,.86); backdrop-filter:blur(15px); -webkit-backdrop-filter:blur(15px); position:relative; z-index:4; min-height:70px; }
  header h1 { font-size:clamp(16px,3.7vw,20px); letter-spacing:-.03em; }
  main { max-width:760px; padding:34px 18px 55px; }
  .hero-intro { text-align:center; margin-bottom:28px; }
  .hero-intro h2 { font-size:clamp(28px,6vw,43px); letter-spacing:-.045em; line-height:1.12; margin:12px 0; }
  .hero-intro p { color:var(--muted); line-height:1.6; max-width:450px; margin:0 auto; font-size:14px; }
  .eyebrow { display:inline-block; border:1px solid #2e435d; border-radius:99px; color:var(--accent); background:rgba(34,211,238,.06); font-size:11px; letter-spacing:.15em; padding:8px 13px; font-weight:800; }
  .card { background:linear-gradient(145deg,rgba(21,36,60,.96),rgba(11,20,39,.97)); border-radius:22px; padding:clamp(18px,4vw,34px); box-shadow:0 20px 55px rgba(0,0,0,.24); }
  .link-label { display:block; font-weight:700; font-size:13px; margin-bottom:10px; }
  .link-entry { display:flex; gap:8px; min-width:0; }
  .link-entry input { flex:1; min-width:0; }
  .paste-link { padding:0 15px; border:1px solid #33506a; border-radius:9px; color:var(--accent); background:#10263a; cursor:pointer; font-weight:700; }
  input[type=text],input[type=password],select { background:#090f23; border-color:#35435e; min-height:52px; font-size:14px; }
  button.primary { min-height:54px; border-radius:12px; background:linear-gradient(95deg,#06b6d4,#22d3ee); font-size:16px; box-shadow:0 12px 26px rgba(8,145,178,.20); }
  #resultBox a { min-height:48px; padding:13px 18px; border:1px solid #2b8a4d; border-radius:11px; font-weight:800; }
  .progress-panel { border-radius:17px; background:#0a1429; }
  .progress-head { padding:19px; } .progress-title { font-size:16px; } .progress-detail { font-size:12px; line-height:1.4; }
  .stage-name { font-size:13px; } .stage-detail { font-size:11px; line-height:1.4; }
  .stage { min-height:59px; }
  .history-panel { width:min(390px,94vw); right:min(-390px,-94vw); background:#0b162a; box-shadow:-12px 0 40px rgba(0,0,0,.3); }
  .history-backdrop { position:fixed; inset:0; border:0; background:rgba(0,0,0,.58); z-index:999; cursor:pointer; }
  .history-panel.open { right:0; }
  .site-footer { line-height:1.7; padding-bottom:42px; }
  @media(max-width:520px) { header{padding:16px 14px;} header h1{max-width:48vw;} .top-links{margin-right:92px;} main{padding:28px 14px 46px;} .card{padding:19px;} .hero-intro{margin-bottom:24px;} .link-entry{gap:6px;} .paste-link{padding:0 11px;} }
  `;
  html = html.replace('</style>', polish + '</style>');
  html = html.replace('<main><div class="card">', '<main><section class="hero-intro"><div class="eyebrow">MEDIA STUDIO · TIMZEE CORP</div><h2>Save your media, simply.</h2><p>Paste a public media link, select your format, and save verified results directly to your device.</p></section><div class="card">');
  html = html.replace(/(<input type="text" id="urlInput"[^>]*\/?>)/, '<label class="link-label" for="urlInput">Media link</label><div class="link-entry">$1<button type="button" class="paste-link" id="pasteLink">Paste</button></div>');
  html = html.replace('<div class="history-panel"', '<button type="button" id="historyBackdrop" class="history-backdrop hidden" aria-label="Close download history"></button><div class="history-panel"');
  const extraJS = `
const pasteLinkButton=document.getElementById('pasteLink');
if(pasteLinkButton)pasteLinkButton.addEventListener('click',async()=>{
 try {
  if(!navigator.clipboard?.readText)throw new Error('Clipboard permission not available');
  const value=(await navigator.clipboard.readText()).trim();
  if(!value)throw new Error('Clipboard is empty');
  document.getElementById('urlInput').value=value;
  document.getElementById('urlInput').dispatchEvent(new Event('input',{bubbles:true}));
 } catch(error) { document.getElementById('statusBox').textContent='Could not paste automatically. Touch and hold the link field to paste manually.'; }
});
const historyBackdrop=document.getElementById('historyBackdrop');
if(historyBackdrop){
 const showHistoryBackdrop=()=>historyBackdrop.classList.remove('hidden');
 const hideHistoryBackdrop=()=>historyBackdrop.classList.add('hidden');
 document.getElementById('openHistory').addEventListener('click',showHistoryBackdrop);
 document.getElementById('closeHistory').addEventListener('click',hideHistoryBackdrop);
 historyBackdrop.addEventListener('click',()=>{document.getElementById('historyPanel').classList.remove('open');hideHistoryBackdrop();});
 document.addEventListener('keydown',event=>{if(event.key==='Escape'){document.getElementById('historyPanel').classList.remove('open');hideHistoryBackdrop();}});
}
`;
  if(!html.includes('const pasteLinkButton=')) html=html.replace('\ncheckAuth();\n','\ncheckAuth();\n'+extraJS);

  // Keep History inside the visible header; previous fixed top:16px was above
  // the Android browser viewport. The old brand patch also inserted a duplicate footer.
  const headerOld = '<header><h1>Media Downloader</h1><nav class="top-links" aria-label="Main navigation"><a href="/about">About</a></nav></header>';
  const headerNew = '<header><h1>Media Downloader</h1><nav class="top-links" aria-label="Main navigation"><a href="/about">About</a><button class="history-toggle" id="openHistory" type="button" aria-controls="historyPanel">History</button></nav></header>';
  const legacyHistoryButton = '<button class="history-toggle" id="openHistory">History</button>';
  if (html.includes(headerOld) && html.includes(legacyHistoryButton)) {
    html = html.replace(headerOld, headerNew);
    html = html.replace(legacyHistoryButton, '');
  } else if (html.includes('<header class="site-header">') && html.includes('id="openHistory"')) {
    // Preserve the newer Timzee Tools mode switch and place History beside About.
    if (html.includes(legacyHistoryButton)) {
      html = html.replace('</a></header>', '</a><button class="history-toggle" id="openHistory" type="button" aria-controls="historyPanel">History</button></header>');
      html = html.replace(legacyHistoryButton, '');
    }
  } else {
    throw new Error('Browser header changed: cannot safely move the history control');
  }
  // Remove only the redundant injected footer; preserve the primary site footer.
  html = html.replace(/<footer class="brand-footer"[^>]*>[\s\S]*?<\/footer>/g, '');
  html = html.replace('</style>', '.top-links{margin-right:0;gap:8px}.history-toggle{position:static;top:auto;right:auto;padding:8px 12px;flex-shrink:0}.top-links a{flex-shrink:0}@media(max-width:520px){.top-links{margin-right:0}header h1{max-width:none}} </style>');
  // The existing stage sync marks the true failure stage. finishProgress must
  // not also mark stage one as failed when no step is active.
  const finishOld = "else {const active=stages.find(s=>s.classList.contains('active'))||stages[0];stages.forEach(s=>s.classList.remove('active'));if(active)active.classList.add('failed');";
  const finishNew = "else {const active=stages.find(s=>s.classList.contains('failed'))||stages.find(s=>s.classList.contains('active'))||stages[0];stages.forEach(s=>s.classList.remove('active','failed'));if(active)active.classList.add('failed');";
  if (!html.includes(finishOld)) throw new Error('Browser failure-stage handling changed');
  html = html.replace(finishOld, finishNew);
  const failedOld = "statusBox.textContent=\`Failed: \${job.error||'Unknown error'}\`;btn.disabled=false;";
  const failedNew = "statusBox.textContent=\`Failed: \${job.error||'Unknown error'}\`;if((job.error||'').includes('Audiomack did not return')){resultBox.innerHTML='<p class=\"source-help\">Audiomack offline listening is available through its official app. <a target=\"_blank\" rel=\"noopener noreferrer\" href=\"https://audiomack.zendesk.com/hc/en-us/articles/360013834432-How-do-you-download-music-on-Audiomack\">See Audiomack download options</a></p>';}btn.disabled=false;";
  if (!html.includes(failedOld)) throw new Error('Browser failure message handler changed');
  html = html.replace(failedOld, failedNew);
  html = html.replace('</style>', '.source-help{margin:12px 0;font-size:13px;color:var(--muted);line-height:1.55}.source-help a{display:inline;color:var(--accent);padding:0;background:transparent;min-height:auto;text-decoration:underline} </style>');

  fs.writeFileSync(h, html, 'utf8');
}
console.log('Reliability core integrated; generated server and UI patched.');
