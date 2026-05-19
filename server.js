const express = require('express');
const si = require('systeminformation');
const path = require('path');
const fs = require('fs');
const { execFile } = require('child_process');

const app = express();
const PORT = process.env.PORT || 3000;

// Resolve CrystalDiskInfo path:
// 1. Bundled in vendor/ (works in packaged app without CDI installed)
// 2. System-installed fallback
function resolveCdiPaths() {
  const candidates = [
    path.join(__dirname, 'vendor', 'CrystalDiskInfo'),           // bundled (dev + packaged)
    path.join(process.resourcesPath || '', 'vendor', 'CrystalDiskInfo'), // Electron asar resources
    'C:\\Program Files\\CrystalDiskInfo',                         // system-installed
    'C:\\Program Files (x86)\\CrystalDiskInfo',
  ];
  for (const dir of candidates) {
    const exe = path.join(dir, 'DiskInfo64.exe');
    if (fs.existsSync(exe)) {
      return { exe, txt: path.join(dir, 'DiskInfo.txt') };
    }
  }
  return null;
}
const cdiPaths = resolveCdiPaths();
const CDI_EXE = cdiPaths?.exe || null;
const CDI_TXT = cdiPaths?.txt || null;
if (CDI_EXE) console.log(`CrystalDiskInfo: ${CDI_EXE}`);
else console.warn('CrystalDiskInfo not found — health % from WMI only');

app.use(express.static(path.join(__dirname, 'public')));

// ─── CrystalDiskInfo ────────────────────────────────────────────────────────

// Run DiskInfo64.exe /CopyExit and wait for it to write DiskInfo.txt.
// Works when the server is already elevated (admin). Falls back silently.
async function runCrystalDiskInfo() {
  return new Promise(resolve => {
    if (!fs.existsSync(CDI_EXE)) return resolve(false);
    execFile(CDI_EXE, ['/CopyExit'], { timeout: 15000 }, err => resolve(!err));
  });
}

// Parse DiskInfo.txt into a map: drive letter → disk info object.
// Returns { 'C': { model, healthStatus, healthPercent, temperature, powerOnHours, ... }, ... }
function parseCrystalDiskInfoTxt(filePath) {
  if (!fs.existsSync(filePath)) return {};
  // CDI writes plain text (no BOM); try UTF-8, fall back to latin1 for ANSI builds
  let raw;
  try { raw = fs.readFileSync(filePath, 'utf8'); } catch { raw = fs.readFileSync(filePath, 'latin1'); }
  const result = {};

  // Split into per-disk sections — each disk block starts with a line of 76 dashes
  const sections = raw.split(/(?:\r?\n)-{40,}(?:\r?\n)/);

  for (const section of sections) {
    const lines = section.split(/\r?\n/);
    const kv = {};

    for (const line of lines) {
      // Lines look like "           Model : Samsung SSD 960 EVO 500GB"
      const m = line.match(/^\s{2,}(.+?)\s*:\s(.+)$/);
      if (m) kv[m[1].trim()] = m[2].trim();
    }

    if (!kv['Model']) continue;   // skip non-disk sections

    // Parse "Health Status : Good (66 %)" or "Good"
    let healthStatus = null, healthPercent = null;
    if (kv['Health Status']) {
      const hm = kv['Health Status'].match(/^(\w+)(?:\s*\((\d+)\s*%\))?/);
      if (hm) {
        healthStatus = hm[1];                              // "Good", "Caution", "Bad"
        healthPercent = hm[2] ? parseInt(hm[2]) : null;   // 66, or null for HDD
      }
    }

    // Parse "Temperature : 35 C (95 F)"
    let temperature = null;
    if (kv['Temperature']) {
      const tm = kv['Temperature'].match(/(\d+)\s*C/);
      if (tm) temperature = parseInt(tm[1]);
    }

    // Parse "Power On Hours : 24409 hours"
    let powerOnHours = null;
    if (kv['Power On Hours']) {
      const pm = kv['Power On Hours'].match(/(\d+)/);
      if (pm) powerOnHours = parseInt(pm[1]);
    }

    // Parse "Power On Count : 151 count"
    let powerOnCount = null;
    if (kv['Power On Count']) {
      const pc = kv['Power On Count'].match(/(\d+)/);
      if (pc) powerOnCount = parseInt(pc[1]);
    }

    // Parse "Host Reads : 124342 GB"
    const hostReads = kv['Host Reads'] || null;
    const hostWrites = kv['Host Writes'] || null;

    const diskInfo = {
      model: kv['Model'],
      firmware: kv['Firmware'] || null,
      serialNumber: kv['Serial Number'] || null,
      interface: kv['Interface'] || null,
      healthStatus,
      healthPercent,
      temperature,
      powerOnHours,
      powerOnCount,
      hostReads,
      hostWrites,
      features: kv['Features'] || null,
    };

    // Map every drive letter to this disk info
    if (kv['Drive Letter']) {
      const letters = kv['Drive Letter'].match(/[A-Z](?=:)/g) || [];
      for (const letter of letters) {
        result[letter] = diskInfo;
      }
    }
  }

  return result;
}

