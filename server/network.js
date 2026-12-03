// Find the laptop's address on the home Wi-Fi so phones can reach it.
// Laptops often also have Docker, VPN or Tailscale interfaces; those
// addresses are unreachable from a phone, so they are ranked out.

import os from 'node:os';

const VIRTUAL_IFACE = /^(docker|br-|veth|virbr|vmnet|vboxnet|tailscale|zt|tun|tap|wg|utun|lxc|lxd|cni|flannel|podman|ham)/i;
const WIRELESS_IFACE = /^(wl|wlan|wi-?fi|wireless)/i;
const WIRED_IFACE = /^(en|eth)/i;

function isPrivate(ip) {
  const [a, b] = ip.split('.').map(Number);
  return a === 10 || (a === 192 && b === 168) || (a === 172 && b >= 16 && b <= 31);
}

function isCgnat(ip) {
  const [a, b] = ip.split('.').map(Number);
  return a === 100 && b >= 64 && b <= 127; // Tailscale and carrier NAT
}

/** All IPv4 addresses with a score; higher = more likely the Wi-Fi LAN. */
export function listAddresses() {
  const out = [];
  for (const [name, addrs] of Object.entries(os.networkInterfaces())) {
    for (const a of addrs || []) {
      if (a.family !== 'IPv4' && a.family !== 4) continue;
      if (a.internal) continue;
      let score = 0;
      if (isPrivate(a.address)) score += 10;
      if (a.address.startsWith('192.168.')) score += 3;
      if (WIRELESS_IFACE.test(name)) score += 4;
      else if (WIRED_IFACE.test(name)) score += 2;
      if (VIRTUAL_IFACE.test(name)) score -= 20;
      if (isCgnat(a.address) || a.address.startsWith('169.254.')) score -= 20;
      out.push({ iface: name, address: a.address, score });
    }
  }
  return out.sort((x, y) => y.score - x.score);
}

/** The address to put in the QR code. HOST_IP overrides the guess. */
export function pickLanAddress() {
  if (process.env.HOST_IP) return process.env.HOST_IP;
  return listAddresses()[0]?.address || 'localhost';
}
