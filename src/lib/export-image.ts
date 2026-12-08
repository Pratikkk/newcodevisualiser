// ---------------------------------------------------------------------------
// Flowchart image export: serialize the live SVG canvas into a standalone
// .svg file, or rasterize it to a high-resolution .png. Works in both light
// and dark themes — the caller passes the canvas background color.
// ---------------------------------------------------------------------------

const EXPORT_SCALE = 2;
const MONO_STACK = "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace";

/** Produce a self-contained SVG string that renders identically outside the app. */
export function serializeFlowchartSvg(svg: SVGSVGElement, background: string): string {
  const clone = svg.cloneNode(true) as SVGSVGElement;

  // strip runtime animation nodes; circles driven by animateMotion would
  // otherwise render parked at the origin in the exported image
  const animations = clone.querySelectorAll("animateMotion, animate, animateTransform");
  animations.forEach((anim) => {
    const parent = anim.parentElement;
    if (parent && parent.tagName === "circle" && parent.getAttribute("r")) {
      parent.remove();
    } else {
      anim.remove();
    }
  });

  // classes come from the app's stylesheet — drop them so nothing references
  // missing rules (colors are already explicit fill/stroke attributes)
  clone.querySelectorAll("[class]").forEach((el) => el.removeAttribute("class"));
  clone.removeAttribute("class");
  clone.removeAttribute("style");

  // resolve the CSS-variable font stacks into concrete families
  const textEls = clone.querySelectorAll("[font-family]");
  textEls.forEach((el) => {
    const fam = el.getAttribute("font-family");
    if (fam?.includes("var(")) el.setAttribute("font-family", MONO_STACK);
  });

  // paint an opaque background first so the image is readable on any surface
  const w = Number(svg.getAttribute("width")) || svg.clientWidth || 800;
  const h = Number(svg.getAttribute("height")) || svg.clientHeight || 400;
  const bg = document.createElementNS("http://www.w3.org/2000/svg", "rect");
  bg.setAttribute("x", "0");
  bg.setAttribute("y", "0");
  bg.setAttribute("width", String(w));
  bg.setAttribute("height", String(h));
  bg.setAttribute("fill", background);
  clone.insertBefore(bg, clone.firstChild);

  clone.setAttribute("xmlns", "http://www.w3.org/2000/svg");
  clone.setAttribute("xmlns:xlink", "http://www.w3.org/1999/xlink");
  clone.setAttribute("width", String(w));
  clone.setAttribute("height", String(h));

  const xml = new XMLSerializer().serializeToString(clone);
  return `<?xml version="1.0" encoding="UTF-8"?>\n${xml}`;
}

function triggerDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

export async function exportFlowchartImage(
  svg: SVGSVGElement,
  format: "png" | "svg",
  filename: string,
  background: string,
): Promise<void> {
  const xml = serializeFlowchartSvg(svg, background);

  if (format === "svg") {
    triggerDownload(new Blob([xml], { type: "image/svg+xml;charset=utf-8" }), filename);
    return;
  }

  // rasterize: load the SVG blob as an image, draw at 2x, encode as PNG
  const svgBlob = new Blob([xml], { type: "image/svg+xml;charset=utf-8" });
  const url = URL.createObjectURL(svgBlob);
  try {
    const img = new Image();
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(new Error("Could not rasterize the flowchart"));
      img.src = url;
    });
    const w = img.naturalWidth || svg.clientWidth || 800;
    const h = img.naturalHeight || svg.clientHeight || 400;
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(w * EXPORT_SCALE);
    canvas.height = Math.round(h * EXPORT_SCALE);
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Canvas is unavailable in this browser");
    ctx.fillStyle = background;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    const png = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(
        (blob) => (blob ? resolve(blob) : reject(new Error("PNG encoding failed"))),
        "image/png",
      );
    });
    triggerDownload(png, filename);
  } finally {
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  }
}
