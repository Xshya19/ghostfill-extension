function isPrivateOrLocalHostname(hostname: string): boolean {
  const host = hostname.replace(/^\[|\]$/g, '').toLowerCase();
  if (!host || !host.includes('.') || host === 'localhost') {
    return true;
  }
  if (
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host.endsWith('.arpa')
  ) {
    return true;
  }

  // Reject IPv6 loopback, link-local, unique-local, and IPv4-mapped addresses.
  if (host.includes(':')) {
    return (
      host === '::' ||
      host === '::1' ||
      host.startsWith('fe80:') ||
      host.startsWith('fc') ||
      host.startsWith('fd') ||
      host.startsWith('::ffff:')
    );
  }

  // Reject dotted-quad and integer/hex IPv4 forms in reserved or private ranges.
  const ipv4Match = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
  if (ipv4Match) {
    const a = Number(ipv4Match[1]);
    const b = Number(ipv4Match[2]);
    if (
      a === 0 ||
      a === 10 ||
      a === 127 ||
      (a === 100 && b >= 64 && b <= 127) ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      a >= 224
    ) {
      return true;
    }
  }
  if (/^\d+$|^0x[0-9a-f]+$/i.test(host)) {
    return true;
  }

  return false;
}

/** Chrome host patterns cover a host, including all paths and ports. */
export function getCustomEndpointPermission(endpoint: string): chrome.permissions.Permissions {
  const url = new URL(endpoint);
  if (url.protocol !== 'https:' || url.username || url.password || url.hash) {
    throw new Error('Use an HTTPS endpoint without embedded credentials or a fragment.');
  }
  if (isPrivateOrLocalHostname(url.hostname)) {
    throw new Error('Custom endpoints must use a public HTTPS domain.');
  }
  return { origins: [`https://${url.hostname}/*`] };
}

// Called directly by a click handler so Chrome retains the user gesture.
export function requestCustomEndpointPermission(endpoint: string): Promise<boolean> {
  const permission = getCustomEndpointPermission(endpoint);
  if (typeof chrome === 'undefined' || !chrome.permissions?.request) {
    throw new Error('Allow endpoint access from the installed extension settings.');
  }
  return chrome.permissions.request(permission);
}

export async function assertCustomEndpointPermission(endpoint: string): Promise<void> {
  const permission = getCustomEndpointPermission(endpoint);
  if (
    typeof chrome === 'undefined' ||
    !chrome.permissions?.contains ||
    !(await chrome.permissions.contains(permission))
  ) {
    throw new Error(
      'Choose Allow endpoint access in Email settings before using this custom service.'
    );
  }
}
