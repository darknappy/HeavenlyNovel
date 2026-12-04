package expo.modules.nativefile

import java.io.ByteArrayOutputStream
import java.io.File
import java.io.FileInputStream
import java.nio.charset.Charset
import java.util.zip.Inflater

/**
 * Extracts plain text from a PDF using the standard Java tools only.
 *
 * This is a direct port of `PdfText.java` from the previous native Heavenly
 * Novel app, which read the text of local PDFs reliably: it inflated each
 * content stream with the platform [Inflater] and decoded the literal and hex
 * strings drawn by the text operators. Running it here keeps that behaviour
 * and moves the work off the JS thread, where the hand-written inflater was the
 * part that failed on some documents.
 */
object PdfTextExtractor {
    data class Chapter(val name: String, val text: String)

    data class Result(
        val title: String,
        val author: String,
        val pages: Int,
        val chapters: List<Chapter>,
    ) {
        fun toMap(): Map<String, Any> = mapOf(
            "title" to title,
            "author" to author,
            "pages" to pages,
            "chapters" to chapters.map { mapOf("name" to it.name, "text" to it.text) },
        )
    }

    private val LATIN: Charset = Charsets.ISO_8859_1
    private const val CHARS_PER_CHAPTER = 6000
    private const val MAX_PDF_BYTES = 96 * 1024 * 1024

    fun parse(file: File): Result {
        if (file.length() > MAX_PDF_BYTES) {
            throw IllegalArgumentException("El PDF es demasiado grande para importarlo.")
        }
        val data = readAll(file)
        val raw = String(data, LATIN)

        var title = pdfString(raw, "Title")
        if (title.isEmpty()) title = decodeLiteral(first(raw, "<dc:title>[\\s\\S]*?<rdf:li[^>]*>([^<]{1,300})</rdf:li>"))
        var author = pdfString(raw, "Author")
        if (author.isEmpty()) author = decodeLiteral(first(raw, "<dc:creator>[\\s\\S]*?<rdf:li[^>]*>([^<]{1,200})</rdf:li>"))
        val pages = count(raw, "/Type\\s*/Page\\b")

        val all = StringBuilder()
        val matcher = Regex("stream\\r?\\n").findAll(raw)
        for (match in matcher) {
            val start = match.range.last + 1
            val end = raw.indexOf("endstream", start)
            if (end < 0) break
            val dictionary = raw.substring(maxOf(0, match.range.first - 1500), match.range.first)
            if (dictionary.contains("/Encrypt")) continue
            var chunk = slice(data, start, end)
            if (dictionary.contains("FlateDecode")) {
                chunk = inflate(chunk) ?: continue
            } else if (dictionary.contains("/Filter")) {
                continue
            }
            val text = contentText(String(chunk, LATIN))
            if (text.isBlank()) continue
            all.append(text.trim()).append("\n\n")
        }

        return Result(title, author, pages, chunk(all.toString()))
    }

    // ------------------------------------------------------------ page text

    private fun contentText(source: String): String {
        val out = StringBuilder()
        val line = StringBuilder()
        var index = 0
        val length = source.length
        while (index < length) {
            val char = source[index]
            if (char == '(') {
                val literal = StringBuilder()
                index = readLiteral(source, index, literal)
                line.append(literal)
            } else if (char == '<' && index + 1 < length && source[index + 1] != '<') {
                val end = source.indexOf('>', index)
                if (end < 0) break
                line.append(decodeHex(source.substring(index + 1, end)))
                index = end + 1
            } else if (
                source.startsWith("Td", index) ||
                source.startsWith("TD", index) ||
                source.startsWith("T*", index)
            ) {
                flush(out, line)
                index += 2
            } else if (char == '\'' || char == '"') {
                flush(out, line)
                index++
            } else if (source.startsWith("TJ", index)) {
                if (line.isNotEmpty() && line.last() != ' ') line.append(' ')
                index += 2
            } else if (
                source.startsWith("Tj", index) ||
                source.startsWith("Tf", index) ||
                source.startsWith("Tc", index) ||
                source.startsWith("Tw", index)
            ) {
                index += 2
            } else {
                index++
            }
        }
        flush(out, line)
        return tidy(out.toString())
    }

    private fun flush(out: StringBuilder, line: StringBuilder) {
        val text = line.toString().replace(Regex("[ \\t]+"), " ").trim()
        if (text.isNotEmpty()) out.append(text).append('\n')
        line.setLength(0)
    }

    private fun readLiteral(source: String, start: Int, out: StringBuilder): Int {
        val bytes = ByteArrayOutputStream()
        var depth = 1
        var index = start + 1
        while (index < source.length && depth > 0) {
            val char = source[index]
            if (char == '\\' && index + 1 < source.length) {
                val escaped = source[index + 1]
                when {
                    escaped == 'n' -> { bytes.write('\n'.code); index += 2 }
                    escaped == 'r' -> { bytes.write('\r'.code); index += 2 }
                    escaped == 't' -> { bytes.write('\t'.code); index += 2 }
                    escaped == 'b' -> { bytes.write('\b'.code); index += 2 }
                    escaped == 'f' -> { bytes.write('\u000C'.code); index += 2 }
                    escaped == '(' || escaped == ')' || escaped == '\\' -> {
                        bytes.write(escaped.code)
                        index += 2
                    }
                    escaped == '\r' || escaped == '\n' -> {
                        index += 2
                        if (escaped == '\r' && index < source.length && source[index] == '\n') index++
                    }
                    escaped in '0'..'7' -> {
                        var value = 0
                        var digits = 0
                        index++
                        while (index < source.length && digits < 3 && source[index] in '0'..'7') {
                            value = value * 8 + (source[index] - '0')
                            index++
                            digits++
                        }
                        bytes.write(value and 0xff)
                    }
                    else -> { bytes.write(escaped.code); index += 2 }
                }
            } else if (char == '(') {
                depth++
                bytes.write('('.code)
                index++
            } else if (char == ')') {
                depth--
                if (depth > 0) bytes.write(')'.code)
                index++
            } else {
                bytes.write(char.code and 0xff)
                index++
            }
        }
        out.append(decode(bytes.toByteArray()))
        return index
    }

