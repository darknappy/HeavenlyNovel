#include "EpubDocuments.hpp"

#include <chrono>
#include <ctime>
#include <filesystem>
#include <iomanip>
#include <sstream>

namespace margelo::nitro::nitroepub {
namespace {

std::string xmlEscape(const std::string& value) {
  std::string escaped;
  escaped.reserve(value.size());
  for (const char character : value) {
    switch (character) {
      case '&':
        escaped += "&amp;";
        break;
      case '<':
        escaped += "&lt;";
        break;
      case '>':
        escaped += "&gt;";
        break;
      case '"':
        escaped += "&quot;";
        break;
      case '\'':
        escaped += "&apos;";
        break;
      default:
        escaped += character;
        break;
    }
  }
  return escaped;
}

std::string modifiedTimestamp() {
  const std::time_t now = std::chrono::system_clock::to_time_t(
      std::chrono::system_clock::now());
  std::tm utc{};
#ifdef _WIN32
  gmtime_s(&utc, &now);
#else
  gmtime_r(&now, &utc);
#endif
  std::ostringstream timestamp;
  timestamp << std::put_time(&utc, "%Y-%m-%dT%H:%M:%SZ");
  return timestamp.str();
}

} // namespace

std::string containerDocument() {
  return R"(<?xml version="1.0" encoding="UTF-8"?>
<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">
  <rootfiles>
    <rootfile full-path="EPUB/content.opf" media-type="application/oebps-package+xml"/>
  </rootfiles>
</container>
)";
}

std::string chapterDocument(const EpubArchiveChapter& chapter,
                            const std::string& body,
                            bool hasJavaScript) {
  const std::string title = xmlEscape(chapter.title);
  const std::string script =
      hasJavaScript ? R"(
    <script type="text/javascript" src="../script.js"></script>)"
                    : "";
  const std::string onLoad =
      hasJavaScript ? " onload=\"fnEpub()\"" : "";
  return R"(<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops">
  <head>
    <meta charset="UTF-8"/>
    <title>)" +
         title +
         R"(</title>
    <link rel="stylesheet" type="text/css" href="../styles.css"/>)" +
         script + R"(
  </head>
  <body data-novel-id=")" +
         xmlEscape(chapter.novelId) + R"(" data-chapter-id=")" +
         xmlEscape(chapter.chapterId) + R"(")" + onLoad + R"(>
    )" + body + R"(
  </body>
</html>
)";
}

std::string coverDocument(const EpubArchiveMetadata& metadata,
                          const EpubAsset& cover) {
  const std::string image =
      "../images/" +
      std::filesystem::path(cover.archivePath).filename().string();
  return R"(<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops">
  <head>
    <meta charset="UTF-8"/>
    <title>)" +
         xmlEscape(metadata.title) + R"(</title>
    <link rel="stylesheet" type="text/css" href="../styles.css"/>
  </head>
  <body epub:type="cover">
    <div style="margin: 0; padding: 0; text-align: center;">
      <img src=")" +
         xmlEscape(image) + R"(" alt=")" + xmlEscape(metadata.title) +
         R"(" style="max-height: 100%; max-width: 100%;"/>
    </div>
  </body>
</html>
)";
}

std::string navigationDocument(
    const EpubArchiveMetadata& metadata,
    const std::vector<EpubArchiveChapter>& chapters) {
  std::ostringstream items;
  for (std::size_t index = 0; index < chapters.size(); ++index) {
    items << "      <li><a href=\"text/chapter-" << index << ".xhtml\">"
          << xmlEscape(chapters[index].title) << "</a></li>\n";
  }
  return R"(<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops">
  <head><title>)" +
         xmlEscape(metadata.title) + R"(</title></head>
  <body>
    <nav epub:type="toc" id="toc">
      <h1>)" +
         xmlEscape(metadata.title) + R"(</h1>
      <ol>
)" + items.str() +
         R"(      </ol>
    </nav>
  </body>
</html>
)";
}

std::string ncxDocument(
    const EpubArchiveMetadata& metadata,
    const std::vector<EpubArchiveChapter>& chapters) {
  std::ostringstream points;
  for (std::size_t index = 0; index < chapters.size(); ++index) {
    points << "    <navPoint id=\"chapter-" << index
           << "\" playOrder=\"" << index + 1 << "\">\n"
           << "      <navLabel><text>"
           << xmlEscape(chapters[index].title) << "</text></navLabel>\n"
           << "      <content src=\"text/chapter-" << index
           << ".xhtml\"/>\n"
           << "    </navPoint>\n";
  }
  return R"(<?xml version="1.0" encoding="UTF-8"?>
<ncx xmlns="http://www.daisy.org/z3986/2005/ncx/" version="2005-1">
  <head><meta name="dtb:uid" content=")" +
         xmlEscape(metadata.bookId) + R"("/></head>
  <docTitle><text>)" +
         xmlEscape(metadata.title) + R"(</text></docTitle>
  <navMap>
)" + points.str() +
         R"(  </navMap>
