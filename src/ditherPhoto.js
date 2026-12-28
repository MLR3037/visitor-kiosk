// Converts a photo to pure black and white for the thermal label printer,
// which cannot print gray. Runs entirely in the browser.

export function adjustLevels(gray, { brightness = 0, contrast = 1.15, gamma = 1.4 } = {}) {
  const histogram = new Uint32Array(256);
  for (const value of gray) histogram[value]++;
  const percentile = fraction => {
    const target = gray.length * fraction;
    let total = 0;
    for (let value = 0; value < 256; value++) {
      total += histogram[value];
      if (total >= target) return value;
    }
    return 255;
  };
  let low = percentile(0.02);
  let high = percentile(0.98);
  if (high - low < 16) {
    low = 0;
    high = 255;
  }
  const levels = new Float32Array(gray.length);
  for (let i = 0; i < gray.length; i++) {
    let value = Math.min(1, Math.max(0, (gray[i] - low) / (high - low)));
    value = value ** (1 / gamma);
    value = (value - 0.5) * contrast + 0.5 + brightness;
    levels[i] = Math.min(1, Math.max(0, value)) * 255;
  }
  return levels;
}

// Atkinson dithering keeps faces cleaner than Floyd-Steinberg at small sizes.
export function atkinsonDither(levels, width, height) {
  const buffer = Float32Array.from(levels);
  const out = new Uint8Array(width * height);
  const spread = [[1, 0], [2, 0], [-1, 1], [0, 1], [1, 1], [0, 2]];
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const index = y * width + x;
      const old = buffer[index];
      const next = old < 128 ? 0 : 255;
      out[index] = next;
      const share = (old - next) / 8;
      for (const [dx, dy] of spread) {
        const nx = x + dx;
        const ny = y + dy;
        if (nx >= 0 && nx < width && ny < height) buffer[ny * width + nx] += share;
      }
    }
  }
  return out;
}

function loadImage(src) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('Unable to load the badge photo.'));
    image.src = src;
  });
}

export async function ditherPhoto(src, { width, height, ...tone }) {
  const image = await loadImage(src);
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (!context) throw new Error('Unable to process the badge photo.');
  context.fillStyle = '#fff';
  context.fillRect(0, 0, width, height);
  const scale = Math.max(width / image.naturalWidth, height / image.naturalHeight);
  const sourceWidth = width / scale;
  const sourceHeight = height / scale;
  context.imageSmoothingQuality = 'high';
  context.drawImage(image, (image.naturalWidth - sourceWidth) / 2, (image.naturalHeight - sourceHeight) / 2,
    sourceWidth, sourceHeight, 0, 0, width, height);

  const pixels = context.getImageData(0, 0, width, height);
  const gray = new Uint8ClampedArray(width * height);
  for (let i = 0; i < gray.length; i++) {
    const p = i * 4;
    gray[i] = 0.299 * pixels.data[p] + 0.587 * pixels.data[p + 1] + 0.114 * pixels.data[p + 2];
  }
  const bits = atkinsonDither(adjustLevels(gray, tone), width, height);
  for (let i = 0; i < bits.length; i++) {
    const p = i * 4;
    pixels.data[p] = pixels.data[p + 1] = pixels.data[p + 2] = bits[i];
    pixels.data[p + 3] = 255;
  }
  context.putImageData(pixels, 0, 0);
  return canvas.toDataURL('image/png');
}
