import { RESTAURANT_LOGO_NORMALIZATION, renderLogoBitmap, type LogoPrintSettings } from "@gaurav-pos/shared";
import { useEffect, useRef, useState } from "react";
import "../../styles/setup-editors.css";

/** Uses the same pixels and monochrome conversion as the receipt printer. */
export function ThermalLogoPreview({ imageDataUrl, paperDots, settings }: {
  imageDataUrl: string;
  paperDots: number;
  settings?: LogoPrintSettings;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [status, setStatus] = useState<"loading" | "ready" | "failed">("loading");
  const [attempt, setAttempt] = useState(0);
  const logoWidthMm = settings?.logoWidthMm;
  const logoPrintMode = settings?.logoPrintMode;
  const logoThreshold = settings?.logoThreshold;

  useEffect(() => {
    let cancelled = false;
    setStatus("loading");
    const image = new Image();
    image.onload = () => {
      if (cancelled || !canvas.current) return;
      try {
        if (image.naturalWidth * image.naturalHeight > RESTAURANT_LOGO_NORMALIZATION.maxInputPixels) throw new Error("Logo is too large");
        const source = document.createElement("canvas");
        source.width = image.naturalWidth;
        source.height = image.naturalHeight;
        const sourceContext = source.getContext("2d");
        const targetContext = canvas.current.getContext("2d");
        if (!sourceContext || !targetContext) throw new Error("Canvas unavailable");
        sourceContext.drawImage(image, 0, 0);
        const bitmap = renderLogoBitmap(sourceContext.getImageData(0, 0, source.width, source.height), paperDots, {
          logoWidthMm, logoPrintMode, logoThreshold,
        });
        canvas.current.width = bitmap.width;
        canvas.current.height = bitmap.height;
        const pixels = targetContext.createImageData(bitmap.width, bitmap.height);
        pixels.data.set(bitmap.data);
        targetContext.putImageData(pixels, 0, 0);
        setStatus("ready");
      } catch {
        setStatus("failed");
      }
    };
    image.onerror = () => { if (!cancelled) setStatus("failed"); };
    const timer = setTimeout(() => { image.src = imageDataUrl; }, 80);
    return () => {
      cancelled = true;
      clearTimeout(timer);
      image.onload = null;
      image.onerror = null;
    };
  }, [imageDataUrl, paperDots, logoWidthMm, logoPrintMode, logoThreshold, attempt]);

  if (status === "failed") return (
    <div className="thermal-logo-failure">
      <small role="status">Logo preview unavailable</small>
      <button type="button" className="quiet-button" aria-label="Retry logo preview" onClick={() => setAttempt((value) => value + 1)}>Retry</button>
    </div>
  );
  return (
    <canvas ref={canvas} width={paperDots} height={1} className="thermal-logo-preview" role="img" aria-busy={status === "loading"} aria-label="Printed restaurant logo" />
  );
}
