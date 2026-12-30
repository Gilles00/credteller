// The phone of a main admin: it scans the picture on the page, and shows codes.
import { createHmac } from 'node:crypto';

import type { Page } from '@playwright/test';
import { decodeQR } from 'qr/decode.js';

export const picture = (page: Page) => page.getByRole('img', { name: 'Picture to scan with your authenticator app' });

/** What a phone reads in the picture, from how it looks on the screen. */
export async function scan(page: Page): Promise<string> {
  const png = (await picture(page).screenshot()).toString('base64');
  const { width, height, data } = await page.evaluate(async (base64) => {
    const image = new Image();
    image.src = `data:image/png;base64,${base64}`;
    await image.decode();
    const canvas = document.createElement('canvas');
    [canvas.width, canvas.height] = [image.width, image.height];
    const context = canvas.getContext('2d');
    if (!context) throw new Error('no canvas');
    context.drawImage(image, 0, 0);
    return {
      width: image.width,
      height: image.height,
      data: [...context.getImageData(0, 0, image.width, image.height).data],
    };
  }, png);
  // Some apps can't read a light picture on a dark page, but this one can.
  if ((data[0] ?? 0) < 200) throw new Error('the edge of the picture is dark');
  return decodeQR({ width, height, data: Uint8Array.from(data) });
}

const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

/** The code that the app shows now, or some steps of 30 seconds later (RFC 6238), worked out from the scanned address. */
export function codeOf(address: string, steps = 0): string {
  const secret = new URL(address).searchParams.get('secret') ?? '';
  const bits = Array.from(secret, (letter) => LETTERS.indexOf(letter).toString(2).padStart(5, '0')).join('');
  const key = Buffer.from((bits.match(/.{8}/g) ?? []).map((byte) => parseInt(byte, 2)));
  const count = Buffer.alloc(8);
  count.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30_000) + steps));
  const mac = createHmac('sha1', key).update(count).digest();
  return String((mac.readUInt32BE((mac.at(-1) ?? 0) & 15) & 0x7fffffff) % 1_000_000).padStart(6, '0');
}
