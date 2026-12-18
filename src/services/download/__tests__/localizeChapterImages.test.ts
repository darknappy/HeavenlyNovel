import {
  localizeChapterImages,
  parseSrcset,
  resolveRemoteImageUrl,
} from '../localizeChapterImages';

const FOLDER = '/novels/source/1/1';
const SITE = 'https://source.example/novels/';

describe('parseSrcset', () => {
  it('parses width and density descriptors', () => {
    expect(parseSrcset('a.jpg 480w, b.jpg 2x')).toEqual([
      { url: 'a.jpg', descriptor: '480w' },
      { url: 'b.jpg', descriptor: '2x' },
    ]);
  });

  it('parses candidates without descriptors and trailing commas', () => {
    expect(parseSrcset('a.jpg, b.jpg')).toEqual([
      { url: 'a.jpg' },
      { url: 'b.jpg' },
    ]);
  });

  it('keeps commas inside data URI candidates', () => {
    expect(
      parseSrcset(
        'data:image/png;base64,AAAA 1x, https://cdn.example/b.jpg 2x',
      ),
    ).toEqual([
      { url: 'data:image/png;base64,AAAA', descriptor: '1x' },
      { url: 'https://cdn.example/b.jpg', descriptor: '2x' },
    ]);
  });

  it('returns an empty list for an empty srcset', () => {
    expect(parseSrcset('')).toEqual([]);
    expect(parseSrcset('  , ')).toEqual([]);
  });
});

describe('resolveRemoteImageUrl', () => {
  it('resolves absolute, relative and protocol-relative URLs', () => {
    expect(resolveRemoteImageUrl('https://cdn.example/a.jpg', SITE)).toBe(
      'https://cdn.example/a.jpg',
    );
    expect(resolveRemoteImageUrl('/img/a.jpg', SITE)).toBe(
      'https://source.example/img/a.jpg',
    );
    expect(resolveRemoteImageUrl('//cdn.example/a.jpg', SITE)).toBe(
      'https://cdn.example/a.jpg',
    );
    expect(
      resolveRemoteImageUrl('//cdn.example/a.jpg', 'http://source.example/'),
    ).toBe('http://cdn.example/a.jpg');
  });

  it('falls back to https for protocol-relative URLs without a valid site', () => {
    expect(resolveRemoteImageUrl('//cdn.example/a.jpg')).toBe(
      'https://cdn.example/a.jpg',
    );
    expect(resolveRemoteImageUrl('//cdn.example/a.jpg', 'not a url')).toBe(
      'https://cdn.example/a.jpg',
    );
  });

  it('rejects inline, local and unresolvable references', () => {
    expect(resolveRemoteImageUrl('data:image/png;base64,AAAA', SITE)).toBe(
      undefined,
    );
    expect(resolveRemoteImageUrl('blob:https://source.example/1', SITE)).toBe(
      undefined,
    );
    expect(resolveRemoteImageUrl('file:///tmp/a.jpg', SITE)).toBe(undefined);
    expect(resolveRemoteImageUrl('relative.jpg')).toBe(undefined);
    expect(resolveRemoteImageUrl('  ', SITE)).toBe(undefined);
  });
});

