/**
 * Unread count in the browser tab: "(3) Room name" plus a dot on the favicon.
 * clearTabBadge() restores the original title and icon (call on unmount).
 */
let original: { title: string; icon: string } | null = null;
let logo: Promise<HTMLImageElement> | null = null;
let wanted = 0;

const iconLink = () => document.querySelector<HTMLLinkElement>('link[rel~="icon"]');

function loadLogo(src: string) {
  return (logo ??= new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = src;
  }));
}

export function setTabBadge(count: number, title: string) {
  const link = iconLink();
  original ??= { title: document.title, icon: link?.href ?? "" };
  wanted = count;
  document.title = count ? `(${count > 99 ? "99+" : count}) ${title}` : title;
  if (!link || !original.icon) return;
  if (!count) {
    link.href = original.icon;
    return;
  }
  loadLogo(original.icon)
    .then((img) => {
      if (!wanted || !original) return; // read while the image loaded
      const size = 64;
      const canvas = document.createElement("canvas");
      canvas.width = canvas.height = size;
      const ctx = canvas.getContext("2d")!;
      ctx.drawImage(img, 0, 0, size, size);
      ctx.beginPath();
      ctx.arc(size - 14, 14, 13, 0, Math.PI * 2);
      ctx.fillStyle = "#e5484d";
      ctx.fill();
      ctx.lineWidth = 3;
      ctx.strokeStyle = "#fff";
      ctx.stroke();
      link.href = canvas.toDataURL("image/png");
    })
    .catch(() => {}); // title still shows the count
}

export function clearTabBadge() {
  if (!original) return;
  document.title = original.title;
  const link = iconLink();
  if (link && original.icon) link.href = original.icon;
  original = null;
  wanted = 0;
}
