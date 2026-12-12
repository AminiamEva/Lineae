// Each variant carries the three values from the component picker, in picker order.
const catalogue = {
  button: {soft:[9,33,8],outline:[5,28,6],capsule:[20,38,10],text:[6,32,8]},
  'icon-button': {soft:[8,32,6],toolbar:[5,27,4],strip:[7,30,3],round:[20,37,7]},
  'split-button': {joined:[9,34,8],outline:[5,28,6],separate:[12,36,6],quiet:[4,31,7]},
  toolbar: {classic:[6,29,5],floating:[13,33,8],grouped:[8,28,5],labeled:[6,28,5]},
  field: {outline:[8,34,8],filled:[10,35,9],underline:[3,28,5],inset:[11,37,8]},
  search: {toolbar:[7,31,7],capsule:[20,36,9],underline:[4,29,5],icon:[10,34,8],compact:[6,32,7]},
  select: {outline:[8,34,8],divided:[5,28,7],filled:[12,37,9],quiet:[4,29,5]},
  stepper: {horizontal:[8,32,7],vertical:[5,31,5],separate:[15,35,6],unit:[5,27,4]},
  slider: {thin:[2,3,14],soft:[8,8,20],ticks:[2,3,13],glass:[9,10,23]},
  switch: {soft:[14,23,7],dense:[5,17,5],outline:[12,22,8],labeled:[12,22,8]},
  checkbox: {plain:[5,26,7],row:[8,31,7],outline:[5,27,6],trailing:[9,31,8]},
  radio: {plain:[5,26,7],row:[9,31,7],outline:[5,27,6],trailing:[8,30,8]},
  palette: {grid:[6,23,5],round:[16,26,7],linear:[4,23,4],groups:[8,24,6]},
  tabs: {underline:[5,31,6],pill:[18,35,6],document:[7,31,5],leading:[6,30,5]},
  segment: {inset:[12,32,6],outline:[6,28,5],separate:[8,31,4],status:[5,26,6]},
  sidebar: {row:[6,26,6],rail:[3,24,5],capsule:[11,29,8],guides:[3,24,5]},
  splitter: {grip:[5,9,7],line:[2,6,5],dot:[8,10,8],band:[6,15,8]},
  scrollbar: {overlay:[7,5,6],defined:[3,8,6],soft:[8,12,7],contrast:[3,7,5]},
  statusbar: {padded:[9,26,4],flat:[3,25,5],zones:[5,28,6],command:[12,32,7]},
  menu: {soft:[12,28,6],compact:[6,23,4],grouped:[14,28,7],quiet:[9,25,6]},
  dialog: {center:[13,27,8],editor:[6,24,5],sheet:[17,27,7],stacked:[12,24,6]},
  tooltip: {solid:[6,23,6],outline:[8,25,6],arrow:[11,27,7],shortkey:[7,24,7]},
  feedback: {plain:[5,22,5],outline:[7,23,6],tint:[11,25,7],rail:[5,24,8]},
  progress: {thin:[3,4,5],inset:[8,9,7],bands:[4,7,6],inline:[4,5,5]},
};

const dimensions = {
  slider:['track-radius','track-height','thumb-size'],
  palette:['swatch-radius','swatch-size','gap'],
  splitter:['grip-radius','divider-width','pane-padding'],
  scrollbar:['track-radius','track-width','content-padding'],
  progress:['radius','track-height','gap'],
};
const standardDimensions = ['radius','height','gap'];

export const controlDefaults = Object.freeze(Object.fromEntries(
  Object.entries(catalogue).map(([control,looks])=>[control,Object.keys(looks)[0]]),
));

export const controlVariants = Object.freeze(Object.fromEntries(
  Object.entries(catalogue).map(([control,looks])=>[control,Object.freeze(Object.keys(looks))]),
));

// Apply a set of looks to the editor or to a container of reusable controls.
// An omitted entry uses the first look, so callers can always reset to the catalogue defaults.
export function applyControlVariants(container, overrides = {}) {
  for (const [control,look] of Object.entries(overrides)) {
    if (!Object.hasOwn(catalogue,control) || !Object.hasOwn(catalogue[control],look)) {
      throw new RangeError(`Unknown control variant: ${control}/${look}`);
    }
  }

  for (const [control,look] of Object.entries({...controlDefaults,...overrides})) {
    container.setAttribute(`data-ui-${control}`,look);
    const names = dimensions[control] ?? standardDimensions;
    for (const [index,value] of catalogue[control][look].entries()) {
      container.style.setProperty(`--ui-${control}-${names[index]}`,`${value}px`);
    }
  }
}