describe('localizeChapterImages', () => {
  const makeDownloader = () => jest.fn().mockResolvedValue(undefined);

  it('rewrites src and srcset, downloading each unique URL once', async () => {
    const downloadImage = makeDownloader();
    const html = await localizeChapterImages(
      '<img src="https://cdn.example/a.jpg" ' +
        'srcset="https://cdn.example/a.jpg 480w, https://cdn.example/b.jpg 800w">',
      { site: SITE, folder: FOLDER, downloadImage },
    );

    expect(downloadImage).toHaveBeenCalledTimes(2);
    expect(downloadImage).toHaveBeenCalledWith(
      'https://cdn.example/a.jpg',
      `${FOLDER}/0.b64.png`,
      undefined,
    );
    expect(downloadImage).toHaveBeenCalledWith(
      'https://cdn.example/b.jpg',
      `${FOLDER}/1.b64.png`,
      undefined,
    );
    expect(html).toContain(`src="file://${FOLDER}/0.b64.png"`);
    expect(html).toContain(
      `srcset="file://${FOLDER}/0.b64.png 480w, file://${FOLDER}/1.b64.png 800w"`,
    );
  });

  it('resolves relative and protocol-relative URLs against the plugin site', async () => {
    const downloadImage = makeDownloader();
    const html = await localizeChapterImages(
      '<img src="/img/a.jpg"><img src="//cdn.example/b.jpg">',
      { site: SITE, folder: FOLDER, downloadImage },
    );

    expect(downloadImage).toHaveBeenCalledWith(
      'https://source.example/img/a.jpg',
      `${FOLDER}/0.b64.png`,
      undefined,
    );
    expect(downloadImage).toHaveBeenCalledWith(
      'https://cdn.example/b.jpg',
      `${FOLDER}/1.b64.png`,
      undefined,
    );
    expect(html).toContain(`src="file://${FOLDER}/0.b64.png"`);
    expect(html).toContain(`src="file://${FOLDER}/1.b64.png"`);
  });

  it('promotes a localized data-src when src is missing or a placeholder', async () => {
    const downloadImage = makeDownloader();
    const html = await localizeChapterImages(
      '<img data-src="https://cdn.example/a.jpg">' +
        '<img src="data:image/gif;base64,R0lGOD" data-original="https://cdn.example/b.jpg">',
      { site: SITE, folder: FOLDER, downloadImage },
    );

    expect(downloadImage).toHaveBeenCalledTimes(2);
    expect(html).toContain(
      `data-src="file://${FOLDER}/0.b64.png" src="file://${FOLDER}/0.b64.png"`,
    );
    expect(html).toContain(
      `src="file://${FOLDER}/1.b64.png" data-original="file://${FOLDER}/1.b64.png"`,
    );
  });

  it('rewrites picture source srcset candidates', async () => {
    const downloadImage = makeDownloader();
    const html = await localizeChapterImages(
      '<picture><source srcset="https://cdn.example/a.webp 1x">' +
        '<img src="https://cdn.example/a.jpg"></picture>',
      { site: SITE, folder: FOLDER, downloadImage },
    );

    expect(downloadImage).toHaveBeenCalledTimes(2);
    expect(html).toContain(`srcset="file://${FOLDER}/0.b64.png 1x"`);
    expect(html).toContain(`src="file://${FOLDER}/1.b64.png"`);
  });

  it('keeps the remote reference and alt text when one image fails to download', async () => {
    const downloadImage = jest
      .fn()
      .mockRejectedValueOnce(new Error('HTTP 404'))
      .mockResolvedValue(undefined);
    const html = await localizeChapterImages(
      '<img src="https://cdn.example/missing.jpg" alt="cover">' +
        '<img src="https://cdn.example/ok.jpg">',
      { site: SITE, folder: FOLDER, downloadImage },
    );

    expect(html).toContain('src="https://cdn.example/missing.jpg"');
    expect(html).toContain('alt="cover"');
    expect(html).toContain(`src="file://${FOLDER}/1.b64.png"`);
  });

  it('leaves inline data images untouched and forwards the image request init', async () => {
    const downloadImage = makeDownloader();
    const imageRequestInit = { headers: { Referer: SITE } };
    const html = await localizeChapterImages(
      '<img src="data:image/png;base64,AAAA">',
      { site: SITE, folder: FOLDER, downloadImage, imageRequestInit },
    );

    expect(downloadImage).not.toHaveBeenCalled();
    expect(html).toContain('data:image/png;base64,AAAA');
  });

  it('passes the plugin imageRequestInit to the downloader', async () => {
    const downloadImage = makeDownloader();
    const imageRequestInit = { headers: { Referer: SITE } };
    await localizeChapterImages('<img src="https://cdn.example/a.jpg">', {
      site: SITE,
      folder: FOLDER,
      downloadImage,
      imageRequestInit,
    });

    expect(downloadImage).toHaveBeenCalledWith(
      'https://cdn.example/a.jpg',
      `${FOLDER}/0.b64.png`,
      imageRequestInit,
    );
  });
});