// ─── PowerShell helpers ─────────────────────────────────────────────────────

async function getDriveLetterToDiskNumber() {
  return new Promise(resolve => {
    const ps = 'Get-Partition | Where-Object DriveLetter | Select-Object DriveLetter,DiskNumber | ConvertTo-Json';
    execFile('powershell.exe', ['-NoProfile', '-Command', ps], { timeout: 8000 }, (err, stdout) => {
      if (err || !stdout.trim()) return resolve({});
      try {
        const arr = Array.isArray(JSON.parse(stdout)) ? JSON.parse(stdout) : [JSON.parse(stdout)];
        const map = {};
        for (const e of arr) if (e.DriveLetter) map[e.DriveLetter.toUpperCase()] = e.DiskNumber;
        resolve(map);
      } catch { resolve({}); }
    });
  });
}

async function getStorageReliability() {
  return new Promise(resolve => {
    const ps = 'Get-PhysicalDisk | Get-StorageReliabilityCounter | Select-Object DeviceId,Wear,Temperature,TemperatureMax,PowerOnHours | ConvertTo-Json';
    execFile('powershell.exe', ['-NoProfile', '-Command', ps], { timeout: 10000 }, (err, stdout) => {
      if (err || !stdout.trim()) return resolve({});
      try {
        const raw = JSON.parse(stdout.trim());
        const arr = Array.isArray(raw) ? raw : [raw];
        const map = {};
        for (const e of arr) {
          const n = parseInt(e.DeviceId);
          if (!isNaN(n)) {
            const wear = e.Wear ?? 0;
            map[n] = { wear, health: 100 - wear, temperature: e.Temperature ?? null, powerOnHours: e.PowerOnHours ?? null };
          }
        }
        resolve(map);
      } catch { resolve({}); }
    });
  });
}

async function getWanIp() {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    const res = await fetch('https://api.ipify.org?format=json', { signal: controller.signal });
    return (await res.json()).ip;
  } catch { return 'unavailable'; }
  finally { clearTimeout(timer); }
}

// ─── API ─────────────────────────────────────────────────────────────────────

