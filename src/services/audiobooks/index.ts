import { eq } from 'drizzle-orm';

import { dbManager } from '@database/db';
import { audiobookSchema } from '@database/schema';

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
