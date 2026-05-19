const GiB = 1024 ** 3;
const MiB = 1024 ** 2;

function formatBytes(bytes, decimals = 1) {
  if (!bytes || bytes <= 0) return '0 B';
  if (bytes >= 1e12) return (bytes / 1e12).toFixed(decimals) + ' TB';
  if (bytes >= 1e9)  return (bytes / 1e9).toFixed(decimals) + ' GB';
  if (bytes >= 1e6)  return (bytes / 1e6).toFixed(decimals) + ' MB';
  return bytes + ' B';
}
function formatGiB(bytes, decimals = 1) {
  if (!bytes || bytes <= 0) return '0 GB';
  if (bytes >= GiB) return (bytes / GiB).toFixed(decimals) + ' GB';
  if (bytes >= MiB) return (bytes / MiB).toFixed(decimals) + ' MB';
  return bytes + ' B';
}
function formatRamSlot(bytes) {
  if (!bytes || bytes <= 0) return '—';
  return Math.round(bytes / GiB) + ' GB';
}
function progressClass(pct) {
  if (pct >= 85) return 'danger';
  if (pct >= 60) return 'warn';
  return '';
}
function makeProgressBar(pct, label = 'Usage') {
  const cls = progressClass(pct);
  return `
    <div class="progress-wrap">
      <div class="progress-label"><span>${label}</span><span>${pct}%</span></div>
      <div class="progress-bar"><div class="progress-fill ${cls}" style="width:${Math.min(pct,100)}%"></div></div>
    </div>`;
}
function infoRow(label, value) {
  return `<div class="info-row"><span class="info-label">${label}</span><span class="info-value">${value}</span></div>`;
}
function flashCard(id) {
  const el = document.getElementById(id);
  if (!el) return;
  el.classList.remove('updated');
  void el.offsetWidth;
  el.classList.add('updated');
}

// ── Render functions ──────────────────────────────────────────────────────────

function renderCpu(cpu) {
  let tempHtml = '';
  if (cpu.temperature != null) {
    const t = cpu.temperature;
    const tColor = t >= 90 ? 'var(--red)' : t >= 70 ? 'var(--yellow)' : t >= 50 ? 'var(--orange)' : 'var(--green)';
    const tMax = cpu.temperatureMax != null ? `<span class="cpu-temp-max">max ${cpu.temperatureMax}°C</span>` : '';

    let coreChart = '';
    if (cpu.temperatureCores && cpu.temperatureCores.length > 0) {
      const peak = Math.max(...cpu.temperatureCores, 60);
      const bars = cpu.temperatureCores.map((ct, i) => {
        const h = Math.max(4, Math.round((ct / peak) * 28));
        const c = ct >= 90 ? 'var(--red)' : ct >= 70 ? 'var(--yellow)' : ct >= 50 ? 'var(--orange)' : 'var(--accent)';
        return `<div class="core-temp-bar" style="height:${h}px;background:${c}" title="Core ${i}: ${ct}°C"></div>`;
      }).join('');
      coreChart = `<div class="core-temp-chart">${bars}</div>`;
    }

    tempHtml = `
      <div class="cpu-temp-block">
        <span class="cpu-temp-label">Temperature</span>
        <span class="cpu-temp-value" style="color:${tColor}">${t}°C</span>
        ${tMax}
      </div>
      ${coreChart}`;
  }

  document.getElementById('cpu-body').innerHTML = `
    <div class="stat-bubble">
      <span class="stat-number">${cpu.currentLoad}%</span>
      <span class="stat-unit">load</span>
    </div>
    <div class="stat-sub" style="margin-bottom:10px">${cpu.manufacturer} ${cpu.brand}</div>
    ${infoRow('Base Speed', cpu.speed + ' GHz')}
    ${infoRow('Cores', `${cpu.physicalCores} Physical / ${cpu.cores} Logical`)}
    ${tempHtml}
    ${makeProgressBar(cpu.currentLoad, 'CPU Load')}
    ${infoRow('User', cpu.currentLoadUser + '%')}
    ${infoRow('System', cpu.currentLoadSystem + '%')}
  `;
  flashCard('card-cpu');
}

