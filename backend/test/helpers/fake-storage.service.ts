/**
 * Drop-in for StorageService via overrideProvider(StorageService).useValue(new FakeStorageService()).
 * Keeps objects in memory; never touches the network.
 */
export class FakeStorageService {
  readonly objects = new Map<string, { body: Buffer; contentType: string }>();
  /** When set, putObject rejects with it (simulates an outage). */
  putError: Error | null = null;
  readonly deleted: string[] = [];

  isConfigured(): boolean {
    return true;
  }

  publicUrl(key: string): string {
    return `http://storage.test/astro-products/${key}`;
  }

  ensureBucket(): Promise<void> {
    return Promise.resolve();
  }

  putObject(key: string, body: Buffer, contentType: string): Promise<void> {
    if (this.putError) return Promise.reject(this.putError);
    this.objects.set(key, { body, contentType });
    return Promise.resolve();
  }

  getObject(key: string): Promise<{ body: Buffer; contentType: string }> {
    const obj = this.objects.get(key);
    return obj
      ? Promise.resolve(obj)
      : Promise.reject(new Error(`NoSuchKey: ${key}`));
  }

  deleteObjects(keys: string[]): Promise<void> {
    for (const k of keys) {
      this.objects.delete(k);
      this.deleted.push(k);
    }
    return Promise.resolve();
  }

  reset(): void {
    this.objects.clear();
    this.deleted.length = 0;
    this.putError = null;
  }
}

/** Smallest byte sequences that pass the magic-byte check. */
export const PNG_BYTES = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  Buffer.alloc(32, 1),
]);
export const JPEG_BYTES = Buffer.concat([
  Buffer.from([0xff, 0xd8, 0xff, 0xe0]),
  Buffer.alloc(32, 2),
]);
export const WEBP_BYTES = Buffer.concat([
  Buffer.from('RIFF'),
  Buffer.from([0x24, 0, 0, 0]),
  Buffer.from('WEBPVP8 '),
  Buffer.alloc(24, 3),
]);
export const GIF_BYTES = Buffer.concat([
  Buffer.from('GIF89a'),
  Buffer.alloc(32, 4),
]);
