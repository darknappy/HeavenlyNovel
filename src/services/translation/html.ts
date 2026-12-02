import { load } from 'cheerio';

import { translateTexts } from './providers';
import type { TranslationSettings } from './types';
import { hasTranslatableText, preserveWhitespace } from './utils';

const SKIPPED_TAGS = new Set([
  'script',
  'style',
  'code',
  'pre',
  'textarea',
  'svg',
  'math',
]);

interface DomNode {
  type: string;
  name?: string;
  data?: string;
  children?: DomNode[];
}

const collectTextNodes = (node: DomNode, nodes: DomNode[]) => {
  if (node.type === 'text') {
    if (node.data && hasTranslatableText(node.data)) {
      nodes.push(node);
    }
    return;
  }

  if (
    (node.type === 'tag' || node.type === 'script' || node.type === 'style') &&
    node.name &&
    SKIPPED_TAGS.has(node.name.toLowerCase())
  ) {
    return;
  }

  for (const child of node.children ?? []) {
    collectTextNodes(child, nodes);
  }
};

export const translateHtml = async (
  html: string,
  settings: TranslationSettings,
): Promise<string> => {
  const $ = load(html, undefined, false);
  const root = $.root()[0] as unknown as DomNode;
  const nodes: DomNode[] = [];
  collectTextNodes(root, nodes);

  if (nodes.length === 0) {
    return html;
  }

  const translated = await translateTexts(
    nodes.map(node => node.data ?? ''),
    settings,
  );

  nodes.forEach((node, index) => {
    const value = translated[index];
    if (value) {
      node.data = preserveWhitespace(node.data ?? '', value);
    }
  });

  return $.html();
};
