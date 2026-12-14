export type Palette = {
  /** OKLCH 색상각(0~360) */
  hue: number;
  /** 0이면 무채색 표지, 1이면 색이 뚜렷한 표지 */
  tint: number;
};

export const DEFAULT_PALETTE: Palette = { hue: 62, tint: 0.55 };

const linear = (value: number) => {
  const v = value / 255;
  return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
};

function toOklabAB(red: number, green: number, blue: number): [number, number] {
  const [r, g, b] = [linear(red), linear(green), linear(blue)];
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s];
}

/** 표지에서 가장 넓게 쓰인 색상을 찾는다. 채도가 높은 화소일수록 크게 친다. */
export function extractPalette(cover: ImageBitmap): Palette {
  const size = 32;
  const context = new OffscreenCanvas(size, size).getContext('2d', { willReadFrequently: true })!;
  context.drawImage(cover, 0, 0, size, size);
  const { data } = context.getImageData(0, 0, size, size);

  const bins = Array.from({ length: 24 }, () => ({ weight: 0, a: 0, b: 0 }));
  let chromaSum = 0;
  for (let i = 0; i < data.length; i += 4) {
    const [a, b] = toOklabAB(data[i], data[i + 1], data[i + 2]);
    const chroma = Math.hypot(a, b);
    chromaSum += chroma;
    const angle = (Math.atan2(b, a) / (2 * Math.PI) + 1) % 1;
    const bin = bins[Math.min(23, Math.floor(angle * 24))];
    bin.weight += chroma;
    bin.a += a;
    bin.b += b;
  }
  const top = bins.reduce((best, bin) => (bin.weight > best.weight ? bin : best));
  const average = chromaSum / (size * size);
  if (average < 0.008) return { hue: DEFAULT_PALETTE.hue, tint: 0 };
  return { hue: ((Math.atan2(top.b, top.a) * 180) / Math.PI + 360) % 360, tint: Math.min(1, average / 0.07) };
}
