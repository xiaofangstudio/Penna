/** Read an image file into a data URL, downscaling very large photos so the document stays lean. */
export async function imageFileToDataUrl(file: File) {
  const raw = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error("读取图片失败"));
    reader.readAsDataURL(file);
  });
  const bitmap = await new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new window.Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error("图片解码失败"));
    image.src = raw;
  });
  const maxSide = 1400;
  if (bitmap.naturalWidth <= maxSide && raw.length <= 1_800_000) {
    return { src: raw, width: bitmap.naturalWidth, height: bitmap.naturalHeight };
  }
  const scale = Math.min(1, maxSide / bitmap.naturalWidth);
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.naturalWidth * scale);
  canvas.height = Math.round(bitmap.naturalHeight * scale);
  const context = canvas.getContext("2d");
  if (!context) return { src: raw, width: bitmap.naturalWidth, height: bitmap.naturalHeight };
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  return { src: canvas.toDataURL("image/jpeg", 0.9), width: canvas.width, height: canvas.height };
}
