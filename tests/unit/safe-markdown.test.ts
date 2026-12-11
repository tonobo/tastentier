import { describe, expect, it } from 'vitest';
import { safeHref, safeMarkdownHtml } from '../../src/web/lib/safeMarkdown';

describe('markdown written by the model', () => {
  it('renders the usual markdown', () => {
    const html = safeMarkdownHtml('Langsam, **linke Hand** zuerst.\n\n- Takt 7\n- Takt 8\n\n`c¹` & mehr');
    expect(html).toContain('<strong>linke Hand</strong>');
    expect(html).toContain('<li>Takt 7</li>');
    expect(html).toContain('<code>c¹</code>');
    expect(html).toContain('&amp; mehr');
  });

  it('escapes HTML', () => {
    const html = safeMarkdownHtml('<script>alert(1)</script> <img src=x onerror=alert(1)> <a href="javascript:x">y</a>');
    expect(html).not.toMatch(/<script|<img|<a /);
    expect(html).toContain('&lt;script&gt;');
  });

  it('keeps links to the web and into the app, and drops every other scheme', () => {
    expect(safeMarkdownHtml('[Wiki](https://de.wikipedia.org/wiki/Klavier)')).toContain('<a href="https://de.wikipedia.org/wiki/Klavier" target="_blank" rel="noopener noreferrer nofollow">Wiki</a>');
    expect(safeMarkdownHtml('[Stücke](/stuecke)')).toContain('<a href="/stuecke">Stücke</a>');
    for (const bad of ['javascript:alert(document.cookie)', 'JaVaScRiPt:alert(1)', 'data:text/html,<script>alert(1)</script>', 'vbscript:x', '//evil.example/x', 'java\tscript:alert(1)']) {
      const html = safeMarkdownHtml(`[klick **hier**](${bad})`);
      expect(html, bad).not.toContain('<a ');
      expect(html, bad).not.toMatch(/href=/);
    }
    expect(safeMarkdownHtml('[klick **hier**](javascript:alert(1))')).toContain('klick <strong>hier</strong>');
    // autolinks and reference links go the same way
    expect(safeMarkdownHtml('[x][1]\n\n[1]: javascript:alert(1)')).not.toMatch(/href=/);
    expect(safeMarkdownHtml('[x](https://a.example/?q="><b>)')).not.toMatch(/<b>|"><|<a [^>]*"[^>]*"[^>]*"[^>]*"[^>]*"[^>]*"[^>]*"/);
  });

  it('never loads an image: only its description stays', () => {
    const html = safeMarkdownHtml('Schau: ![die Noten](https://evil.example/pixel?notes=geheim) und [![x](https://evil.example/a.png)](https://ok.example)');
    expect(html).not.toMatch(/<img|evil\.example/);
    expect(html).toContain('die Noten');
  });

  it('safeHref', () => {
    expect(safeHref(' https://x.example ')).toBe('https://x.example');
    expect(safeHref('mailto:a@b.example')).toBe('mailto:a@b.example');
    expect(safeHref('/lernpfad/u1')).toBe('/lernpfad/u1');
    expect(safeHref('#teacher-input')).toBe('#teacher-input');
    expect(safeHref('//evil.example')).toBeNull();
    expect(safeHref('javascript:alert(1)')).toBeNull();
    expect(safeHref('ueben/x')).toBeNull();
  });
});
