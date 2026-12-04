import { eq } from 'drizzle-orm';

import { dbManager } from '@database/db';
import { glossarySchema } from '@database/schema';

export const getGlossary = async (novelId: number) =>
  dbManager
    .select()
    .from(glossarySchema)
    .where(eq(glossarySchema.novelId, novelId))
    .all();

export const addGlossaryEntry = async (entry: {
  novelId: number;
  source: string;
  target: string;
  type?: string;
  notes?: string;
}) => {
  const now = new Date().toISOString();
  await dbManager.write(async tx => {
    await tx
      .insert(glossarySchema)
      .values({
        novelId: entry.novelId,
        source: entry.source,
        target: entry.target,
        type: entry.type ?? 'name',
        notes: entry.notes ?? null,
        createdAt: now,
      })
      .run();
  });
};

export const updateGlossaryEntry = async (
  id: number,
  patch: { source?: string; target?: string; type?: string; notes?: string },
) => {
  await dbManager.write(async tx => {
    await tx
      .update(glossarySchema)
      .set(patch)
      .where(eq(glossarySchema.id, id))
      .run();
  });
};

export const deleteGlossaryEntry = async (id: number) => {
  await dbManager.write(async tx => {
    await tx.delete(glossarySchema).where(eq(glossarySchema.id, id)).run();
  });
};
