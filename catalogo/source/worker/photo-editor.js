const model = '@cf/black-forest-labs/flux-2-klein-4b';
const limit = 5 * 1024 * 1024;

function imageType(bytes) {
  if (bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255) return 'image/jpeg';
  if (bytes[0] === 137 && String.fromCharCode(...bytes.slice(1, 4)) === 'PNG') return 'image/png';
  if (String.fromCharCode(...bytes.slice(0, 4)) === 'RIFF' &&
      String.fromCharCode(...bytes.slice(8, 12)) === 'WEBP') return 'image/webp';
  return '';
}

export async function editPhoto(request, env, reply, cors) {
  const error = (message, status) => reply(request, {error: message}, status);
  if (!env.AI) return error('O editor de fotos está indisponível no momento.', 503);
  if (Number(request.headers.get('content-length')) > limit + 8192) return error('A foto deve ter até 5 MB.', 413);

  let form;
  try { form = await request.formData(); }
  catch { return error('Envie uma foto e uma instrução válida.', 400); }
  const prompt = form.get('prompt');
  const image = form.get('image');
  if (typeof prompt !== 'string' || !prompt.trim() || prompt.length > 1500) {
    return error('Descreva a edição em até 1.500 caracteres.', 400);
  }
  if (!(image instanceof File) || !image.size || image.size > limit ||
      !imageType(new Uint8Array(await image.slice(0, 12).arrayBuffer()))) {
    return error('Escolha uma foto JPG, PNG ou WebP de até 5 MB.', 400);
  }

  const input = new FormData();
  input.set('prompt', prompt.trim());
  input.set('input_image_0', image, 'produto.jpg');
  for (const dimension of ['width', 'height']) {
    const value = Number(form.get(dimension));
    input.set(dimension, String(Number.isInteger(value) && value >= 256 && value <= 768 && value % 32 === 0 ? value : 512));
  }
  const multipart = new Response(input);
  try {
    const edited = await env.AI.run(model, {
      multipart: {body: multipart.body, contentType: multipart.headers.get('Content-Type')}
    });
    const encoded = edited?.image;
    if (!encoded || encoded.length > Math.ceil(limit / 3) * 4) {
      return error('O editor não retornou uma imagem utilizável. Tente outra instrução.', 502);
    }
    const bytes = Uint8Array.from(atob(encoded), char => char.charCodeAt(0));
    const type = imageType(bytes);
    if (!type || bytes.byteLength > limit) return error('O formato da imagem gerada é inválido.', 502);
    return cors(request, new Response(bytes, {headers: {'Content-Type': type, 'Cache-Control': 'no-store'}}));
  } catch (failure) {
    const code = failure?.status || failure?.statusCode;
    if (code === 429) return error('O editor atingiu o limite de uso. Tente mais tarde.', 429);
    return error('Não foi possível gerar a edição. Tente novamente.', 502);
  }
}
