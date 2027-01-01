// The ratio always describes the source pane on the left.
export function installSourceSplitter(panel,body,divider,label) {
  let ratio = 50;
  function setRatio(n) {
    ratio = Math.max(25, Math.min(75, n));
    panel.style.setProperty('--tex-split', ratio + '%');
    divider.setAttribute('aria-valuenow', String(Math.round(ratio)));
  }
  divider.tabIndex = 0;
  divider.setAttribute('role','separator');
  divider.setAttribute('aria-label',label);
  divider.setAttribute('aria-orientation','vertical');
  divider.setAttribute('aria-valuemin','25');
  divider.setAttribute('aria-valuemax','75');
  setRatio(50);
  divider.onpointerdown = e => { divider.setPointerCapture(e.pointerId); e.preventDefault(); };
  divider.onpointermove = e => {
    if (!divider.hasPointerCapture(e.pointerId)) return;
    const box = body.getBoundingClientRect();
    setRatio((e.clientX - box.left) * 100 / box.width);
  };
  divider.onkeydown = e => {
    if (!['ArrowLeft','ArrowRight','Home','End'].includes(e.key)) return;
    e.preventDefault();
    setRatio(e.key === 'Home' ? 25 : e.key === 'End' ? 75 : ratio + (e.key === 'ArrowRight' ? 2 : -2));
  };
}
