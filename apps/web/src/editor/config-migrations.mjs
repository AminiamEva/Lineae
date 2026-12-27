const owns = (object,key) => Object.hasOwn(object ?? {},key);

export function migrateVersion(value) {
  if (value.version !== 1) return value;
  const migrated = {version:2,interface:{}};
  for (const key of ['language','zoom']) {
    if (owns(value.interface,key)) migrated.interface[key] = value.interface[key];
  }
  const math = {};
  const append=(name,key)=>{
    if(!math[name])math[name]=key;
    else math[name]=[...[math[name]].flat(),key];
  };
  for (const [stroke,command] of Object.entries(value.keybindings?.math ?? {})) {
    if (!/^ctrl\+[^+\s]+$/.test(stroke)) continue;
    if (command === 'moveToSuperscript') append('superscript',stroke);
    if (command === 'moveToSubscript') append('subscript',stroke);
    if (command === 'moveAfterParent') append('leaveEnvironment',stroke);
  }
  if(math.leaveEnvironment && !Object.hasOwn(value.keybindings.math,'ctrl+j'))append('leaveEnvironment','ctrl+j');
  if (Object.keys(math).length) migrated.keybindings = {math};
  return migrated;
}

export function migrateStoredPreferences(profile, storage) {
  const migrated = migrateVersion(profile);
  let changed = migrated !== profile;
  const removals = [];
  const legacy = [
    {key:'lineae.theme',group:'interface',field:'theme',parse:value => ['light','dark','system'].includes(value) ? value : undefined},
    {key:'lineae.sourceFontSize',group:'interface',field:'sourceFontSize',parse:value => Math.max(11,Math.min(32,Math.round(Number(value)) || 16))},
    {key:'lineae.indentOnSave',group:'editing',field:'indentOnSave',parse:value => value === 'true'},
  ];
  for (const item of legacy) {
    let value;
    try { value=storage?.getItem(item.key); } catch { continue; }
    if (value === null || value === undefined) continue;
    if(owns(migrated[item.group],item.field)){
      removals.push(item.key);
      continue;
    }
    const converted = item.parse(value);
    if (converted === undefined) continue;
    migrated[item.group] = {...migrated[item.group],[item.field]:converted};
    removals.push(item.key);
    changed = true;
  }
  return {profile:migrated,changed,removals};
}
