# SysVision

**Windows system hardware monitor** — built for HAIAN internal use.

Displays real-time hardware information in a clean dark dashboard: CPU, memory, GPU, storage health, and network.

---

## Features

| Category | Details |
|----------|---------|
| **CPU** | Model, clock speed, core count, load %, temperature |
| **Memory** | Total installed, used/free, per-slot info (type, speed, manufacturer) |
| **GPU** | Vendor, model, VRAM |
| **Storage** | Disk name, type (SSD/HDD/NVMe), capacity, usage, health % (SMART), temperature, power-on hours |
| **Network** | LAN IP, WAN IP |
| **OS** | Windows version, build, architecture, hostname |

## Download

Download the latest installer from [Releases](https://github.com/hongdang1a8-gif/SysVision/releases).

> **Requires Administrator** — needed to read SMART disk health data.

## Requirements

- Windows 10 / 11 (x64)
- No additional software needed — CrystalDiskInfo is bundled

## Development

```bash
# Install dependencies
npm install

# Run in browser (Node.js only, no Electron window)
npm start

# Run as desktop app
npm run electron

# Build installer
$env:ELECTRON_CACHE = "D:\electron-cache"
$env:ELECTRON_BUILDER_CACHE = "D:\electron-builder-cache"
npm run dist
```

Output: `dist\SysVision Setup <version>.exe`

## Tech Stack

- **Backend**: Node.js + Express
- **Frontend**: Vanilla HTML / CSS / JS
- **Hardware data**: [systeminformation](https://github.com/sebhildebrandt/systeminformation), [CrystalDiskInfo](https://crystalmark.info/en/software/crystaldiskinfo/)
- **Desktop packaging**: [Electron](https://www.electronjs.org/) + [electron-builder](https://www.electron.build/)

## Notes

- `vendor/` (CrystalDiskInfo binaries) and `dist/` (built installers) are excluded from git — not needed for source control.
- Run `npm install` after cloning to restore `node_modules`.
- Copy `CrystalDiskInfo` folder from `C:\Program Files\CrystalDiskInfo` into `vendor\CrystalDiskInfo\` for local disk health support.
