/** Downscales a picked photo to a JPEG data URL (long side ≤ 1280 px) so a
 *  ticket stays well under the server's 3 MB photo limit on any connection */
const MAX_SIDE = 1280;
const JPEG_QUALITY = 0.82;

function drawToJpeg(source: CanvasImageSource, width: number, height: number): string {
  const scale = Math.min(1, MAX_SIDE / Math.max(width, height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));
  canvas.getContext('2d')?.drawImage(source, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL('image/jpeg', JPEG_QUALITY);
}

/** Favicon-free <img> decode — ignores EXIF orientation */
function viaImageElement(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(drawToJpeg(img, img.naturalWidth, img.naturalHeight));
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Не удалось прочитать фото'));
    };
    img.src = url;
  });
}

export async function compressImage(file: File): Promise<string> {
  // createImageBitmap honours the EXIF rotation of phone cameras.
  // 'from-image' is the current spec spelling; older engines only accept 'fromImage'
  if (typeof createImageBitmap === 'function') {
    for (const spelling of ['from-image', 'fromImage']) {
      try {
        const bitmap = await createImageBitmap(file, { imageOrientation: spelling } as ImageBitmapOptions);
        const result = drawToJpeg(bitmap, bitmap.width, bitmap.height);
        bitmap.close();
        return result;
      } catch {
        // try the next spelling
      }
    }
  }
  return viaImageElement(file);
}
