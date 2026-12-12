import { Node } from '@tiptap/core';

const parseSource = element => {
  try {
    const saved = JSON.parse(element.dataset.multicolumnSource ?? 'null');
    return saved && typeof saved.source === 'string' && Array.isArray(saved.parts)
      ? saved : null;
  } catch { return null; }
};

const parseInteger = element => {
  const value = Number(element.dataset.multicolCount ?? element.dataset.multicol);
  return Number.isSafeInteger(value) && value > 0 ? value : 2;
};

export const MultiColumn = Node.create({
  name: 'multiColumn',
  group: 'block',
  content: 'block+',
  defining: true,
  isolating: true,
  addAttributes: () => ({
    count: {
      default: 2,
      parseHTML: parseInteger,
      renderHTML: attributes => ({
        'data-multicol': String(attributes.count ?? 2),
        'data-multicol-count': String(attributes.count ?? 2),
      }),
    },
    starred: {
      default: false,
      parseHTML: element => element.hasAttribute('data-multicol-starred'),
      renderHTML: attributes => attributes.starred ? {'data-multicol-starred': ''} : {},
    },
    premulticolsOverride: {
      default: null,
      parseHTML: element => element.dataset.multicolumnPremulticols ?? null,
      renderHTML: attributes => attributes.premulticolsOverride != null
        ? {'data-multicolumn-premulticols': attributes.premulticolsOverride} : {},
    },
    multicolumnSource: {
      default: null,
      parseHTML: parseSource,
      renderHTML: attributes => attributes.multicolumnSource
        ? {'data-multicolumn-source': JSON.stringify(attributes.multicolumnSource)} : {},
    },
  }),
  parseHTML: () => [{tag:'div[data-multicol]'}],
  renderHTML: ({node}) => ['div', {
    'data-multicol': String(node.attrs.count ?? 2),
    'data-multicol-count': String(node.attrs.count ?? 2),
    ...(node.attrs.starred && {'data-multicol-starred': ''}),
    ...(node.attrs.premulticolsOverride != null &&
      {'data-multicolumn-premulticols': node.attrs.premulticolsOverride}),
    ...(node.attrs.multicolumnSource &&
      {'data-multicolumn-source': JSON.stringify(node.attrs.multicolumnSource)}),
  }, 0],
});
