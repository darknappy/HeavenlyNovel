import { parseOpdsFeed, resolveOpdsUrl } from '../parse';

const BASE = 'https://kavita.example.com:5000/api/Opds/TESTKEY/';

const rootFeedXml = `<?xml version="1.0" encoding="utf-8"?>
<feed xmlns="http://www.w3.org/2005/Atom" xmlns:opds="http://opds-spec.org/2010/catalog">
  <id>tag:kavita.example.com,2024:opds-root</id>
  <title>Kavita OPDS</title>
  <updated>2024-05-01T10:00:00Z</updated>
  <link rel="self" href="/api/Opds/TESTKEY/" type="application/atom+xml;profile=opds-catalog;kind=navigation" />
  <link rel="start" href="/api/Opds/TESTKEY/" type="application/atom+xml;profile=opds-catalog;kind=navigation" />
  <link rel="search" href="/api/Opds/TESTKEY/search?query={searchTerms}" type="application/opensearchdescription+xml" />
  <link rel="next" href="/api/Opds/TESTKEY/?page=2" type="application/atom+xml;profile=opds-catalog;kind=navigation" />
  <entry>
    <id>tag:kavita.example.com,2024:library-1</id>
    <title>Libros</title>
    <updated>2024-05-01T10:00:00Z</updated>
    <link rel="http://opds-spec.org/image/thumbnail" href="/api/Opds/TESTKEY/libraries/1/thumb" type="image/jpeg" />
    <link rel="http://opds-spec.org/image" href="/api/Opds/TESTKEY/libraries/1/cover" type="image/jpeg" />
    <link rel="subsection" href="/api/Opds/TESTKEY/libraries/1" type="application/atom+xml;profile=opds-catalog;kind=navigation" />
  </entry>
  <entry>
    <id>tag:kavita.example.com,2024:library-2</id>
    <title>Manga</title>
    <link href="libraries/2" type="application/atom+xml;profile=opds-catalog;kind=navigation" />
  </entry>
</feed>`;

const seriesFeedXml = `<?xml version="1.0" encoding="utf-8"?>
<feed xmlns="http://www.w3.org/2005/Atom" xmlns:opds="http://opds-spec.org/2010/catalog" xmlns:atom="http://www.w3.org/2005/Atom">
  <id>tag:kavita.example.com,2024:series-42</id>
  <title>La serie</title>
  <link rel="self" href="/api/Opds/TESTKEY/series/42" type="application/atom+xml;profile=opds-catalog;kind=acquisition" />
  <entry>
    <id>tag:kavita.example.com,2024:book-1</id>
    <title>Volumen 1</title>
    <published>2023-01-15T00:00:00Z</published>
    <updated>2024-02-01T00:00:00Z</updated>
    <summary>Primer volumen de la serie.</summary>
    <atom:author><atom:name>Ana Autora</atom:name></atom:author>
    <author><name>Bob Escritor</name></author>
    <link rel="http://opds-spec.org/image/thumbnail" href="/api/Opds/TESTKEY/books/1/thumb.jpg" type="image/jpeg" />
    <link rel="http://opds-spec.org/image" href="../covers/1.jpg" type="image/jpeg" />
    <link rel="acquisition" href="/api/Opds/TESTKEY/books/1/download" type="application/epub+zip" title="EPUB" />
    <atom:link rel="acquisition" href="/api/Opds/TESTKEY/books/1/volume1.pdf" type="application/pdf" />
    <link rel="acquisition" href="/api/Opds/TESTKEY/books/1/volume1.cbz" type="application/x-cbr" />
  </entry>
  <entry>
    <id>tag:kavita.example.com,2024:book-2</id>
    <title>Volumen 2</title>
    <opds:author><opds:name>Carol</opds:name></opds:author>
    <link rel="acquisition" href="https://kavita.example.com:5000/api/Opds/TESTKEY/books/2/download.epub" type="application/octet-stream" />
    <opds:accesspoint>
      <link rel="" href="/api/Opds/TESTKEY/books/2/stream.pdf" type="application/pdf" />
    </opds:accesspoint>
  </entry>
</feed>`;

