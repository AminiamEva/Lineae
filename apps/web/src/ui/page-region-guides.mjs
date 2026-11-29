// The guides belong to the paper preview and never enter the document model.
export function appendPageRegionGuides(sheet) {
  for (const region of ['header','footer']) {
    const guide = document.createElement('div');
    guide.className = 'page-region-guide';
    guide.dataset.region = region;
    guide.setAttribute('aria-hidden','true');
    sheet.append(guide);
  }
}
