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
  'nav',
  'footer',
  'header',
  'aside',
  'form',
  'button',
  'input',
  'select',
  'option',
  'noscript',
  'iframe',
  'canvas',
  'template',
]);

const JUNK_CLASS_PATTERN =
  /(?:^|\s)(?:ad[sx]?|adsbygoogle|sidebar|footer|header|navbar|nav-bar|menu|breadcrumb|pagination|comment|share|social|related|recommended)(?:$|\s)/i;

const isJunkElement = (node: DomNode): boolean => {
  const attribs = (node as { attribs?: Record<string, string> }).attribs;
  if (!attribs) return false;
  if (attribs.hidden !== undefined || attribs['aria-hidden'] === 'true') {
    return true;
  }
  const className = attribs.class ?? '';
  const id = attribs.id ?? '';
  if (JUNK_CLASS_PATTERN.test(className) || JUNK_CLASS_PATTERN.test(id)) {
    return true;
  }
  return false;
};

interface DomNode {
  type: string;
  name?: string;
  data?: string;
  children?: DomNode[];
  attribs?: Record<string, string>;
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

  if (node.type === 'tag' && isJunkElement(node)) {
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
