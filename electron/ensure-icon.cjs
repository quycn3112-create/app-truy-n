const fs = require('fs');
const path = require('path');

const rootDir = path.resolve(__dirname, '..');
const targetIco = path.join(__dirname, 'icon.ico');
const fallbacks = [
  path.join(rootDir, 'public', 'icon.ico'),
  path.join(rootDir, 'build', 'icon.ico'),
];

if (!fs.existsSync(targetIco)) {
  const found = fallbacks.find((p) => fs.existsSync(p));
  if (found) {
    fs.copyFileSync(found, targetIco);
    console.log('[ensure-icon] Copied icon.ico from', found);
  } else {
    // Fallback: wrap the PNG emblem directly into a valid single-entry 256x256 ICO container
    const pngCandidates = [
      path.join(__dirname, 'icon.png'),
      path.join(rootDir, 'public', 'assets', 'aistudio', 'image_ef9e0e36.png'),
      path.join(rootDir, 'build', 'icon.png'),
    ];
    const pngPath = pngCandidates.find((p) => fs.existsSync(p));
    if (pngPath) {
      const pngData = fs.readFileSync(pngPath);
      const header = Buffer.alloc(6 + 16);
      header.writeUInt16LE(0, 0); // reserved
      header.writeUInt16LE(1, 2); // type 1 = ICO
      header.writeUInt16LE(1, 4); // 1 image
      header.writeUInt8(0, 6); // width 256 (0 = 256)
      header.writeUInt8(0, 7); // height 256
      header.writeUInt8(0, 8); // color palette
      header.writeUInt8(0, 9); // reserved
      header.writeUInt16LE(1, 10); // color planes
      header.writeUInt16LE(32, 12); // bpp
      header.writeUInt32LE(pngData.length, 14); // image size
      header.writeUInt32LE(22, 18); // image offset
      fs.writeFileSync(targetIco, Buffer.concat([header, pngData]));
      console.log('[ensure-icon] Generated icon.ico from', pngPath);
    } else {
      console.error('[ensure-icon] Missing icon source file.');
      process.exit(1);
    }
  }
}

console.log('[ensure-icon] Ready:', targetIco, fs.statSync(targetIco).size, 'bytes');
