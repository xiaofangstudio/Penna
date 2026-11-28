export type BakedImage = {
  /** 可直接写进 image 节点 src 的 data URL；无变换时原样返回。 */
  src: string;
  /** 烘焙后的像素尺寸。 */
  width: number;
  height: number;
  /** 原图自然尺寸，用来计算等比高度。 */
  naturalWidth: number;
  naturalHeight: number;
};

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error("图片加载失败，无法旋转或翻转"));
    image.src = src;
  });
}

/**
 * 把旋转与翻转直接画进像素，再返回新的 data URL。
 * 这样导出的 docx 里就是所见即所得，不依赖 Word 不支持的自由变换。
 */
export async function bakeImageTransform(
  src: string,
  rotation: number,
  flipH: boolean,
  flipV: boolean,
): Promise<BakedImage> {
  const image = await loadImage(src);
  const naturalWidth = image.naturalWidth || image.width;
  const naturalHeight = image.naturalHeight || image.height;
  if (!naturalWidth || !naturalHeight) throw new Error("图片尺寸为 0，无法处理");
  const normalized = ((Math.round(rotation / 90) * 90) % 360 + 360) % 360;
  if (!normalized && !flipH && !flipV) {
    return { src, width: naturalWidth, height: naturalHeight, naturalWidth, naturalHeight };
  }
  const quarter = normalized % 180 !== 0;
  const canvas = document.createElement("canvas");
  canvas.width = quarter ? naturalHeight : naturalWidth;
  canvas.height = quarter ? naturalWidth : naturalHeight;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("当前环境不支持画布，无法旋转图片");
  context.translate(canvas.width / 2, canvas.height / 2);
  context.rotate((normalized * Math.PI) / 180);
  context.scale(flipH ? -1 : 1, flipV ? -1 : 1);
  context.drawImage(image, -naturalWidth / 2, -naturalHeight / 2, naturalWidth, naturalHeight);
  return {
    src: canvas.toDataURL("image/png"),
    width: canvas.width,
    height: canvas.height,
    naturalWidth,
    naturalHeight,
  };
}
