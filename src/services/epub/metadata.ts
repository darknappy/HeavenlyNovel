import type { NovelInfo } from '@database/types';
import type { EpubExportMetadata } from '@modules/nitro-epub';
import NativeFile from '@modules/native-file';
import type { Plugin } from '@plugins/types';
import { downloadFile } from '@plugins/helpers/fetch';
import { decodeHtmlEntities } from '@services/translation/utils';
import { getLanguageTag } from '@utils/constants/languages';
import { NOVEL_STORAGE } from '@utils/Storages';

type CoverRequestInit = Parameters<typeof downloadFile>[2];

interface BuildEpubMetadataOptions {
  novel: NovelInfo;
  coverPath: string;
  fallbackLanguage: string;
  plugin?: Pick<Plugin, 'lang' | 'site'>;
  stylesheet: string;
  javascript: string;
}

export const htmlToPlainText = (html?: string | null): string => {
  if (!html) {
    return '';
  }

  return decodeHtmlEntities(
    html
      .replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi, '')
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<\/(?:p|div|li|h[1-6])>/gi, '\n')
      .replace(/<[^>]*>/g, ''),
  )
    .replace(/\u00a0/g, ' ')
    .replace(/\r\n?/g, '\n')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
};

const MAX_DESCRIPTION_LENGTH = 500;

export const truncateDescription = (description: string): string => {
  if (description.length <= MAX_DESCRIPTION_LENGTH) {
    return description;
  }

  const cutoff = description.slice(0, MAX_DESCRIPTION_LENGTH).trimEnd();
  const lastBreak = Math.max(cutoff.lastIndexOf(' '), cutoff.lastIndexOf('\n'));
  const visible =
    lastBreak > MAX_DESCRIPTION_LENGTH / 2
      ? cutoff.slice(0, lastBreak).trimEnd()
      : cutoff;

  return `${visible}...`;
};

export const splitGenres = (genres?: string | null): string[] => {
  if (!genres) {
    return [];
  }

  const seen = new Set<string>();
  return genres
    .split(/[,;]/)
    .map(genre => genre.trim())
    .filter(genre => {
      if (!genre) {
        return false;
      }
      const key = genre.toLowerCase();
      if (seen.has(key)) {
        return false;
      }
      seen.add(key);
      return true;
    });
};

/**
 * The EPUB exporter only reads local files, so remote covers have to be
 * downloaded first. Reuse the location the app already uses for novel covers,
 * which also repairs novels whose cover download failed when they were added.
 */
export const resolveNovelCoverPath = async (
  novel: NovelInfo,
  imageRequestInit?: CoverRequestInit,
): Promise<string> => {
  const cover = novel.cover?.trim();
  if (!cover) {
    return '';
  }
  if (!/^https?:\/\//i.test(cover)) {
    return cover;
  }

  const novelDir = `${NOVEL_STORAGE}/${novel.pluginId}/${novel.id}`;
  const coverPath = `${novelDir}/cover.png`;
  const coverUri = `file://${coverPath}`;

  try {
    await NativeFile.mkdir(novelDir);
    await downloadFile(cover, coverPath, imageRequestInit);
    return coverUri;
  } catch {
    const hasLocalCover = await NativeFile.exists(coverPath).catch(() => false);
    return hasLocalCover ? coverUri : '';
  }
};

// The library stores `unknown` when a source has no author; exporting that
// placeholder as a creator is worse than omitting it.
const normalizeAuthor = (author?: string | null): string => {
  const trimmed = author?.trim() ?? '';
  return /^unknown$/i.test(trimmed) ? '' : trimmed;
};

export const buildEpubMetadata = ({
  novel,
  coverPath,
  fallbackLanguage,
  plugin,
  stylesheet,
  javascript,
}: BuildEpubMetadataOptions): EpubExportMetadata => {
  const metadata: EpubExportMetadata = {
    title: novel.name,
    language:
      getLanguageTag(plugin?.lang) ?? getLanguageTag(fallbackLanguage) ?? 'en',
    coverPath,
    description: truncateDescription(htmlToPlainText(novel.summary)),
    author: normalizeAuthor(novel.author),
    bookId: `urn:lnreader:${novel.pluginId}:${novel.id}`,
    stylesheet,
    javascript,
  };

  const artist = novel.artist?.trim();
  if (artist) {
    metadata.artist = artist;
  }

  const status = novel.status?.trim();
  if (status) {
    metadata.status = status;
  }

  const genres = splitGenres(novel.genres);
  if (genres.length > 0) {
    metadata.genres = genres;
  }

  const source = plugin?.site?.trim();
  if (source) {
    metadata.source = source;
  }

  return metadata;
};