app.get('/api/system', async (req, res) => {
  try {
    // Run CDI and all other data sources in parallel
    const [cpu, load, cpuTemp, mem, memLayout, graphics, os, fsSize, diskLayout, ifaces, wanIp, driveMap, reliability] = await Promise.all([
      si.cpu(),
      si.currentLoad(),
      si.cpuTemperature(),
      si.mem(),
      si.memLayout(),
      si.graphics(),
      si.osInfo(),
      si.fsSize(),
      si.diskLayout(),
      si.networkInterfaces(),
      getWanIp(),
      getDriveLetterToDiskNumber(),
      getStorageReliability(),
    ]);

    // Run CDI — fire-and-forget, then read txt (may be fresh or cached from last admin run)
    await runCrystalDiskInfo();
    const cdiData = parseCrystalDiskInfoTxt(CDI_TXT);   // keyed by drive letter

    // Build index: diskNumber → diskLayout entry
    const layoutByDiskNum = {};
    for (const d of diskLayout) {
      const m = d.device && d.device.match(/PHYSICALDRIVE(\d+)/i);
      if (m) layoutByDiskNum[parseInt(m[1])] = d;
    }

    const disks = fsSize
      .filter(f => f.size > 0)
      .map(f => {
        const letter = f.fs.replace(':', '').toUpperCase();
        const diskNum = driveMap[letter];
        const layout = (diskNum !== undefined ? layoutByDiskNum[diskNum] : null) || {};
        const rel    = (diskNum !== undefined ? reliability[diskNum]    : null) || {};
        const cdi    = cdiData[letter] || {};

        // CDI health % is authoritative; fall back to WMI wear counter
        const healthPercent = cdi.healthPercent !== undefined && cdi.healthPercent !== null
          ? cdi.healthPercent
          : (rel.health !== undefined && rel.health !== null ? rel.health : null);

        return {
          fs: f.fs,
          mount: f.mount,
          type: f.type,
          size: f.size,
          used: f.used,
          available: f.available,
          usePercent: f.use,
          // Physical disk info
          diskType: layout.type || 'Unknown',
          diskName: cdi.model || layout.name || f.fs,
          diskVendor: layout.vendor || '',
          interfaceType: cdi.interface || layout.interfaceType || '',
          serialNumber: cdi.serialNumber || null,
          firmware: cdi.firmware || null,
          // Health
          healthStatus: cdi.healthStatus || (layout.smartStatus === 'Ok' ? 'Good' : layout.smartStatus) || 'Unknown',
          healthPercent,
          // Metrics
          temperature: cdi.temperature ?? rel.temperature ?? layout.temperature ?? null,
          powerOnHours: cdi.powerOnHours ?? rel.powerOnHours ?? null,
          powerOnCount: cdi.powerOnCount ?? null,
          hostReads: cdi.hostReads || null,
          hostWrites: cdi.hostWrites || null,
        };
      });

    const ifaceList = Array.isArray(ifaces) ? ifaces : [];
    const defaultIface = ifaceList.find(i => i.default && !i.internal)
      || ifaceList.find(i => !i.internal && i.ip4 && i.ip4 !== '');

    res.json({
      cpu: {
        manufacturer: cpu.manufacturer,
        brand: cpu.brand,
        speed: cpu.speed,
        cores: cpu.cores,
        physicalCores: cpu.physicalCores,
        currentLoad: Math.round(load.currentLoad * 10) / 10,
        currentLoadUser: Math.round(load.currentLoadUser * 10) / 10,
        currentLoadSystem: Math.round(load.currentLoadSystem * 10) / 10,
        temperature: cpuTemp.main ?? null,
        temperatureMax: cpuTemp.max ?? null,
        temperatureCores: cpuTemp.cores || [],
      },
      ram: {
        total: mem.total,
        used: mem.used,
        free: mem.free,
        available: mem.available,
        usedPercent: Math.round((mem.used / mem.total) * 1000) / 10,
        slots: (memLayout || []).map(s => ({
          bank: s.bank,
          size: s.size,
          type: s.type,
          clockSpeed: s.clockSpeed,
          formFactor: s.formFactor,
          manufacturer: s.manufacturer,
          partNum: s.partNum ? s.partNum.trim() : null,
          voltage: s.voltageConfigured,
        })),
      },
      gpu: (graphics.controllers || []).map(g => ({
        vendor: g.vendor,
        model: g.model,
        vram: g.vram,
        vramDynamic: g.vramDynamic,
      })),
      os: {
        platform: os.platform,
        distro: os.distro,
        release: os.release,
        arch: os.arch,
        hostname: os.hostname,
        build: os.build,
      },
      disks,
      network: {
        lanIp: defaultIface ? defaultIface.ip4 : 'unavailable',
        wanIp,
        iface: defaultIface ? defaultIface.iface : '',
        type: defaultIface ? defaultIface.type : '',
      },
      fetchedAt: new Date().toISOString(),
    });
  } catch (err) {
    console.error('Error fetching system info:', err);
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/health', (req, res) => {
  res.json({ status: 'ok', uptime: process.uptime() });
});

const server = app.listen(PORT, () => {
  console.log(`SysVision running on http://localhost:${PORT}`);
});

server.on('error', err => {
  if (err.code === 'EADDRINUSE') {
    console.error(`Port ${PORT} in use. Try: set PORT=3001 && npm start`);
  } else {
    console.error(err);
  }
  process.exit(1);
});
