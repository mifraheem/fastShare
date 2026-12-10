/**
 * Turn bare URLs in (already sanitized) HTML into links. Works on the string, so it runs anywhere:
 * text between tags is scanned, text inside an existing <a> is left alone.
 */
const URL_RE = /\bhttps?:\/\/[^\s<>"']*[^\s<>"'.,;:!?)\]}]/gi;

const escapeHtml = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");

export function linkifyHtml(html: string): string {
  let inAnchor = 0;
  return html
    .split(/(<[^>]+>)/)
    .map((part) => {
      if (part.startsWith("<")) {
        if (/^<a[\s>]/i.test(part)) inAnchor++;
        else if (/^<\/a>/i.test(part)) inAnchor = Math.max(0, inAnchor - 1);
        return part;
      }
      return inAnchor ? part : part.replace(URL_RE, (url) => `<a href="${url}">${url}</a>`);
    })
    .join("")
    // Every link opens in a new tab without giving the target page access to ours
    .replace(/<a\b(?![^>]*\btarget=)/gi, '<a target="_blank" rel="noopener noreferrer nofollow"');
}

/** Plain-text message -> safe HTML with links (render with white-space: pre-wrap). */
export const linkifyText = (text: string) => linkifyHtml(escapeHtml(text));

/** First http(s) URL in a message (plain or HTML), for the link preview. */
export function firstUrl(content: string): string | null {
  const m = content.match(URL_RE);
  return m ? m[0].replace(/&amp;/g, "&") : null;
}