describe('parseOpdsFeed', () => {
  it('parses a Kavita-style root catalog with navigation entries', () => {
    const feed = parseOpdsFeed(rootFeedXml, BASE);

    expect(feed.title).toBe('Kavita OPDS');
    expect(feed.links.map(link => link.rel)).toContain('self');
    expect(feed.nextUrl).toBe(
      'https://kavita.example.com:5000/api/Opds/TESTKEY/?page=2',
    );
    // The search template keeps its {searchTerms} token after resolution.
    expect(feed.searchUrl).toBe(
      'https://kavita.example.com:5000/api/Opds/TESTKEY/search?query={searchTerms}',
    );
    expect(feed.entries).toHaveLength(2);

    const [library, manga] = feed.entries;
    expect(library.title).toBe('Libros');
    expect(library.navigationUrl).toBe(
      'https://kavita.example.com:5000/api/Opds/TESTKEY/libraries/1',
    );
    expect(library.coverUrl).toBe(
      'https://kavita.example.com:5000/api/Opds/TESTKEY/libraries/1/cover',
    );
    expect(library.thumbnailUrl).toBe(
      'https://kavita.example.com:5000/api/Opds/TESTKEY/libraries/1/thumb',
    );
    expect(library.downloads).toEqual([]);

    // A relative navigation href without rel is resolved against the base.
    expect(manga.navigationUrl).toBe(
      'https://kavita.example.com:5000/api/Opds/TESTKEY/libraries/2',
    );
  });

  it('parses book entries with EPUB/PDF downloads, covers and authors', () => {
    const feed = parseOpdsFeed(
      seriesFeedXml,
      'https://kavita.example.com:5000/api/Opds/TESTKEY/series/42',
    );

    expect(feed.title).toBe('La serie');
    const [volume1, volume2] = feed.entries;

    expect(volume1.id).toContain('book-1');
    expect(volume1.authors).toEqual(['Ana Autora', 'Bob Escritor']);
    expect(volume1.summary).toBe('Primer volumen de la serie.');
    expect(volume1.published).toBe('2023-01-15T00:00:00Z');
    expect(volume1.updated).toBe('2024-02-01T00:00:00Z');
    expect(volume1.coverUrl).toBe(
      'https://kavita.example.com:5000/api/Opds/TESTKEY/covers/1.jpg',
    );
    expect(volume1.thumbnailUrl).toBe(
      'https://kavita.example.com:5000/api/Opds/TESTKEY/books/1/thumb.jpg',
    );
    // EPUB and PDF acquisition links (incl. atom:link) are kept, CBZ is not.
    expect(volume1.downloads).toEqual([
      {
        href: 'https://kavita.example.com:5000/api/Opds/TESTKEY/books/1/download',
        type: 'application/epub+zip',
      },
      {
        href: 'https://kavita.example.com:5000/api/Opds/TESTKEY/books/1/volume1.pdf',
        type: 'application/pdf',
      },
    ]);
    expect(volume1.navigationUrl).toBeUndefined();

    // Extension-based classification and opds:accesspoint fallback.
    expect(volume2.authors).toEqual(['Carol']);
    expect(volume2.downloads).toEqual([
      {
        href: 'https://kavita.example.com:5000/api/Opds/TESTKEY/books/2/download.epub',
        type: 'application/octet-stream',
      },
      {
        href: 'https://kavita.example.com:5000/api/Opds/TESTKEY/books/2/stream.pdf',
        type: 'application/pdf',
      },
    ]);
  });

  it('parses categories, series, language, publisher and schema rating', () => {
    const xml = `<?xml version="1.0"?>
<feed xmlns="http://www.w3.org/2005/Atom" xmlns:dc="http://purl.org/dc/terms/" xmlns:schema="https://schema.org/">
  <title>Meta</title>
  <entry>
    <id>book-meta</id>
    <title>El viaje</title>
    <category term="fantasy" label="Fantasía" />
    <category term="magic" />
    <series>La saga #3</series>
    <dc:language>Español</dc:language>
    <publisher>Editorial Sur</publisher>
    <schema:rating value="4.5" count="128" />
    <link rel="acquisition" href="/books/1/download" type="application/epub+zip" />
  </entry>
  <entry>
    <id>book-series-link</id>
    <title>Segundo</title>
    <link rel="http://opds-spec.org/series" title="Crónicas #2" href="/series/9" type="application/atom+xml" />
    <schema:rating>3,5</schema:rating>
  </entry>
</feed>`;
    const feed = parseOpdsFeed(
      xml,
      'https://kavita.example.com:5000/api/Opds/KEY/',
    );

    const [first, second] = feed.entries;
    expect(first.categories).toEqual(['Fantasía', 'magic']);
    expect(first.series).toEqual({ name: 'La saga', position: '3' });
    expect(first.language).toBe('Español');
    expect(first.publisher).toBe('Editorial Sur');
    expect(first.rating).toEqual({ value: 4.5, count: 128 });

    expect(second.series).toEqual({ name: 'Crónicas', position: '2' });
    expect(second.rating).toEqual({ value: 3.5 });
  });

  it('keeps hrefs raw when no base URL is given', () => {
    const feed = parseOpdsFeed(rootFeedXml);
    expect(feed.entries[1]?.navigationUrl).toBe('libraries/2');
  });

  it('returns an empty feed for empty or non-feed input', () => {
    expect(parseOpdsFeed('')).toEqual({ links: [], entries: [] });
    expect(parseOpdsFeed('<html><body>nope</body></html>')).toEqual({
      links: [],
      entries: [],
    });
  });
});

describe('resolveOpdsUrl', () => {
  it('resolves relative hrefs and preserves template tokens', () => {
    expect(resolveOpdsUrl('../covers/1.jpg', BASE + 'series/42')).toBe(
      'https://kavita.example.com:5000/api/Opds/TESTKEY/covers/1.jpg',
    );
    expect(resolveOpdsUrl('/search?q={searchTerms}&count={count}', BASE)).toBe(
      'https://kavita.example.com:5000/search?q={searchTerms}&count={count}',
    );
    expect(resolveOpdsUrl('https://other.example/a b.epub', BASE)).toBe(
      'https://other.example/a%20b.epub',
    );
  });
});
