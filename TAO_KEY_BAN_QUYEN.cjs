#!/usr/bin/env node
/**
 * Công cụ tạo mã bản quyền vĩnh viễn cho Biên Tập Truyền Thanh
 * (Chỉ dùng trên máy của tác giả — KHÔNG được đóng gói vào file .exe)
 *
 * Cách dùng:
 *   node TAO_KEY_BAN_QUYEN.cjs          -> Tạo 1 key bản quyền vĩnh viễn
 *   node TAO_KEY_BAN_QUYEN.cjs 5        -> Tạo 5 key bản quyền vĩnh viễn
 */

const crypto = require('crypto');

const LICENSE_PREFIX = 'BTTT';
const LICENSE_ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
const LICENSE_SALT = 'BTTT::VN-RADIO-STUDIO::PERMANENT-2026::9F4C7E2A';

function avalanche32(x) {
  let h = x >>> 0;
  h ^= h >>> 16;
  h = Math.imul(h, 0x7feb352d) >>> 0;
  h ^= h >>> 15;
  h = Math.imul(h, 0x846ca68b) >>> 0;
  h ^= h >>> 16;
  return h >>> 0;
}

function fnv1a32(input, seed) {
  let hash = seed >>> 0;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return avalanche32(hash);
}

function computeLicenseSignature(seg1, seg2, seg3) {
  const payload = `${LICENSE_PREFIX}-${seg1}-${seg2}-${seg3}|${LICENSE_SALT}`;
  const seeds = [0x811c9dc5, 0x9e3779b1, 0x85ebca77, 0xc2b2ae3d];
  let out = '';
  for (let i = 0; i < 4; i += 1) {
    const h = fnv1a32(`${payload}#${i}`, seeds[i]);
    out += LICENSE_ALPHABET[h % LICENSE_ALPHABET.length];
  }
  return out;
}

function randomChars(length) {
  const bytes = crypto.randomBytes(length);
  let result = '';
  for (let i = 0; i < length; i += 1) {
    result += LICENSE_ALPHABET[bytes[i] % LICENSE_ALPHABET.length];
  }
  return result;
}

function generatePermanentKey() {
  const seg1 = `V${randomChars(3)}`;
  const seg2 = randomChars(4);
  const seg3 = randomChars(4);
  const sig = computeLicenseSignature(seg1, seg2, seg3);
  return `${LICENSE_PREFIX}-${seg1}-${seg2}-${seg3}-${sig}`;
}

const countArg = Number.parseInt(process.argv[2] || '1', 10);
const count = Number.isFinite(countArg) && countArg > 0 && countArg <= 100 ? countArg : 1;

console.log('======================================================');
console.log('  MA BAN QUYEN VINH VIEN - BIEN TAP TRUYEN THANH');
console.log('======================================================');
for (let i = 0; i < count; i += 1) {
  console.log(`  Key #${i + 1}: ${generatePermanentKey()}`);
}
console.log('======================================================');