    private fun decode(bytes: ByteArray): String {
        if (bytes.isEmpty()) return ""
        if (bytes.size >= 2 && (bytes[0].toInt() and 0xFF) == 0xFE && (bytes[1].toInt() and 0xFF) == 0xFF) {
            return try {
                String(bytes, Charsets.UTF_16BE)
            } catch (_: Exception) {
                String(bytes, LATIN)
            }
        }
        return String(bytes, LATIN)
    }

    private fun decodeHex(hex: String): String {
        val clean = hex.replace(Regex("[^0-9a-fA-F]"), "")
        val length = clean.length / 2
        val bytes = ByteArray(length)
        try {
            for (index in 0 until length) {
                bytes[index] = Integer.parseInt(clean.substring(index * 2, index * 2 + 2), 16).toByte()
            }
        } catch (_: NumberFormatException) {
            // Keep the bytes decoded so far; a truncated hex string is harmless.
        }
        return decode(bytes)
    }

    private fun tidy(text: String): String {
        val out = StringBuilder()
        var last = '\n'
        for (char in text) {
            if (char == '\n') {
                if (last != '\n') out.append('\n')
                last = '\n'
            } else if (char.code >= 0x20 && char.code != 0x7F) {
                if (char == ' ' && (last == ' ' || last == '\n')) continue
                out.append(char)
                last = char
            }
        }
        return out.toString().replace(Regex("\n{3,}"), "\n\n").trim()
    }

    private fun chunk(text: String): List<Chapter> {
        val all = text.trim()
        if (all.length < 50) return emptyList()
        val chapters = mutableListOf<Chapter>()
        var start = 0
        var part = 1
        while (start < all.length) {
            var end = minOf(all.length, start + CHARS_PER_CHAPTER)
            if (end < all.length) {
                val paragraph = all.lastIndexOf("\n\n", end)
                if (paragraph > start + CHARS_PER_CHAPTER / 3) end = paragraph
            }
            val body = all.substring(start, end).trim()
            if (body.isNotEmpty()) chapters.add(Chapter("Parte $part", body))
            part++
            start = end
            while (start < all.length && all[start].isWhitespace()) start++
        }
        return chapters
    }

    // -------------------------------------------------------------- metadata

    private fun pdfString(source: String, key: String): String {
        val match = Regex("/$key\\s*\\(").find(source) ?: return ""
        val literal = StringBuilder()
        readLiteral(source, match.range.last, literal)
        return literal.toString().trim().take(300)
    }

    private fun decodeLiteral(value: String?): String {
        if (value.isNullOrBlank()) return ""
        return unescapeHtml(value).replace(Regex("\\s+"), " ").trim()
    }

    private fun unescapeHtml(value: String): String =
        value
            .replace("&nbsp;", " ", ignoreCase = true)
            .replace("&amp;", "&", ignoreCase = true)
            .replace("&lt;", "<", ignoreCase = true)
            .replace("&gt;", ">", ignoreCase = true)
            .replace("&quot;", "\"", ignoreCase = true)
            .replace(Regex("&#(x?)([0-9a-fA-F]+);")) { match ->
                val radix = if (match.groupValues[1].isNotEmpty()) 16 else 10
                val code = match.groupValues[2].toIntOrNull(radix) ?: 32
                String(Character.toChars(code))
            }

    private fun first(text: String, regex: String): String? =
        Regex(regex).find(text)?.groupValues?.get(1)

    private fun count(text: String, regex: String): Int = Regex(regex).findAll(text).count()

    // ----------------------------------------------------------------- bytes

    private fun slice(data: ByteArray, from: Int, to: Int): ByteArray {
        val start = maxOf(0, minOf(from, data.size))
        val end = maxOf(start, minOf(to, data.size))
        return data.copyOfRange(start, end)
    }

    private fun inflate(input: ByteArray): ByteArray? = inflate(input, false) ?: inflate(input, true)

    private fun inflate(input: ByteArray, nowrap: Boolean): ByteArray? {
        return try {
            val inflater = Inflater(nowrap)
            inflater.setInput(input)
            val output = ByteArrayOutputStream()
            val buffer = ByteArray(16384)
            while (!inflater.finished()) {
                val length = inflater.inflate(buffer)
                if (length == 0) {
                    if (inflater.needsInput() || inflater.needsDictionary()) break
                }
                output.write(buffer, 0, length)
            }
            inflater.end()
            output.toByteArray()
        } catch (_: Exception) {
            null
        }
    }

    private fun readAll(file: File): ByteArray {
        FileInputStream(file).use { input ->
            val output = ByteArrayOutputStream()
            val buffer = ByteArray(65536)
            var read: Int
            while (input.read(buffer).also { read = it } > 0) {
                output.write(buffer, 0, read)
            }
            return output.toByteArray()
        }
    }
}