</ncx>
)";
}

std::string packageDocument(
    const EpubArchiveMetadata& metadata,
    const std::vector<EpubArchiveChapter>& chapters,
    const std::vector<EpubAsset>& assets,
    const EpubAsset* cover,
    bool hasJavaScript) {
  std::ostringstream manifest;
  manifest << "    <item id=\"nav\" href=\"nav.xhtml\" "
              "media-type=\"application/xhtml+xml\" properties=\"nav\"/>\n"
           << "    <item id=\"ncx\" href=\"toc.ncx\" "
              "media-type=\"application/x-dtbncx+xml\"/>\n"
           << "    <item id=\"styles\" href=\"styles.css\" "
              "media-type=\"text/css\"/>\n";
  if (hasJavaScript) {
    manifest << "    <item id=\"script\" href=\"script.js\" "
                "media-type=\"text/javascript\"/>\n";
  }
  if (cover != nullptr) {
    manifest << "    <item id=\"cover-page\" href=\"text/cover.xhtml\" "
                "media-type=\"application/xhtml+xml\"/>\n"
             << "    <item id=\"cover-image\" href=\""
             << xmlEscape(cover->archivePath.substr(5))
             << "\" media-type=\"" << cover->mediaType
             << "\" properties=\"cover-image\"/>\n";
  }
  for (const EpubAsset& asset : assets) {
    manifest << "    <item id=\"" << asset.id << "\" href=\""
             << xmlEscape(asset.archivePath.substr(5))
             << "\" media-type=\"" << asset.mediaType << "\"/>\n";
  }
  for (std::size_t index = 0; index < chapters.size(); ++index) {
    manifest << "    <item id=\"chapter-" << index
             << "\" href=\"text/chapter-" << index
             << ".xhtml\" media-type=\"application/xhtml+xml\"";
    if (hasJavaScript) {
      manifest << " properties=\"scripted\"";
    }
    manifest << "/>\n";
  }

  std::ostringstream spine;
  if (cover != nullptr) {
    spine << "    <itemref idref=\"cover-page\"/>\n";
  }
  for (std::size_t index = 0; index < chapters.size(); ++index) {
    spine << "    <itemref idref=\"chapter-" << index << "\"/>\n";
  }

  const std::string language =
      metadata.language.empty() ? "en" : metadata.language;

  std::ostringstream metadataXml;
  metadataXml << "    <dc:identifier id=\"book-id\">"
              << xmlEscape(metadata.bookId) << "</dc:identifier>\n"
              << "    <dc:title>" << xmlEscape(metadata.title)
              << "</dc:title>\n"
              << "    <dc:language>" << xmlEscape(language)
              << "</dc:language>\n";
  if (!metadata.author.empty()) {
    metadataXml << "    <dc:creator>" << xmlEscape(metadata.author)
                << "</dc:creator>\n";
  }
  if (!metadata.artist.empty()) {
    metadataXml << "    <dc:contributor>" << xmlEscape(metadata.artist)
                << "</dc:contributor>\n";
  }
  if (!metadata.description.empty()) {
    metadataXml << "    <dc:description>" << xmlEscape(metadata.description)
                << "</dc:description>\n";
  }
  for (const std::string& genre : metadata.genres) {
    if (!genre.empty()) {
      metadataXml << "    <dc:subject>" << xmlEscape(genre)
                  << "</dc:subject>\n";
    }
  }
  if (!metadata.source.empty()) {
    metadataXml << "    <dc:source>" << xmlEscape(metadata.source)
                << "</dc:source>\n";
  }
  if (!metadata.status.empty()) {
    metadataXml << "    <meta property=\"heavenly:status\">"
                << xmlEscape(metadata.status) << "</meta>\n";
  }
  metadataXml << "    <meta property=\"dcterms:modified\">"
              << modifiedTimestamp() << "</meta>\n";
  if (cover != nullptr) {
    metadataXml << "    <meta name=\"cover\" content=\"cover-image\"/>\n";
  }

  std::ostringstream guide;
  if (cover != nullptr) {
    guide << "  <guide>\n"
          << "    <reference type=\"cover\" title=\"Cover\" "
             "href=\"text/cover.xhtml\"/>\n"
          << "  </guide>\n";
  }

  return R"(<?xml version="1.0" encoding="UTF-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="book-id" prefix="heavenly: urn:heavenly-novel:metadata" xml:lang=")" +
         xmlEscape(language) + R"(">
  <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
)" + metadataXml.str() +
         R"(  </metadata>
  <manifest>
)" + manifest.str() +
         R"(  </manifest>
  <spine toc="ncx">
)" + spine.str() +
         R"(  </spine>
)" + guide.str() +
         R"(</package>
)";
}

} // namespace margelo::nitro::nitroepub