function renderRam(ram) {
  const slots = ram.slots || [];
  const installed = slots.filter(s => s.size > 0);
  const totalGB = Math.round(ram.total / GiB);

  const groups = {};
  for (const s of installed) {
    const gb = Math.round(s.size / GiB);
    groups[gb] = (groups[gb] || 0) + 1;
  }
  const summary = Object.entries(groups).sort((a,b)=>b[0]-a[0]).map(([gb,n])=>`${n}× ${gb} GB`).join(' + ');
  const typeSpeed = installed[0]
    ? `${installed[0].type || ''}${installed[0].clockSpeed ? ' @ ' + installed[0].clockSpeed + ' MHz' : ''}`
    : '';

  const slotRows = slots.map(s => {
    if (!s.size) return `<div class="ram-slot ram-slot-empty"><span class="ram-slot-bank">${s.bank||'—'}</span><span style="font-size:11px">Empty</span></div>`;
    const mfr = (s.manufacturer||'').replace('Samsung Electronics Inc.','Samsung').replace('Micron Technology','Micron');
    return `<div class="ram-slot">
      <span class="ram-slot-bank">${s.bank||'—'}</span>
      <span class="ram-slot-size">${formatRamSlot(s.size)}</span>
      <span class="ram-slot-detail">${mfr}${s.partNum ? ' · '+s.partNum : ''}</span>
    </div>`;
  }).join('');

  document.getElementById('ram-body').innerHTML = `
    <div class="stat-bubble">
      <span class="stat-number">${totalGB}</span>
      <span class="stat-unit">GB installed</span>
    </div>
    <div class="stat-sub" style="margin-bottom:10px">${summary}${typeSpeed ? '  ·  ' + typeSpeed : ''}</div>
    ${infoRow('Used', formatGiB(ram.used))}
    ${infoRow('Available', formatGiB(ram.available))}
    ${makeProgressBar(ram.usedPercent, 'Usage')}
    <div class="ram-slots">${slotRows}</div>
  `;
  flashCard('card-ram');
}

function renderGpu(gpus) {
  if (!gpus || gpus.length === 0) {
    document.getElementById('gpu-body').innerHTML = `<div style="color:var(--muted)">No GPU detected</div>`;
    return;
  }
  const html = gpus.map(g => {
    const vramStr = g.vram ? (g.vram >= 1024 ? (g.vram/1024).toFixed(1)+' GB' : g.vram+' MB') : 'Shared';
    const badge = (!g.vram || g.vramDynamic)
      ? `<span class="badge badge-muted">Integrated</span>`
      : `<span class="badge badge-blue">Dedicated</span>`;
    return `
      <div class="stat-bubble">
        <span class="stat-number" style="font-size:20px">${(g.vendor||'').split(' ')[0]}</span>
      </div>
      <div class="stat-sub" style="margin-bottom:12px">${g.model||'Unknown'}</div>
      ${infoRow('VRAM', vramStr)}
      ${infoRow('Type', badge)}`;
  }).join('<hr style="border:none;border-top:1px solid var(--border);margin:12px 0">');
  document.getElementById('gpu-body').innerHTML = html;
  flashCard('card-gpu');
}

function renderOs(os) {
  document.getElementById('os-body').innerHTML = `
    <div class="stat-bubble">
      <span class="stat-number" style="font-size:18px;line-height:1.2">${os.distro.replace('Microsoft ','')}</span>
    </div>
    ${infoRow('Version', os.release)}
    ${infoRow('Build', os.build || '—')}
    ${infoRow('Architecture', os.arch)}
    ${infoRow('Hostname', `<code style="font-family:'JetBrains Mono',monospace;font-size:12px;color:var(--c-os)">${os.hostname}</code>`)}
  `;
  flashCard('card-os');
}

function copyToClipboard(text, btnEl) {
  navigator.clipboard.writeText(text).then(() => {
    btnEl.textContent = 'Copied!';
    btnEl.classList.add('copied');
    setTimeout(() => { btnEl.textContent = 'Copy'; btnEl.classList.remove('copied'); }, 1800);
  });
}

