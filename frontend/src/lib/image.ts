/**
 * Réduit une photo avant l'envoi : plus rapide sur un petit réseau, et la position GPS cachée
 * dans l'image disparaît. Un fichier illisible comme image est rendu tel quel.
 */
export async function shrink(file: File, max: number, square = false): Promise<File> {
  if (!file.type.startsWith('image/')) return file;
  const image = await createImageBitmap(file).catch(() => null);
  if (!image) return file;
  const side = Math.min(image.width, image.height);
  const [w, h] = square ? [side, side] : [image.width, image.height];
  const scale = Math.min(1, max / Math.max(w, h));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(w * scale);
  canvas.height = Math.round(h * scale);
  const context = canvas.getContext('2d')!;
  context.fillStyle = 'white'; // un fond transparent deviendrait noir en JPEG
  context.fillRect(0, 0, canvas.width, canvas.height);
  const [x, y] = [(image.width - w) / 2, (image.height - h) / 2];
  context.drawImage(image, x, y, w, h, 0, 0, canvas.width, canvas.height);
  const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, 'image/jpeg', 0.85));
  return blob
    ? new File([blob], file.name.replace(/\.\w+$/, '') + '.jpg', { type: blob.type })
    : file;
}
