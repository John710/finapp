/**
 * FinApp — raster signature sniffing (the HomeHub lib/image-content.ts pattern):
 * only bytes whose magic actually is a raster image may be stored and served
 * as one; the declared upload type alone is never trusted.
 */
export function rasterContentType(bytes: Uint8Array): string | null {
  const data = Buffer.from(bytes);
  if (data.length >= 3 && data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff)
    return "image/jpeg";
  if (
    data.length >= 8 &&
    data.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
  )
    return "image/png";
  if (data.subarray(0, 6).toString() === "GIF87a" || data.subarray(0, 6).toString() === "GIF89a")
    return "image/gif";
  if (
    data.length >= 12 &&
    data.subarray(0, 4).toString() === "RIFF" &&
    data.subarray(8, 12).toString() === "WEBP"
  )
    return "image/webp";
  return null;
}