function renderNetwork(net) {
  const wifiIcon = net.type === 'wireless'
    ? `<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"><path d="M5 12.55a11 11 0 0 1 14.08 0"/><path d="M1.42 9a16 16 0 0 1 21.16 0"/><path d="M8.53 16.11a6 6 0 0 1 6.95 0"/><circle cx="12" cy="20" r="1" fill="currentColor"/></svg>`
    : `<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"><rect x="2" y="8" width="20" height="8" rx="1.5"/><line x1="6" y1="12" x2="6" y2="12.01"/><line x1="10" y1="12" x2="10" y2="12.01"/></svg>`;

  document.getElementById('network-body').innerHTML = `
    <div class="net-grid">
      <div class="net-ip-card">
        <div class="net-ip-type">LAN IP</div>
        <div class="net-ip-addr">${net.lanIp}</div>
        ${net.lanIp !== 'unavailable' ? `<button class="copy-btn" onclick="copyToClipboard('${net.lanIp}',this)">Copy</button>` : ''}
      </div>
      <div class="net-ip-card">
        <div class="net-ip-type">WAN IP</div>
        <div class="net-ip-addr">${net.wanIp}</div>
        ${net.wanIp !== 'unavailable' ? `<button class="copy-btn" onclick="copyToClipboard('${net.wanIp}',this)">Copy</button>` : ''}
      </div>
    </div>
    <div class="net-iface">
      <span style="color:var(--c-net)">${wifiIcon}</span>
      <span>${net.iface || '—'}</span>
      <span class="badge badge-green" style="font-size:10px">${net.type === 'wireless' ? 'Wi-Fi' : net.type === 'wired' ? 'Ethernet' : net.type || '—'}</span>
    </div>
  `;
  flashCard('card-network');
}

function renderDisks(disks) {
  if (!disks || disks.length === 0) {
    document.getElementById('disks-body').innerHTML = `<div style="color:var(--muted)">No drives detected</div>`;
    return;
  }

  const html = `<div class="disks-grid">${disks.map(d => {
    const useP = d.usePercent || 0;
    const cls = progressClass(useP);

    // Type badge
    const iface = d.interfaceType || '';
    let typeBadge = `<span class="badge badge-muted">${d.diskType||'Disk'}</span>`;
    if (/nvme/i.test(iface)) typeBadge = `<span class="badge badge-blue">NVMe</span>`;
    else if (/ssd/i.test(d.diskType)) typeBadge = `<span class="badge badge-blue">SSD</span>`;
    else if (/hdd|^hd$/i.test(d.diskType)) typeBadge = `<span class="badge badge-muted">HDD</span>`;
    if (iface && !/nvme/i.test(iface)) typeBadge += ` <span class="badge badge-muted" style="font-size:10px">${iface}</span>`;

    // Health badge
    const hStatus = d.healthStatus || 'Unknown';
    let healthBadge = `<span class="badge badge-muted">${hStatus}</span>`;
    if (hStatus === 'Good')    healthBadge = `<span class="badge badge-green">✓ Good</span>`;
    if (hStatus === 'Caution') healthBadge = `<span class="badge badge-yellow">⚠ Caution</span>`;
    if (hStatus === 'Bad')     healthBadge = `<span class="badge badge-red">✗ Bad</span>`;

    // Health % bar
    const hPct = d.healthPercent;
    let healthBar = '';
    if (hPct != null) {
      const hColor = hPct >= 80 ? 'var(--green)' : hPct >= 50 ? 'var(--yellow)' : 'var(--red)';
      healthBar = `
        <div class="disk-health-row">
          <span class="disk-health-label">Health</span>
          <div class="progress-bar" style="flex:1;margin:0 8px"><div class="progress-fill" style="width:${hPct}%;background:${hColor};box-shadow:0 0 5px ${hColor}55"></div></div>
          <span class="disk-health-pct" style="color:${hColor}">${hPct}%</span>
        </div>`;
    }

    // Extra meta
    const meta = [];
    if (d.temperature != null) {
      const tc = d.temperature >= 60 ? 'var(--red)' : d.temperature >= 45 ? 'var(--yellow)' : 'var(--green)';
      meta.push(`<span class="disk-meta-item">🌡 <span style="color:${tc}">${d.temperature}°C</span></span>`);
    }
    if (d.powerOnHours) meta.push(`<span class="disk-meta-item">⏱ ${d.powerOnHours.toLocaleString()} h</span>`);
    if (d.hostReads)  meta.push(`<span class="disk-meta-item">↑ ${d.hostReads}</span>`);
    if (d.hostWrites) meta.push(`<span class="disk-meta-item">↓ ${d.hostWrites}</span>`);

    return `
      <div class="disk-card">
        <div class="disk-card-header">
          <div>
            <div class="disk-drive-letter">${d.fs || d.mount}</div>
            <div class="disk-model">${d.diskName !== d.fs ? d.diskName : '—'}</div>
          </div>
          <div class="disk-badges">${typeBadge} ${healthBadge}</div>
        </div>
        <div class="disk-space-row">
          <span class="used">${formatBytes(d.used)}</span>
          <span>of ${formatBytes(d.size)} · <strong style="color:var(--text)">${formatBytes(d.available)}</strong> free</span>
        </div>
        <div class="progress-bar"><div class="progress-fill ${cls}" style="width:${Math.min(useP,100)}%"></div></div>
        ${healthBar}
        ${meta.length ? `<div class="disk-meta">${meta.join('')}</div>` : ''}
      </div>`;
  }).join('')}</div>`;

  document.getElementById('disks-body').innerHTML = html;
  flashCard('card-disks');
}

