import { eq } from 'drizzle-orm';
import * as FileSystem from 'expo-file-system/legacy';

import { dbManager } from '@database/db';
import { audiobookSchema } from '@database/schema';

const AUDIOBOOK_DIR = `${FileSystem.documentDirectory ?? ''}audiobooks`;

export const importAudiobook = async (options: {
  title: string;
  sourceUri: string;
  novelId?: number;
  chapterId?: number;
}): Promise<number> => {
  await FileSystem.makeDirectoryAsync(AUDIOBOOK_DIR, { intermediates: true });

  const safeName = options.title.replace(/[^a-zA-Z0-9._-]/g, '_');
  const destination = `${AUDIOBOOK_DIR}/${Date.now()}_${safeName}`;
  await FileSystem.copyAsync({ from: options.sourceUri, to: destination });

  const now = new Date().toISOString();
  const result = await dbManager.write(
    async tx =>
      await tx
        .insert(audiobookSchema)
        .values({
          title: options.title,
          filePath: destination,
          novelId: options.novelId ?? null,
          chapterId: options.chapterId ?? null,
          position: 0,
          importedAt: now,
        })
        .returning({ id: audiobookSchema.id })
        .get(),
  );

  return (result as { id: number } | undefined)?.id ?? 0;
};

export const getAudiobooks = async (novelId?: number) => {
  if (novelId === undefined) {
    return dbManager.select().from(audiobookSchema).all();
  }
  return dbManager
    .select()
    .from(audiobookSchema)
    .where(eq(audiobookSchema.novelId, novelId))
    .all();
};

export const updateAudiobookPosition = async (id: number, position: number) => {
  await dbManager.write(async tx => {
    await tx
      .update(audiobookSchema)
      .set({ position })
      .where(eq(audiobookSchema.id, id))
      .run();
  });
};
