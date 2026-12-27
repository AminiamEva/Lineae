export function isActivationKey(key) {
  return key === 'Enter' || key === ' ';
}

export function nextIndex({
  current = 0,
  length,
  key,
  orientation = 'horizontal',
  columns = 1,
  wrap = true,
  rtl = false,
  disabled = [],
} = {}) {
  if (!Number.isInteger(length) || length <= 0) return -1;
  const blocked = new Set(disabled);
  const enabled = index => !blocked.has(index);
  const first = () => {
    for (let index = 0; index < length; index++) if (enabled(index)) return index;
    return -1;
  };
  const last = () => {
    for (let index = length - 1; index >= 0; index--) if (enabled(index)) return index;
    return -1;
  };
  const move = (start, step) => {
    if (step === 0) return start;
    let index = start;
    for (let count = 0; count < length; count++) {
      index += step;
      if (index < 0 || index >= length) {
        if (!wrap) return -1;
        index = ((index % length) + length) % length;
      }
      if (enabled(index)) return index;
    }
    return -1;
  };

  if (key === 'Home') return first();
  if (key === 'End') return last();
  if (orientation === 'grid') {
    const dx=key==='ArrowRight'?1:key==='ArrowLeft'?-1:0;
    const dy=key==='ArrowDown'?1:key==='ArrowUp'?-1:0;
    if(!dx&&!dy)return enabled(current)?current:first();
    if(!Number.isInteger(columns)||columns<1)return -1;
    const start=dy?current%columns:current-current%columns;
    const stride=dy?columns:1;
    const count=dy?Math.ceil((length-start)/columns):Math.min(columns,length-start);
    const step=dy||dx*(rtl?-1:1);
    let index=(current-start)/stride;
    for(let i=0;i<count;i++){
      index+=step;
      if(!wrap&&(index<0||index>=count))return -1;
      index=(index+count)%count;
      const target=start+index*stride;
      if(enabled(target))return target;
    }
    return -1;
  }
  const horizontal = orientation === 'horizontal';
  const vertical = orientation === 'vertical';
  if (!horizontal && !vertical) return enabled(current) ? current : first();
  const step = horizontal
    ? key === 'ArrowRight' ? (rtl ? -1 : 1) : key === 'ArrowLeft' ? (rtl ? 1 : -1) : 0
    : key === 'ArrowDown' ? 1 : key === 'ArrowUp' ? -1 : 0;
  if (!step) return enabled(current) ? current : first();
  return move(current, step);
}

export function installRovingFocus(container, {
  itemSelector = '[data-roving-item]',
  orientation = 'horizontal',
  columns = 1,
  wrap = true,
  rtl = false,
  initial = 0,
  onActivate = () => {},
} = {}) {
  if (!container?.querySelectorAll) return () => {};
  const original=new WeakMap();
  const disabled=element=>element.disabled||element.getAttribute?.('aria-disabled')==='true';
  const items=()=>[...container.querySelectorAll(itemSelector)].filter(element=>{
    const hidden=element.closest?.('[hidden],[inert]');
    return !element.hidden && (!hidden||hidden===container||container.contains?.(hidden)===false) &&
      (!element.classList?.contains('ribbon-group-toggle')||element.parentElement?.classList.contains('is-collapsed'));
  });
  let active;
  const sync=index=>{
    const list=items();
    const enabled=list.filter(item=>!disabled(item));
    active=enabled.includes(index)?index:enabled[Number.isInteger(index)?((index%enabled.length)+enabled.length)%enabled.length:0];
    for(const element of container.querySelectorAll(itemSelector)){
      if(!original.has(element))original.set(element,element.tabIndex);
      element.tabIndex=element===active?0:-1;
    }
  };
  const navigationKeys = orientation === 'grid'
    ? ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End']
    : orientation === 'vertical'
      ? ['ArrowUp', 'ArrowDown', 'Home', 'End']
      : ['ArrowLeft', 'ArrowRight', 'Home', 'End'];
  const onKey = event => {
    if(event.defaultPrevented||event.isComposing||event.keyCode===229||event.altKey||event.metaKey||event.ctrlKey)return;
    const list = items();
    if (!list.length) return;
    const current = list.indexOf(event.target);
    if (current < 0||disabled(event.target)) return;
    if (navigationKeys.includes(event.key)) {
      const index = nextIndex({ current, length: list.length, key: event.key, orientation, columns, wrap, rtl, disabled:list.flatMap((el,i)=>disabled(el)?[i]:[]) });
      if (index < 0) return;
      event.preventDefault?.();
      sync(list[index]);
      list[index].focus?.();
      return;
    }
    if (isActivationKey(event.key)) {
      event.preventDefault?.();
      if(!event.repeat)onActivate(list[current], current);
    }
  };
  const onFocusIn = event => {
    const list = items();
    const index = list.indexOf(event.target);
    if (index >= 0) sync(event.target);
  };
  container.addEventListener?.('keydown', onKey);
  container.addEventListener?.('focusin', onFocusIn);
  const onLayout = () => sync(active);
  container.addEventListener?.('ribbonlayout', onLayout);
  sync(initial);
  return () => {
    for(const element of container.querySelectorAll(itemSelector))if(original.has(element))element.tabIndex=original.get(element);
    container.removeEventListener?.('keydown', onKey);
    container.removeEventListener?.('focusin', onFocusIn);
    container.removeEventListener?.('ribbonlayout', onLayout);
  };
}