// ── Progress bar ──────────────────────────────────────────────────────────────
const loadingBar = document.getElementById('loading-bar');
const barFill    = document.getElementById('loading-bar-fill');
const barLabel   = document.getElementById('loading-bar-label');
let progressTimer = null, currentPct = 0;

const STEPS = [
  { at: 8,  label: 'Reading CPU & memory…' },
  { at: 22, label: 'Querying disk layout…' },
  { at: 42, label: 'Fetching SMART data…' },
  { at: 60, label: 'Scanning network…' },
  { at: 76, label: 'Getting WAN IP…' },
  { at: 88, label: 'Almost there…' },
];

function setBar(pct, label) {
  currentPct = pct;
  barFill.style.width = pct + '%';
  if (label) barLabel.textContent = label;
}
function startProgress() {
  currentPct = 0;
  setBar(0, 'Gathering system data…');
  loadingBar.classList.remove('hidden');
  let stepIdx = 0;
  progressTimer = setInterval(() => {
    const next = STEPS[stepIdx];
    if (!next) return;
    if (currentPct < next.at) { currentPct += (next.at - currentPct) * 0.12; setBar(Math.min(currentPct, next.at)); }
    else { setBar(next.at, next.label); stepIdx++; }
  }, 120);
}
function finishProgress(ok) {
  clearInterval(progressTimer);
  setBar(100, ok ? 'Done!' : 'Failed');
  setTimeout(() => { loadingBar.classList.add('hidden'); setBar(0, 'Gathering system data…'); }, 500);
}

// ── Main fetch ────────────────────────────────────────────────────────────────
const btn         = document.getElementById('btn-refresh');
const btnText     = document.getElementById('btn-text');
const errorMsg    = document.getElementById('error-msg');
const hero        = document.getElementById('hero');
const dashboard   = document.getElementById('dashboard');
const lastRefresh = document.getElementById('last-refresh');
let hasFetched = false;

btn.addEventListener('click', async () => {
  btn.disabled = true;
  errorMsg.classList.add('hidden');
  startProgress();

  try {
    const res = await fetch('/api/system');
    if (!res.ok) { const e = await res.json().catch(()=>({})); throw new Error(e.error || `HTTP ${res.status}`); }
    const data = await res.json();

    renderCpu(data.cpu);
    renderRam(data.ram);
    renderGpu(data.gpu);
    renderOs(data.os);
    renderNetwork(data.network);
    renderDisks(data.disks);

    if (!hasFetched) {
      hasFetched = true;
      hero.classList.add('hidden');
      dashboard.classList.remove('hidden');
      // Trigger stagger animation
      void dashboard.offsetWidth;
      dashboard.classList.add('visible');
      btnText.textContent = 'Refresh';
    }
    lastRefresh.textContent = new Date().toLocaleTimeString();
    finishProgress(true);
  } catch (err) {
    finishProgress(false);
    errorMsg.textContent = 'Error: ' + err.message;
    errorMsg.classList.remove('hidden');
  } finally {
    btn.disabled = false;
  }
});
