export function safeExternalHref(raw: string): string {
  try {
    const parsed = new URL(raw);
    if (
      parsed.protocol === 'http:' ||
      parsed.protocol === 'https:' ||
      parsed.protocol === 'mailto:' ||
      parsed.protocol === 'tel:'
    ) {
      return parsed.toString();
    }
    return '#';
  } catch {
    return '#';
  }
}

export function formatDuration(ms: number): string {
  if (ms < 1000) return `${ms} ms`;
  return `${(ms / 1000).toFixed(2)} s`;
}

export function formatShortDate(iso: string): string {
  try {
    return new Intl.DateTimeFormat('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

export function downloadTextFile(content: string, filename: string, mimeType: string): void {
  const blob = new Blob([content], { type: mimeType });
  const objectUrl = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = objectUrl;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  URL.revokeObjectURL(objectUrl);
}

export function formatPathSnippet(rawUrl: string): string {
  try {
    const u = new URL(rawUrl);
    const path = u.pathname === '/' ? '/' : u.pathname;
    return `${u.hostname.replace(/^www\./i, '')}${path}`;
  } catch {
    return rawUrl;
  }
}

function escapeCsvCell(value: string): string {
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  const escaped = safe.replace(/"/g, '""');
  return `"${escaped}"`;
}

export function buildCsv(result: import('./types').ScrapeResult): string {
  const rows: string[][] = [
    ['Category', 'Value', 'Normalized / Handle', 'Source', 'Platform', 'Method / Status', 'Source URL'],
  ];

  for (const email of result.emails) {
    rows.push([
      'Email',
      email.value,
      email.value,
      email.context,
      email.platform ?? '',
      email.method,
      email.sourceUrl,
    ]);
  }

  for (const phone of result.phones) {
    rows.push([
      'Phone',
      phone.raw,
      phone.normalized,
      phone.context,
      phone.platform ?? '',
      phone.method,
      phone.sourceUrl,
    ]);
  }

  for (const social of result.socials) {
    rows.push([
      'Social Profile',
      social.url,
      social.handle,
      'website',
      social.platformLabel,
      social.status,
      social.sourceUrl,
    ]);
    for (const email of social.emails) {
      rows.push([
        'Social Email',
        email,
        email,
        'social',
        social.platformLabel,
        social.status,
        social.url,
      ]);
    }
    for (const phone of social.phones) {
      rows.push([
        'Social Phone',
        phone,
        phone,
        'social',
        social.platformLabel,
        social.status,
        social.url,
      ]);
    }
    for (const ext of social.externalLinks) {
      rows.push([
        'Social External Link',
        ext,
        '',
        'social',
        social.platformLabel,
        social.status,
        social.url,
      ]);
    }
  }

  for (const link of result.links) {
    rows.push([
      link.type === 'internal' ? 'Internal Link' : 'External Link',
      link.url,
      link.text,
      'website',
      '',
      '',
      link.sourceUrl,
    ]);
  }

  return rows.map((row) => row.map(escapeCsvCell).join(',')).join('\n');
}
